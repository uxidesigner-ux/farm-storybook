"""Local commerce adapter. All stock, order, event and ledger writes share a SQLite transaction."""

import copy, hashlib, hmac, json, os, re, secrets, sqlite3, statistics
from contextlib import contextmanager
from datetime import datetime, date, timedelta, timezone
from pathlib import Path
import publication
import virtual_pg
import pg_notifications
import pg_payouts
from refunds import item_return, settlement
from catalog import (
    CATEGORY,
    SHELVES,
    PRODUCTS,
    THEMES,
    BATCHES,
    COMPONENTS,
    cap_defaults,
    initial,
)

KST = timezone(timedelta(hours=9))
FULFILLMENT_STAGES = ("결제완료", "발주전달", "농가수신", "포장", "출고", "배송완료")
PAID_STATUSES = frozenset(FULFILLMENT_STAGES + ("취소요청", "반품요청", "재발송"))


class StorageUnavailable(RuntimeError):
    """The database file or rollback journal is temporarily inaccessible."""


class DispatchChanged(ValueError):
    """The order changed since the dispatch form was displayed."""


class StockShortage(ValueError):
    """The requested units cannot be reserved against the current component pool."""


class QuoteChanged(ValueError):
    """The customer's reviewed purchase terms changed before the order was placed."""


def review_signature(quote, brand):
    lines = [
        [
            p["id"],
            p["name"],
            p["qty"],
            p["price"],
            p["weight"],
            p["composition"],
            p["contents"],
        ]
        for p in sorted(quote["lines"], key=lambda item: item["id"])
    ]
    terms = [
        brand,
        lines,
        quote["subtotal"],
        quote["shipping"],
        quote.get("benefit", 0),
        quote["total"],
        quote["ship"],
        quote.get("policyVersion", "local-1"),
    ]
    return digest(
        json.dumps(terms, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    )


def now():
    return datetime.now(KST).isoformat(timespec="seconds")


def order_timestamp(order):
    value = order.get("created")
    if not isinstance(value, str):
        return None
    if value.endswith("Z"):
        value = value[:-1] + "+00:00"  # Python 3.9 needs the numeric UTC offset.
    try:
        created = datetime.fromisoformat(value)
    except ValueError:
        return None
    return created if created.tzinfo is not None else None


def cutoff_for(created, cfg):
    moment = datetime.fromisoformat(created).astimezone(KST)
    day = moment.date()
    if moment.strftime("%H:%M") >= cfg["cutoff"]:
        day += timedelta(days=1)
    while day.weekday() > 4 or day.isoformat() in cfg["holidays"]:
        day += timedelta(days=1)
    return day.isoformat() + "T" + cfg["cutoff"] + ":00+09:00"


def token():
    return secrets.token_urlsafe(24)


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def password(value, salt):
    return hashlib.pbkdf2_hmac("sha256", value.encode(), salt.encode(), 210000).hex()


def require(condition, message):
    if not condition:
        raise ValueError(message)


def integer(v, lo=0, hi=10000000):
    require(type(v) is int and lo <= v <= hi, "입력 범위와 정수를 확인해 주세요.")
    return v


def field(d, k, limit=150):
    return str(d.get(k, "")).strip()[:limit]


class CommerceAdapter:
    def __init__(self, folder):
        self.folder = Path(folder).resolve()
        self.folder.mkdir(exist_ok=True, parents=True, mode=0o700)
        self.db = self.folder / "store.sqlite"
        self.passfile = self.folder / "operator.key"
        with self.tx(create=not self.passfile.exists()) as c:
            c.execute(
                "create table if not exists records (kind text,key text,value text not null,primary key(kind,key))"
            )
            if not self.get(c, "cfg", "store"):
                if (
                    self.passfile.exists()
                    or c.execute("select 1 from records limit 1").fetchone()
                ):
                    raise StorageUnavailable(
                        "기존 주문 저장소의 설정이 누락되었습니다. 백업의 설정과 조회 정보를 복구해 주세요."
                    )
                self.put(c, "cfg", "store", initial())
                for p in PRODUCTS:
                    self.put(c, "sku", p["id"], p)
                self.put(c, "secret", "salt", token())
            if not self.get(c, "secret", "salt"):
                raise StorageUnavailable(
                    "기존 주문 저장소의 조회 정보가 누락되었습니다. 백업의 조회 정보를 복구해 주세요."
                )
            pg_notifications.install(self, c)
            pg_payouts.install(self, c)
            cfg = self.cfg(c)
            # Keep old order snapshots and their inventory ledger available for refunds.
            if cfg.get("assortment") not in {"greens-v1", "greens-v2"}:
                for old in self.all(c, "sku"):
                    if old["id"] in {"mandarin", "orange", "lemon", "duo"}:
                        old.update(archived=True, paused=True)
                        self.put(c, "sku", old["id"], old)
                for week in cfg["weeks"].values():
                    for code, cap in cap_defaults().items():
                        week.setdefault(code, cap)
                notes = cfg.setdefault("notesBySku", {})
                cfg.update(batch=BATCHES["tomato"], assortment="greens-v1")
                cfg["noteStats"] = initial()["noteStats"]
                for p in PRODUCTS:
                    self.put(c, "sku", p["id"], p)
                    notes[p["id"]] = {
                        "batch": BATCHES[p["id"]],
                        "stats": cfg["noteStats"] if p["id"] == "tomato" else None,
                    }
                self.put(c, "cfg", "store", cfg)

            if cfg["assortment"] == "greens-v1":
                for week in cfg["weeks"].values():
                    for code, capacity in cap_defaults().items():
                        week.setdefault(code, capacity)
                for product in PRODUCTS:
                    ident = product["id"]
                    if not self.get(c, "sku", ident):
                        self.put(c, "sku", ident, product)
                    cfg["notesBySku"].setdefault(
                        ident, {"batch": BATCHES[ident], "stats": None}
                    )
                cfg["assortment"] = "greens-v2"
                self.put(c, "cfg", "store", cfg)

            for inquiry in self.all(c, "inquiry"):
                if "brand" not in inquiry:
                    inquiry["brand"] = cfg["theme"]
                    self.put(c, "inquiry", inquiry["id"], inquiry)
            for alert in self.all(c, "alert"):
                if "brand" not in alert:
                    alert["brand"] = cfg["theme"]
                    key = digest(alert["brand"] + ":" + alert["email"])
                    if not self.get(c, "alert", key):
                        self.put(c, "alert", key, alert)
                    c.execute(
                        "delete from records where kind='alert' and key=?",
                        (digest(alert["email"]),),
                    )
            for order in self.all(c, "order"):
                if "cutoffAt" not in order:
                    created = order_timestamp(order)
                    if created is None:
                        continue
                    order.setdefault("brand", cfg["theme"])
                    order["cutoffAt"] = cutoff_for(created.isoformat(), cfg)
                    order["legacyCutoff"] = True
                    self.put(c, "order", order["id"], order)
        if not self.passfile.exists():
            fd = os.open(self.passfile, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            with os.fdopen(fd, "w") as fh:
                fh.write(token())
        self.adminpass = self.passfile.read_text().strip()

    @contextmanager
    def tx(self, *, create=False):
        mode = "rwc" if create else "rw"
        c = None
        try:
            c = sqlite3.connect(
                self.db.as_uri() + "?mode=" + mode, uri=True, timeout=15
            )
            c.execute("begin immediate")
            yield c
            c.commit()
        except sqlite3.OperationalError as error:
            # sqlite_errorcode is available from Python 3.11. Match older CPython too.
            code = getattr(error, "sqlite_errorcode", 0) & 255
            if code in (8, 10, 13, 14) or any(
                msg in str(error).lower()
                for msg in (
                    "unable to open database file",
                    "database or disk is full",
                    "disk i/o error",
                    "readonly database",
                )
            ):
                raise StorageUnavailable(
                    "주문 저장소에 연결할 수 없습니다. 저장 공간과 폴더 접근 권한을 확인한 뒤 다시 시도해 주세요."
                ) from error
            raise
        finally:
            if c is not None:
                c.close()  # SQLite rolls back an uncommitted transaction on close.

    def get(self, c, k, i):
        row = c.execute(
            "select value from records where kind=? and key=?", (k, i)
        ).fetchone()
        return json.loads(row[0]) if row else None

    def put(self, c, k, i, v):
        if k == "order":
            from workdesk import record_events

            record_events(self, c, v, self.get(c, k, i))
        c.execute(
            "insert into records values(?,?,?) on conflict(kind,key) do update set value=excluded.value",
            (k, i, json.dumps(v, ensure_ascii=False)),
        )

    def all(self, c, k, include_archived=False):
        rows = [
            json.loads(r[0])
            for r in c.execute(
                "select value from records where kind=? order by rowid", (k,)
            )
        ]
        if k == "sku":
            rank = {p["id"]: i for i, p in enumerate(PRODUCTS)}
            if not include_archived:
                rows = [p for p in rows if not p.get("archived")]
            rows.sort(key=lambda p: rank.get(p["id"], len(rank)))
        return rows

    def log(self, c, event, sid, **data):
        ts = datetime.now(KST)
        visit = self.get(c, "visit", sid)
        if not visit or ts - datetime.fromisoformat(visit["last"]) > timedelta(
            minutes=30
        ):
            visit = {"id": token()}
        visit["last"] = ts.isoformat()
        self.put(c, "visit", sid, visit)
        self.put(
            c,
            "event",
            token(),
            dict(event=event, sid=sid, visit=visit["id"], time=now(), **data),
        )

    def cfg(self, c):
        return self.get(c, "cfg", "store")

    def component_remaining(self, cfg, week, comp, channel="brand"):
        if datetime.now(KST).date() > date.fromisoformat(week) + timedelta(days=6):
            return 0
        v = cfg["weeks"][week][comp]
        used = v["usedBrand"] + v["usedSmart"]
        confirmed = min(v["cap"], v["confirmed"])
        return max(0, min(
            v[channel] - v["used" + channel.title()],
            confirmed * 7 // 10 - used,
            confirmed - v["safety"] - used,
        ))

    def stock(self, cfg, sku, channel="brand"):
        if sku.get("archived") or sku["paused"]:
            return 0
        return min(self.component_remaining(cfg, cfg["week"], code, channel) // count
                   for code, count in sku["parts"].items())

    def stock_notice(self, c, cfg, sku, channel):
        week = cfg["week"]
        if not sku["paused"] and not sku.get("archived") and datetime.now(KST).date() <= date.fromisoformat(week) + timedelta(days=6):
            for code, count in sku["parts"].items():
                left = self.component_remaining(cfg, week, code, channel)
                if left < count:
                    crop = self.get(c, "sku", COMPONENTS[code])
                    if not left:
                        return crop["name"] + " 품절 · 이번 주 예약 가능 수량은 0팩입니다."
                    return f'{crop["name"]} 잔여 {left}팩 · 한 상자에 {count}팩이 필요해 예약할 수 없습니다.'
        return sku["name"] + "의 이번 주 예약이 마감됐습니다."

    def sale_stock(self, c, cfg, sku, channel="brand", brand=None):
        if (
            cfg.get("approvedOnly")
            and not publication.review(self, c, cfg, sku, brand)["ready"]
        ):
            return 0
        return self.stock(cfg, sku, channel)

    def shipdate(self, cfg):
        t = datetime.now(KST)
        cutoff_day = date.fromisoformat(cutoff_for(t.isoformat(), cfg)[:10])
        d = max(cutoff_day, date.fromisoformat(cfg["week"]))
        days = cfg["shipDays"]
        while days or d.weekday() > 4 or d.isoformat() in cfg["holidays"]:
            d += timedelta(days=1)
            if d.weekday() < 5 and d.isoformat() not in cfg["holidays"] and days:
                days -= 1
        return d.isoformat()

    def describe(self, c, cfg, p):
        note = cfg["notesBySku"][p["id"]]
        components = []
        ingredients = []
        contents = []
        batches = []
        total_grams = 0
        for code, n in p["parts"].items():
            source = self.get(c, "sku", COMPONENTS[code])
            batch = cfg["notesBySku"][source["id"]]["batch"]
            proof = self.get(c, "evidence", source["id"]) or {}
            verified = (
                source.get("verified")
                and proof.get("approved")
                and proof.get("batch") == batch
            )
            ingredients.append(source)
            contents.append(
                dict(
                    id=source["id"],
                    count=n,
                    name=source["name"],
                    origin=source.get("origin", "") if verified else "",
                    producer=source.get("producer", "") if verified else "",
                    batch=batch,
                    grams=source["grams"],
                    weight=source["weight"],
                )
            )
            total_grams += source["grams"] * n
            components.append(
                source["name"]
                + " "
                + source["weight"]
                + (" × " + str(n) if n > 1 else "")
            )
            batches.append(cfg["notesBySku"][source["id"]]["batch"])
        proof = self.get(c, "evidence", p["id"]) or {}
        presentation = (
            {}
            if proof.get("approved") and proof.get("batch") == note["batch"]
            else dict(verified=False, origin="", producer="", farmStory="")
        )
        default = next(item for item in PRODUCTS if item["id"] == p["id"])
        if (
            p["id"] != "tablebox"
            and p["grams"] != default["grams"]
            and p["portion"] == default["portion"]
        ):
            presentation["portion"] = p["weight"] + " 한 팩"
        if p["id"] == "tablebox":
            if p["parts"] != default["parts"] and p["portion"] == default["portion"]:
                presentation["portion"] = " + ".join(components)
            if set(p["parts"]) != set(default["parts"]):
                presentation["photo"] = "mix:" + ",".join(
                    source["id"] for source in ingredients
                )
                alternatives = {
                    "name": "·".join(source["name"] for source in ingredients)
                    + " 상자",
                    "use": "식탁을 위한 채소 구성",
                    "criterion": "구성품별로 눌리거나 무른 곳이 있는지 확인합니다.",
                    "serve": "각 원물을 씻고 먹기 좋은 크기로 준비해 한 접시에 담아 보세요.",
                    "storage": "포장을 열어 구성품 상태를 확인한 뒤 각각 물기 없이 냉장 보관하세요.",
                    "prepTime": "구성품별로 나누어 손질하기",
                }
                presentation.update(
                    {
                        key: value
                        for key, value in alternatives.items()
                        if p[key] == default[key]
                    }
                )
        return {
            **p,
            **presentation,
            "batch": note["batch"],
            "note": note["stats"],
            "harvestDate": note.get("harvestDate", ""),
            "packDate": note.get("packDate", ""),
            "grams": total_grams,
            "weight": (
                (
                    f"{total_grams/1000:g} kg"
                    if total_grams >= 1000
                    else f"{total_grams} g"
                )
                if p["id"] == "tablebox"
                else p["weight"]
            ),
            "componentCount": len(components),
            "contents": contents,
            "componentBatches": batches,
            "composition": " + ".join(components),
        }

    def popular_by_brand(self, c, sku_ids):
        end = datetime.now(KST)
        start = end - timedelta(days=30)
        totals = {brand: {} for brand in THEMES}
        for order in self.all(c, "order"):
            brand = order.get("brand")
            if (
                order.get("channel") != "brand"
                or brand not in totals
                or order.get("status") not in PAID_STATUSES
            ):
                continue
            created = order_timestamp(order)
            if created is None or not start <= created <= end:
                continue
            settled = settlement(order)
            if settled["unknown"]:
                continue
            counts = totals[brand]
            for line in settled["lines"]:
                sku = line["id"]
                if sku in sku_ids and line["kept"] > 0:
                    counts[sku] = counts.get(sku, 0) + line["kept"]
        return {
            brand: sorted(counts, key=lambda sku: (-counts[sku], sku))
            for brand, counts in totals.items()
        }

    def catalog(self, c, brand=None):
        cfg = self.cfg(c)
        skus = [p for p in self.all(c, "sku") if p["id"] in CATEGORY]
        public = {
            k: cfg[k]
            for k in (
                "theme",
                "shipping",
                "free",
                "cutoff",
                "blocked",
                "notice",
                "week",
                "batch",
                "replyHours",
                "noteStats",
            )
        }
        items = []
        for p in skus:
            available = self.sale_stock(c, cfg, p, brand=brand)
            items.append(dict(
                self.public_sku(self.describe(c, cfg, p)),
                stock=available,
                stockNotice="" if available else self.stock_notice(c, cfg, p, "brand"),
                category=CATEGORY[p["id"]],
            ))
        return dict(
            config={
                **public,
                "policy": publication.current_terms(self, c),
                "approvedOnly": bool(cfg.get("approvedOnly")),
            },
            themes=THEMES,
            popularByBrand=self.popular_by_brand(c, {p["id"] for p in skus}),
            categories=list(SHELVES),
            components=COMPONENTS,
            componentStock={
                source: self.stock(cfg, {"paused": False, "parts": {code: 1}})
                for code, source in COMPONENTS.items()
            },
            ship=self.shipdate(cfg),
            items=items,
        )

    def public_sku(self, p):
        result = {
            k: v for k, v in p.items() if k not in ("cost", "map", "parts", "paused")
        }

        # Older order snapshots stored counts in parts, before public content rows existed.
        parts = p.get("parts", {})
        if (
            p["id"] == "tablebox"
            and "contents" not in p
            and parts
            and parts.keys() <= COMPONENTS.keys()
        ):
            result["contents"] = [
                dict(id=COMPONENTS[code], count=count) for code, count in parts.items()
            ]
        return result

    def quote(self, c, cart, channel="brand", brand=None):
        require(
            isinstance(cart, dict) and 0 < len(cart) <= 12,
            "장바구니에 상품을 담아 주세요.",
        )
        cfg = self.cfg(c)
        lines = []
        need = {}
        for code, qty in cart.items():
            p = self.get(c, "sku", code)
            require(p, "상품 구성을 다시 선택해 주세요.")
            integer(qty, 1, p["limit"])
            available = self.sale_stock(c, cfg, p, channel, brand)
            if qty > available:
                if not available:
                    raise StockShortage(self.stock_notice(c, cfg, p, channel))
                unit = "팩" if p["id"] in COMPONENTS.values() else "상자"
                raise StockShortage(f'{p["name"]}의 예약 가능 수량은 {available}{unit}입니다. 장바구니 수량을 줄여 주세요.')
            lines.append({**self.describe(c, cfg, p), "qty": qty, "week": cfg["week"]})
            for k, n in p["parts"].items():
                need[k] = need.get(k, 0) + n * qty
        for k, n in need.items():
            if n > self.stock(cfg, {"paused": False, "parts": {k: 1}}, channel):
                crop = self.get(c, "sku", COMPONENTS[k])
                raise StockShortage(crop["name"] + "의 남은 수량을 초과했습니다. 장바구니 수량을 줄여 주세요.")
        subtotal = sum(l["qty"] * l["price"] for l in lines)
        fee = cfg["shipping"] if subtotal < cfg["free"] else 0
        return dict(
            lines=lines,
            policyVersion=cfg.get("termsVersion", "local-1"),
            subtotal=subtotal,
            shipping=fee,
            total=subtotal + fee,
            need=need,
            ship=self.shipdate(cfg),
        )

    def apply_offer(self, c, q, sid, origin, brand=None):
        if not origin:
            return q
        order = self.get(c, "order", origin)
        require(
            self.owns(c, sid, order)
            and (not brand or order["brand"] == brand)
            and order.get("marketing")
            and order.get("offer")
            and not order["offer"].get("redeemed"),
            "배송 혜택을 다시 확인해 주세요.",
        )
        offer = order["offer"]
        cfg = self.cfg(c)
        margin = (
            q["total"]
            - sum(l["cost"] * l["qty"] for l in q["lines"])
            - cfg["labor"]
            - cfg["packCost"]
            - cfg["freight"]
            - ((q["total"] * cfg["feeBps"] + 5000) // 10000)
        )
        grant = min(q["shipping"], offer["limit"], max(0, margin - 1))
        q["benefit"] = grant
        q["total"] -= grant
        return q

    def session(self, c, sid):
        return self.get(c, "session", sid) or {}

    def owns(self, c, sid, o):
        s = self.session(c, sid)
        if not o:
            return False
        if o.get("member"):
            return o["member"] == s.get("member")
        return (o["sid"] == sid and not o.get("accessReset")) or o["id"] in s.get(
            "grants", []
        )

    def guestkey(self, c, o):
        if o.get("member"):
            return ""
        return hmac.new(
            self.get(c, "secret", "salt").encode(),
            (o["id"] + o.get("lookupVersion", "")).encode(),
            hashlib.sha256,
        ).hexdigest()[:16]

    def resolve_attempt(self, c, d, sid):
        """Resolve an uncertain checkout before replacing its reviewed basket."""
        key = field(d, "attempt")
        brand = d.get("storefront") or self.cfg(c)["theme"]
        require(brand in THEMES and re.fullmatch(r"[\w-]{8,90}", key), "주문서를 다시 열어 주세요.")
        scoped = "brand:" + sid + ":" + key + ":" + brand
        oid = self.get(c, "attempt", scoped)
        if oid:
            order = self.get(c, "order", oid)
            require(order and self.owns(c, sid, order), "현재 기기에서 주문을 다시 조회해 주세요.")
            return dict(id=oid, lookup=self.guestkey(c, order))
        if d.get("replace") is True:
            self.put(c, "closed-attempt", scoped, True)
        return {}

    def charge(self, c, d, sid, channel="brand"):
        key = field(d, "attempt")
        require(re.fullmatch(r"[\w-]{8,90}", key), "주문서를 다시 열어 주세요.")
        brand = d.get("storefront") or self.cfg(c)["theme"]
        require(brand in THEMES, "상점 주소를 확인해 주세요.")
        legacy_key = channel + ":" + sid + ":" + key
        key = legacy_key + ":" + brand
        require(not self.get(c, "closed-attempt", key), "다시 작성한 주문서에서 결제해 주세요.")
        prior = self.get(c, "attempt", key)
        if not prior:
            old = self.get(c, "attempt", legacy_key)
            if old and self.get(c, "order", old).get("brand") == brand:
                prior = old
        if prior:
            o = self.get(c, "order", prior)
            require(self.owns(c, sid, o), "현재 기기에 주문을 다시 연결하세요.")
            return dict(id=prior, lookup=self.guestkey(c, o))
        try:
            q = self.apply_offer(
                c,
                self.quote(c, d.get("cart"), channel, brand),
                sid,
                field(d, "offer"),
                brand,
            )
        except StockShortage:
            raise
        except ValueError as err:
            if "review" in d:
                raise QuoteChanged(str(err)) from err
            raise
        if (
            channel == "brand"
            and q["policyVersion"] != "local-1"
            and not d.get("review")
        ):
            raise QuoteChanged("변경된 구매 조건을 확인하고 다시 동의해 주세요.")
        if "review" in d and d["review"] != review_signature(q, brand):
            raise QuoteChanged(
                "상품 구성·수량·금액 또는 출고일이 변경되었습니다. 새 주문 내용을 확인하고 다시 동의해 주세요."
            )
        cfg = self.cfg(c)
        benefit = q.pop("benefit", 0)
        require(
            d.get("expected") == q["total"],
            "금액이 변경되었습니다. 장바구니에서 새 금액을 확인해 주세요.",
        )
        name = field(d, "name", 60)
        phone = re.sub(r"[- ]", "", field(d, "phone"))
        z = field(d, "zip")
        addr = field(d, "address")
        require(
            len(name) >= 2 and re.fullmatch(r"0\d{9,10}", phone),
            "수령인 이름과 연락처를 확인해 주세요.",
        )
        require(
            re.fullmatch(r"[0-9]{5}", z) and len(addr) >= 5,
            "우편번호 5자리와 도로명 주소를 확인해 주세요.",
        )
        require(
            not any(z.startswith(prefix) for prefix in cfg["blocked"]),
            "이 우편번호로는 배송할 수 없어요. 다른 배송지를 입력해 주세요.",
        )
        require(
            d.get("agree") is True, "주문 처리와 배송을 위한 필수 동의를 확인해 주세요."
        )
        if d.get("method") == "fail":
            self.log(c, "payment_failed", sid)
            return {
                "failed": "모의 결제 승인이 거절됐습니다. 입력 내용은 보관했습니다. 가상 PG 카드 승인을 선택해 다시 시도하세요."
            }
        require(d.get("method") in ("mock", "channel"), "결제수단을 확인해 주세요.")
        oid = "GB-" + secrets.token_hex(5).upper()
        s = self.session(c, sid)
        customer = (
            s.get("member")
            or hmac.new(
                self.get(c, "secret", "salt").encode(), phone.encode(), hashlib.sha256
            ).hexdigest()
        )
        priororders = [
            o
            for o in self.all(c, "order")
            if o["customer"] == customer and o["status"] != "환불완료"
        ]
        for comp, num in q["need"].items():
            cfg["weeks"][cfg["week"]][comp]["used" + channel.title()] += num
        costs = {k: cfg[k] for k in ("packCost", "labor", "freight")}
        costs.update(
            raw=sum(p["qty"] * p["cost"] for p in q["lines"]),
            fee=((q["total"] * cfg["feeBps"] + 5000) // 10000),
            reship=0,
            waste=0,
        )
        o = dict(
            **q,
            id=oid,
            brand=brand,
            cutoffRequired=bool(d.get("storefront")) and channel == "brand",
            channel=channel,
            paymentRef=("CHANNEL-" if channel == "smart" else "LOCAL-") + oid,
            week=cfg["week"],
            created=now(),
            member=s.get("member"),
            sid=sid,
            customer=customer,
            source=field(d, "source", 50) or "direct",
            discount=0,
            benefit=benefit,
            repeat=bool(priororders),
            name=name,
            phone=phone,
            zip=z,
            address=addr,
            memo=field(d, "memo"),
            status="결제완료",
            history=[["결제대기", now(), "고객"], ["결제완료", now(), "모의 결제"]],
            tracking="",
            shipped="",
            delivered="",
            claims=[],
            refunds=[],
            returned={},
            costs=costs,
            incident=False,
            reviews=[],
            arrived=False,
            marketing=d.get("marketing") is True,
            diary={},
            messages=[],
            offer=None,
        )
        buyer_email = field(d, "buyerEmail").lower()
        require(
            not buyer_email or re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", buyer_email),
            "구매자 이메일을 확인하세요.",
        )
        o["buyerEmail"] = buyer_email
        o["cutoffAt"] = cutoff_for(o["created"], cfg)
        if d.get("offer"):
            origin = self.get(c, "order", d["offer"])
            origin["offer"]["redeemed"] = oid
            self.put(c, "order", origin["id"], origin)
        if channel == "brand":
            o["paymentFeeBps"] = cfg["feeBps"]
            o["virtualPayment"] = virtual_pg.approve(self, c, o, cfg["feeBps"])
        self.put(c, "order", oid, o)
        self.put(c, "cfg", "store", cfg)
        self.put(c, "attempt", key, oid)
        self.put(
            c,
            "consent",
            token(),
            dict(
                order=oid,
                required=True,
                marketing=d.get("marketing") is True,
                time=now(),
                version=o["policyVersion"],
            ),
        )
        for e in ["purchase", "reservation_join"] + (
            ["repurchase"] if priororders else []
        ):
            self.log(c, e, sid, order=oid)
        return dict(id=oid, lookup=self.guestkey(c, o))

    def change(self, c, o, action, d, actor):
        cfg = self.cfg(c)
        status = o["status"]

        def mark(state):
            o["status"] = state
            o["history"].append([state, now(), actor])

        if (
            action
            in ("advance", "reship_delivered", "refund", "close", "reship", "claim")
            and "expectedHistory" in d
        ):
            if (
                str(len(o["history"])) != str(d["expectedHistory"])
                or d.get("expectedStatus") != status
            ):
                raise DispatchChanged(
                    "주문 상태가 바뀌었습니다. 최신 수량과 금액을 다시 확인해 주세요."
                )
        if action == "advance":
            require(
                not (o.get("cutoffRequired") and status == "결제완료")
                or o.get("farmPo"),
                "마감 발주 탭에서 확정 구성으로 일괄 전달해 주세요.",
            )
            require(
                not o.get("proposal") or o["proposal"]["state"] != "pending",
                "대체 구성을 고객이 선택할 때까지 발주할 수 없습니다.",
            )
            require(
                not (o.get("farmPo") and status == "발주전달")
                or actor == "농가 일괄수신",
                "농가 마감 발주서에서 일괄 수신해 주세요.",
            )
            require(
                not o.get("packingHold"),
                "포장 보류 사유를 운영 센터에서 먼저 해결해 주세요.",
            )
            require(
                not o.get("hold"),
                "회수 대상 주문입니다. 고객과 취소·환불을 처리해 주세요.",
            )
            require(
                status in FULFILLMENT_STAGES[:-1], "다음 출고 단계로 진행할 수 없습니다."
            )
            if status == "출고" and d.get("expectedStatus") != status:
                raise DispatchChanged("배송 완료를 확인하려면 최신 주문을 열어 주세요.")
            if d.get("tracking") and status != "포장":
                raise DispatchChanged(
                    "이미 처리되었거나 주문 상태가 바뀌었습니다. 최신 배송 정보를 확인해 주세요."
                )
            if status in ("농가수신", "포장"):
                require(
                    any(p["qty"] > o["returned"].get(p["id"], 0) for p in o["lines"]),
                    "포장할 수량이 없습니다. 환불 내역을 확인해 주세요.",
                )
            nxt = FULFILLMENT_STAGES[FULFILLMENT_STAGES.index(status) + 1]
            if nxt == "출고":
                tr = field(d, "tracking")
                require(
                    re.fullmatch(r"[0-9]{8,18}", tr),
                    "송장 번호 8~18자리를 입력해 주세요.",
                )
                carrier = field(d, "carrier") or "모의 배송"
                require(
                    carrier in ("모의 배송", "CJ대한통운", "기타 택배"),
                    "택배사를 확인하세요.",
                )
                handoff = field(d, "handoff", 200)
                require(
                    carrier == "모의 배송" or handoff, "택배사 인계 근거를 입력하세요."
                )
                o.update(carrier=carrier, handoff=handoff)
                o["tracking"] = tr
                o["shipped"] = now()
            if nxt == "배송완료":
                o["delivered"] = now()
            mark(nxt)
        elif action == "claim":
            reason = field(d, "reason")
            require(
                reason
                in (
                    "출고 전 취소",
                    "품질 불량",
                    "누락",
                    "오배송",
                    "단순 변심",
                    "배송 지연",
                    "구성 변경 거절",
                ),
                "사유를 선택해 주세요.",
            )
            require(
                status not in ("환불완료", "취소요청", "반품요청")
                and not any(not a["resolved"] for a in o["claims"]),
                "기존 요청의 처리 상황을 확인해 주세요.",
            )
            selection = None
            if "itemReturn" in d:
                require(
                    "expectedHistory" in d and d.get("expectedStatus") == status,
                    "최신 주문에서 반품할 수량을 다시 확인해 주세요.",
                )
                require(
                    reason in ("품질 불량", "오배송", "단순 변심"),
                    "상품 반품 사유를 확인해 주세요.",
                )
                spec = d["itemReturn"]
                require(isinstance(spec, dict), "반품할 상품을 선택해 주세요.")
                selection = item_return(o, field(spec, "sku"), spec.get("qty"))
            if o["shipped"]:
                require(
                    reason != "출고 전 취소",
                    "출고된 주문은 반품·품질 문의로 접수해 주세요.",
                )
            if o.get("proposal", {}).get("state") == "pending":
                require(reason in ("출고 전 취소", "구성 변경 거절"),
                        "대체 제안이 있어요. 주문 상세에서 변경을 승인하거나 전체 취소를 선택해 주세요.")
                o["proposal"].update(state="cancelled", decided=now())
            o["claims"].append(
                dict(
                    id=token(),
                    **({"itemReturn": selection} if selection else {}),
                    reason=reason,
                    detail=field(d, "detail", 500),
                    opened=now(),
                    resolved="",
                    previous=status,
                    owner="",
                    burden="",
                )
            )
            if reason in ("품질 불량", "오배송", "배송 지연", "누락"):
                o["incident"] = True
            mark("반품요청" if o["shipped"] else "취소요청")
            self.log(c, "cs_open", o["sid"], order=o["id"])
            self.log(c, "cancel_request", o["sid"], order=o["id"])
        elif action in ("refund", "reship", "close"):
            require(
                o["claims"] and not o["claims"][-1]["resolved"],
                "접수된 요청이 없습니다.",
            )
            claim = o["claims"][-1]
            selection = claim.get("itemReturn")
            if selection or "claimId" in d:
                require(
                    d.get("claimId") == claim.get("id"),
                    "요청이 바뀌었습니다. 최신 내역을 확인해 주세요.",
                )
            if selection and claim.get("refundedAmount") and action != "refund":
                raise ValueError(
                    "이미 분할 환불을 시작했습니다. 남은 환불액을 처리해 주세요."
                )
            if selection and action == "reship":
                raise ValueError("이 요청은 선택한 상품의 반품 신청입니다.")
            claim["burden"] = field(d, "burden") or "브랜드"
            claim["owner"] = actor
            decline = o.get("proposal", {}).get("state") in ("declined", "cancelled")
            if claim.get("balanceOnly"):
                require(action == "refund", "남은 취소 금액을 환불해 주세요.")
            if decline:
                require(action == "refund", "대체 거절 주문은 환불을 처리해 주세요.")
            if action == "refund":
                if "expectedRefundLimit" in d and str(d["expectedRefundLimit"]) != str(cfg["refundLimit"]):
                    raise DispatchChanged("건당 환불 한도가 바뀌었습니다. 새 승인 금액을 확인해 주세요.")
                paid = o["total"] - sum(r["amount"] for r in o["refunds"])
                amount = integer(d.get("amount"), 1, min(paid, cfg["refundLimit"]))
                full = amount == paid
                restored = {}
                applied = {}
                cancel_group = o["proposal"]["id"] if decline else None
                if decline and not ("claimId" in d or "expectedHistory" in d):
                    require(
                        not any(
                            r.get("cancelGroup") == cancel_group
                            and r["amount"] == amount
                            for r in o["refunds"]
                        ),
                        "이미 같은 금액이 환불됐습니다. 최신 취소 요청을 확인해 주세요.",
                    )
                installment = False
                if selection:
                    outstanding = selection["amount"] - claim.get("refundedAmount", 0)
                    require(
                        amount == min(cfg["refundLimit"], outstanding)
                        and not d.get("units"),
                        "신청한 품목의 환불액을 확인해 주세요.",
                    )
                    installment = amount < outstanding
                    if installment or claim.get("refundedAmount"):
                        require(
                            "expectedHistory" in d,
                            "최신 환불 내역을 확인한 뒤 분할 환불해 주세요.",
                        )
                    claim["refundedAmount"] = claim.get("refundedAmount", 0) + amount
                # A price adjustment keeps units consumed. Explicit whole-unit refunds may restore unshipped units.
                units = d.get("units") or {}
                require(isinstance(units, dict), "복원할 구성을 확인해 주세요.")
                require(
                    all(k in {p["id"] for p in o["lines"]} for k in units),
                    "주문 구성을 확인해 주세요.",
                )
                value = 0
                if o["shipped"] and not selection:
                    require(
                        not any(units.values()),
                        "품목 반품은 고객이 선택한 품목과 수량으로 처리해 주세요.",
                    )
                for p in o["lines"]:
                    left = p["qty"] - o["returned"].get(p["id"], 0)
                    if o["shipped"]:
                        q = (
                            selection["qty"]
                            if selection
                            and not installment
                            and selection["sku"] == p["id"]
                            else 0
                        )
                    else:
                        q = left if full else integer(units.get(p["id"], 0), 0, left)
                    if q:
                        applied[p["id"]] = q
                    if not full and not selection:
                        value += q * p["price"]
                    if not o["shipped"] and q:
                        o["costs"]["raw"] = max(0, o["costs"]["raw"] - q * p["cost"])
                        o["returned"][p["id"]] = o["returned"].get(p["id"], 0) + q
                        for k, n in p["parts"].items():
                            restored[k] = restored.get(k, 0) + q * n
                require(value <= amount, "반환 수량의 상품 금액을 확인해 주세요.")
                for k, n in restored.items():
                    cfg["weeks"][o["week"]][k]["used" + o["channel"].title()] -= n
                self.put(c, "cfg", "store", cfg)
                if selection:
                    kind = "반품 분할 환불" if installment else "상품 반품"
                else:
                    kind = "출고 전 취소" if applied else "금액 보상"
                virtual_pg.refund(self, c, o,
                    dict(
                        kind=kind,
                        amount=amount,
                        time=now(),
                        restored=restored,
                        units=applied,
                        claimId=claim.get("id"),
                        cancelGroup=cancel_group,
                    )
                )
                self.log(c, "refund", o["sid"], order=o["id"])
                if installment:
                    o["history"].append(["반품 분할 환불", now(), actor])
                    self.put(c, "order", o["id"], o)
                    return
                if full and not o["shipped"]:
                    for k in ("raw", "packCost", "labor", "freight", "fee"):
                        o["costs"][k] = 0
                mark("환불완료" if full else claim["previous"])
                all_cancelled = not o["shipped"] and all(
                    o["returned"].get(line["id"], 0) == line["qty"] for line in o["lines"]
                )
                if not full and (decline or all_cancelled):
                    nextclaim = dict(
                        claim,
                        id=token(),
                        opened=now(),
                        resolved="",
                        previous=claim["previous"],
                        balanceOnly=all_cancelled,
                    )
                    o["claims"].append(nextclaim)
                    mark("취소요청")
            elif action == "reship":
                require(
                    o["shipped"] and claim["reason"] in ("품질 불량", "누락", "오배송"),
                    "출고 후 품질·오배송·누락 접수만 재발송할 수 있습니다.",
                )
                require(
                    re.fullmatch(r"\d{8,18}", field(d, "tracking")),
                    "재발송 송장을 입력해 주세요.",
                )
                caps = cfg["weeks"][cfg["week"]]
                quantities = settlement(o)
                require(not quantities["unknown"], "이전 반품 수량을 확인해 주세요.")
                need = {}
                for line, row in zip(o["lines"], quantities["lines"]):
                    if row["kept"]:
                        for comp, count in line["parts"].items():
                            need[comp] = need.get(comp, 0) + row["kept"] * count
                require(need, "재발송할 상품 수량이 없습니다.")
                for k, n in need.items():
                    v = caps[k]
                    require(
                        n
                        <= min(
                            v["safety"] - v.get("reshipUsed", 0),
                            v["confirmed"]
                            - v["usedBrand"]
                            - v["usedSmart"]
                            - v.get("reshipUsed", 0),
                        ),
                        "재발송 안전 여유가 부족합니다. 농가 확약과 배분을 확인해 주세요.",
                    )
                for k, n in need.items():
                    caps[k]["reshipUsed"] = caps[k].get("reshipUsed", 0) + n
                self.put(c, "cfg", "store", cfg)
                o["tracking"] = field(d, "tracking")
                o["costs"]["reship"] += integer(d.get("cost"), 1)
                mark("재발송")
            else:
                mark(claim["previous"])
            claim["resolved"] = now()
            self.log(c, "cs_resolved", o["sid"], order=o["id"])
        elif action == "reship_delivered":
            require(status == "재발송", "재발송 상태를 확인해 주세요.")
            o["delivered"] = now()
            mark("배송완료")
        elif action == "diary":
            day = integer(d.get("day"), 3, 7)
            require(day in (3, 7) and o["delivered"], "도착 후 사용 기록입니다.")
            require(
                (
                    datetime.now(KST).date() - date.fromisoformat(o["delivered"][:10])
                ).days
                >= day,
                "아직 기록일이 되지 않았습니다.",
            )
            body = field(d, "detail", 500)
            require(
                body and str(day) not in o.setdefault("diary", {}),
                "기록 내용과 작성 상태를 확인해 주세요.",
            )
            o["diary"][str(day)] = {"body": body, "time": now()}
        elif action == "unsubscribe":
            require(o.get("marketing"), "수신 동의 상태를 확인해 주세요.")
            o["marketing"] = False
            o["optout"] = now()
            self.put(
                c,
                "consent",
                token(),
                dict(order=o["id"], marketing=False, time=now(), version="demo-1"),
            )
        elif action == "arrive":
            require(status == "배송완료", "배송 완료 후 기록할 수 있습니다.")
            o["arrived"] = True
        elif action == "review":
            require(
                o["delivered"] and not o["reviews"],
                "배송 완료 후 한 번 기록할 수 있습니다.",
            )
            body = field(d, "detail", 500)
            require(len(body) >= 2, "두 글자 이상 작성해 주세요.")
            code = field(d, "sku") or o["lines"][0]["id"]
            require(
                any(l["id"] == code for l in o["lines"]), "구매한 상품을 선택해 주세요."
            )
            o["reviews"].append(
                dict(
                    body=body,
                    time=now(),
                    sku=code,
                    share=d.get("share") is True,
                    approved=False,
                )
            )
        elif action == "exception":
            require(
                field(d, "owner") and field(d, "detail"),
                "담당자와 안내 내용을 입력해 주세요.",
            )
            o["incident"] = True
            o["history"].append([field(d, "detail"), now(), field(d, "owner")])
        else:
            raise ValueError("처리 방식을 확인해 주세요.")
        self.put(c, "order", o["id"], o)

    def masked(self, o, admin=False):
        out = {
            k: v
            for k, v in o.items()
            if k not in ("sid", "customer", "member", "lookupVersion", "buyerEmail")
        }
        if admin:
            out["buyerContact"] = o.get("buyerEmail", "")
        out["settlement"] = settlement(o)
        if not admin:
            out.pop("paymentFeeBps", None)
            out.pop("costs", None)
            out.pop("need", None)
            out["lines"] = [self.public_sku(p) for p in o["lines"]]
        return out

    def profit(self, o):
        return (
            o["total"]
            - sum(r["amount"] for r in o["refunds"])
            - sum(o["costs"].values())
        )
