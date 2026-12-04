#!/usr/bin/env python3
"""Run the private local harvest shop using only Python's standard library."""
import pg_notifications as pg_notify
import pg_payouts
import argparse, gzip, hashlib, hmac, html, json, mimetypes, re, secrets, threading, time
from datetime import date, datetime, timedelta
from pathlib import Path
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit, unquote
from commerce import (
    CommerceAdapter,
    StorageUnavailable,
    QuoteChanged,
    StockShortage,
    DispatchChanged,
    review_signature,
    KST,
    digest,
    field,
    integer,
    now,
    password,
    require,
    token,
)
import fulfillment as ff
from decimal import Decimal
from catalog import THEMES, COMPONENTS
from metrics import metrics

ROOT = Path(__file__).resolve().parent
STORE_RETRY = "지금 주문 저장소를 열 수 없습니다. 잠시 뒤 다시 시도해 주세요."
failures = {}
guard = threading.Lock()


class Forbidden(Exception):
    pass


def allowed(ok):
    if not ok:
        raise Forbidden()


def login_limit(sid, success=False):
    with guard:
        old = [v for v in failures.get(sid, []) if time.time() - v < 600]
        if success:
            failures.pop(sid, None)
            return
        require(len(old) < 20, "시도가 많습니다. 10분 후 다시 시도하세요.")
        failures[sid] = old + [time.time()]


import product_meta
import publication
import customer_access
import workdesk


def dispatch(store, c, path, d, sid):
    s = store.session(c, sid)
    cfg = store.cfg(c)
    role = s.get("role", "")
    staff_key = s.get("staffKey")
    staff = store.get(c, "staff", staff_key) if staff_key else None
    if staff_key and not (staff and staff["enabled"] and staff["role"] == role):
        s.pop("role", None)
        s.pop("staffKey", None)
        store.put(c, "session", sid, s)
        role = ""
    actor = (
        staff["name"]
        if staff and role
        else ("농가" if role == "farm" else "운영 책임자")
    )
    slug = d.get("storefront")
    require(
        slug is None or isinstance(slug, str) and slug in THEMES,
        "상점 주소를 확인해 주세요.",
    )

    def same_brand(o):
        return o and (not slug or o["brand"] == slug)

    result = {}
    if path == "health":
        return {"ready": bool(cfg.get("week") and store.get(c, "secret", "salt"))}
    if path == "instance":
        return {"instance": digest(store.adminpass)[:20]}
    if path == "catalog":
        catalog = store.catalog(c, slug)
        if slug:
            catalog["config"]["theme"] = slug
        return {**catalog, "signed": bool(s.get("member")), "role": role}
    if path == "policy":
        version = field(d, "version")
        if version:
            result = (
                publication.PREVIEW
                if version == "local-1"
                else store.get(c, "policy", version)
            )
            require(result, "정책 버전을 찾을 수 없습니다.")
            return result
        return publication.current_terms(store, c)
    if path in ("recovery-request", "recovery-redeem"):
        login_limit(sid)
        if path == "recovery-request":
            return customer_access.request(store, c, d, slug or cfg["theme"])
        return customer_access.redeem(store, c, d, sid, slug or cfg["theme"])
    if path == "event":
        e = field(d, "event")
        require(
            e
            in (
                "view_home",
                "view_item",
                "view_selection_note",
                "add_to_cart",
                "begin_checkout",
            ),
            "지원하지 않는 기록입니다.",
        )
        store.log(c, e, sid, sku=field(d, "sku"))
    elif path == "auth":
        mode = field(d, "mode")
        login_limit(sid)
        if mode == "launch":
            key = digest(field(d, "password"))
            grant = store.get(c, "grant", key)
            allowed(grant and grant["until"] > time.time())
            s.pop("staffKey", None)
            s["role"] = grant["role"]
            c.execute("delete from records where kind='grant' and key=?", (key,))
        elif mode in ("operator", "farm"):
            valid = (
                store.adminpass
                if mode == "operator"
                else hmac.new(
                    store.adminpass.encode(), b"farm", hashlib.sha256
                ).hexdigest()[:24]
            )
            credential = field(d, "password")
            key = digest(credential)
            person = store.get(c, "staff", key)
            if person and person["enabled"] and person["role"] == mode:
                s["staffKey"] = key
            else:
                allowed(hmac.compare_digest(valid.encode(), credential.encode()))
                s.pop("staffKey", None)
            s["role"] = mode
        elif mode in ("join", "login"):
            email = field(d, "email").lower()
            pw = field(d, "password")
            require(
                re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email) and len(pw) >= 8,
                "이메일과 8자 이상 비밀번호를 확인해 주세요.",
            )
            key = digest(email)
            acct = store.get(c, "member", key)
            if mode == "join":
                require(not acct, "다른 이메일을 사용하거나 로그인해 주세요.")
                salt = token()
                store.put(c, "member", key, dict(salt=salt, hash=password(pw, salt)))
            else:
                allowed(
                    acct
                    and hmac.compare_digest(password(pw, acct["salt"]), acct["hash"])
                )
            s["member"] = key
        else:
            raise ValueError("로그인 방식을 확인해 주세요.")
        store.put(c, "session", sid, s)
        login_limit(sid, True)
    elif path == "logout":
        store.put(c, "session", sid, {})
    elif path == "quote":
        q = store.apply_offer(
            c,
            store.quote(c, d.get("cart"), brand=slug),
            sid,
            field(d, "offer"),
            slug or cfg["theme"],
        )
        q["review"] = review_signature(q, slug or cfg["theme"])
        q.pop("need")
        q["lines"] = [store.public_sku(p) for p in q["lines"]]
        return q
    elif path == "checkout-outcome":
        return store.resolve_attempt(c, d, sid)
    elif path == "checkout":
        return store.charge(c, d, sid)
    elif path == "lookup":
        login_limit(sid)
        o = store.get(c, "order", field(d, "id").upper())
        allowed(
            same_brand(o)
            and not o.get("member")
            and hmac.compare_digest(
                store.guestkey(c, o).encode(), field(d, "lookup").encode()
            )
        )
        s["grants"] = list(set(s.get("grants", []) + [o["id"]]))
        store.put(c, "session", sid, s)
        login_limit(sid, True)
    elif path == "orders":
        return {
            "orders": [
                store.masked(o)
                for o in reversed(store.all(c, "order"))
                if same_brand(o) and store.owns(c, sid, o)
            ]
        }
    elif path == "order":
        o = store.get(c, "order", field(d, "id"))
        allowed(same_brand(o) and store.owns(c, sid, o))
        return dict(
            order={
                **store.masked(o),
                "shipReview": ff.needs_ship_date(o),
                "noteLines": ff.note_lines(o),
            },
            lookup=store.guestkey(c, o),
        )
    elif path == "proposal-decision":
        o = store.get(c, "order", field(d, "id"))
        allowed(same_brand(o) and store.owns(c, sid, o))
        return ff.decide(store, c, o, d)
    elif path == "customer-action":
        o = store.get(c, "order", field(d, "id"))
        allowed(same_brand(o) and store.owns(c, sid, o))
        action = field(d, "action")
        require(
            action in ("claim", "arrive", "review", "diary", "unsubscribe"),
            "요청을 확인해 주세요.",
        )
        store.change(c, o, action, d, "고객")
    elif path == "reviews":
        code = field(d, "sku")
        require(store.get(c, "sku", code), "상품을 확인해 주세요.")
        return {
            "rows": [
                {"body": r["body"], "time": r["time"]}
                for o in store.all(c, "order")
                if same_brand(o) and o["delivered"]
                for r in o["reviews"]
                if r.get("sku") == code and r.get("share") and r.get("approved")
            ]
        }
    elif path == "alert":
        email = field(d, "email").lower()
        require(
            re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email) and d.get("agree") is True,
            "이메일과 출시 안내 동의를 확인해 주세요.",
        )
        store.put(
            c,
            "alert",
            digest((slug or cfg["theme"]) + ":" + email),
            dict(
                brand=slug or cfg["theme"],
                email=email,
                launch=True,
                marketing=d.get("marketing") is True,
                source=field(d, "source") or "direct",
                time=now(),
                version="demo-1",
            ),
        )
        store.log(c, "signup_launch_alert", sid)
    elif path == "inquiry":
        require(
            len(field(d, "detail", 500)) >= 3, "문의 내용을 세 글자 이상 적어 주세요."
        )
        item_id = field(d, "sku")
        product = store.get(c, "sku", item_id) if item_id else None
        if item_id:
            require(
                product and not product.get("archived"), "문의할 상품을 확인해 주세요."
            )
        related = field(d, "order")
        if related:
            order = store.get(c, "order", related)
            allowed(
                order
                and order["brand"] == (slug or cfg["theme"])
                and store.owns(c, sid, order)
            )
        key = "CS-" + secrets.token_hex(3).upper()
        store.put(
            c,
            "inquiry",
            key,
            dict(
                id=key,
                brand=slug or cfg["theme"],
                sid=sid,
                sku=item_id,
                order=related,
                member=s.get("member"),
                productName=store.describe(c, cfg, product)["name"] if product else "",
                body=field(d, "detail", 500),
                time=now(),
                answer="",
                resolved="",
            ),
        )
        store.log(c, "cs_open", sid)
        return {"id": key}
    elif path == "inquiries":
        item_id = field(d, "sku")
        return {
            "rows": [
                {k: v for k, v in a.items() if k not in ("sid", "member")}
                for a in store.all(c, "inquiry")
                if (
                    (
                        a.get("order")
                        and store.owns(c, sid, store.get(c, "order", a["order"]))
                    )
                    or (
                        not a.get("order")
                        and (
                            (not a.get("member") and a["sid"] == sid)
                            or s.get("member")
                            and a.get("member") == s["member"]
                        )
                    )
                )
                and a.get("brand", cfg["theme"]) == (slug or cfg["theme"])
                and (
                    not item_id
                    or (
                        a.get("sku") == item_id
                        and a.get("brand", cfg["theme"]) == (slug or cfg["theme"])
                    )
                )
            ]
        }
    elif path.startswith("admin/"):
        allowed(
            role == "operator"
            or (
                role == "farm"
                and path
                in (
                    "admin/farm",
                    "admin/ack",
                    "admin/ack-cutoff",
                    "admin/packing-note",
                    "admin/farm-dispatch",
                    "admin/farm-hold",
                )
            )
        )
        if path not in ("admin/data", "admin/farm", "admin/packing-note"):
            store.put(
                c,
                "staff-audit",
                token(),
                dict(actor=actor, action=path[6:], time=now(), target=field(d, "id")),
            )
        if path == "admin/recovery-issue":
            return customer_access.issue(store, c, d)
        if path == "admin/staff-create":
            allowed(not staff_key)
            name, job = field(d, "name"), field(d, "role")
            require(name and job in ("operator", "farm"), "담당자와 역할을 확인하세요.")
            secret = secrets.token_urlsafe(24)
            key = digest(secret)
            store.put(c, "staff", key, dict(id=key, name=name, role=job, enabled=True))
            return {"secret": secret, "destination": name}
        if path == "admin/staff-revoke":
            allowed(not staff_key)
            person = store.get(c, "staff", field(d, "id"))
            require(person, "담당자를 확인하세요.")
            person["enabled"] = False
            store.put(c, "staff", person["id"], person)
            return {"ok": True}
        if path in ("admin/farm-hold", "admin/resolve-hold"):
            allowed((path == "admin/farm-hold") == (role == "farm"))
            workdesk.hold(store, c, d, path == "admin/resolve-hold", actor)
            return {"ok": True}
        if path == "admin/notice-state":
            workdesk.notice_state(store, c, d, actor)
            return {"ok": True}
        if path == "admin/payout-sync":
            pg_payouts.import_receipts(c)
            return {"reconciliation": "가상 PG 입금 기록을 동기화했습니다."}
        if path in ("admin/payout-close", "admin/payout-correct"):
            brand = field(d, "brand")
            require(brand in THEMES, "정산할 브랜드를 선택하세요.")
            if path == "admin/payout-close":
                cycle = pg_payouts.close(c, brand, field(d, "revision"), now())
                return {"reconciliation": f"{cycle}회차를 마감했습니다."}
            pg_payouts.rectify(c, brand, integer(int(field(d, "cycle")), 1, 2**53-1), int(field(d, "gap")), field(d, "revision"), now())
            return {"reconciliation": "가상 PG 입금 명세를 대조했습니다."}
        if path == "admin/pg-reconcile":
            oid = field(d, "id")
            require(store.get(c, "virtual-pg", oid), "가상 PG 주문을 선택해 주세요.")
            count = pg_notify.reconcile(c, time.time(), oid)
            return {"reconciliation": f"입금 명세를 대조했습니다. 누락 알림 {count}건을 복구했습니다."}
        if path == "admin/ledger":
            workdesk.ledger(store, c, d, actor)
            return {"ok": True}
        if path == "admin/recall-outcome":
            o = store.get(c, "order", field(d, "id"))
            require(o and o.get("hold"), "회수 대상 주문을 확인하세요.")
            status, detail = field(d, "state"), field(d, "detail")
            require(
                status in ("고객 연락 중", "회수 완료", "폐기 확인", "취소·환불 확인")
                and detail,
                "회수 상태와 확인 근거를 입력하세요.",
            )
            require(
                str(len(o["history"])) == str(d.get("expectedHistory")),
                "회수 이력을 다시 확인하세요.",
            )
            require(
                status != "취소·환불 확인" or o["status"] == "환불완료",
                "먼저 환불 처리를 확인하세요.",
            )
            o["recallOutcome"] = dict(state=status, detail=detail, time=now())
            o["history"].append(
                ["회수 처리 · " + status + " · " + detail, now(), actor]
            )
            store.put(c, "order", o["id"], o)
            return {"ok": True}
        if path == "admin/collection":
            workdesk.collection(store, c, d, actor)
            return {"ok": True}
        if path == "admin/reschedule":
            return ff.reschedule(store, c, d)
        if path == "admin/propose":
            return ff.propose(store, c, d)
        if path == "admin/issue-cutoff":
            return ff.issue(store, c, d)
        if path == "admin/ack-cutoff":
            allowed(role == "farm")
            return ff.acknowledge(store, c, d)
        if path == "admin/farm-dispatch":
            allowed(role == "farm")
            po = field(d, "po")
            o = store.get(c, "order", field(d, "id"))
            doc = store.get(c, "farm-po", po)
            allowed(o and doc and o.get("farmPo") == po
                    and any(row["id"] == o["id"] for row in doc["rows"]))
            require(d.get("expectedStatus") in ("농가수신", "포장", "출고")
                    and "expectedHistory" in d, "발주서를 다시 열어 주세요.")
            if d["expectedStatus"] == "출고":
                require(d.get("receiptConfirmed") == "yes", "수령 완료를 확인해 주세요.")
            store.change(c, o, "advance", d, "농가")
            return {"status": o["status"]}
        if path == "admin/campaign":
            budget = integer(d.get("budget"))
            balance = workdesk.campaign_budget(store.all(c, "order"))
            require(
                budget >= balance["spent"] + balance["reserved"],
                "이미 사용했거나 고객에게 약속한 금액 이상으로 입력하세요.",
            )
            cfg.update(campaignBudget=budget, campaignPaused=d.get("state") == "paused")
            store.put(c, "cfg", "store", cfg)
            return {"ok": True}
        if path == "admin/second-table":
            require(
                not cfg.get("campaignPaused"), "새 재구매 안내가 중단되어 있습니다."
            )
            orders = store.all(c, "order")
            balance = workdesk.campaign_budget(orders)
            budget = cfg.get("campaignBudget", 0 if cfg.get("approvedOnly") else None)
            available = (
                None
                if budget is None
                else max(0, budget - balance["spent"] - balance["reserved"])
            )
            sent = [o for o in orders if o.get("offer")]
            require(
                not sent
                or sum(bool(o.get("optout")) for o in sent) / len(sent) <= 0.04,
                "수신 거부율이 4%를 초과해 안내를 중단했습니다.",
            )
            count = 0
            for o in orders:
                if (
                    o.get("offer")
                    or not o.get("marketing")
                    or o["repeat"]
                    or o["incident"]
                    or o["status"] != "배송완료"
                ):
                    continue
                if (
                    datetime.now(KST).date() - date.fromisoformat(o["delivered"][:10])
                ).days < cfg.get("useDays", 7):
                    continue
                group = int(o["customer"][-2:], 16) % 2
                grant = (
                    min(cfg["shipping"], max(0, store.profit(o) - 1)) if group else 0
                )
                if available is not None:
                    grant = min(grant, available)
                    available -= grant
                o["offer"] = {
                    "group": "안내+배송 혜택" if grant else "안내만",
                    "limit": grant,
                    "time": now(),
                }
                o.setdefault("messages", []).append(
                    "지난 상자를 다 드셨나요? 같은 구성과 새 출고일을 확인하세요."
                )
                store.put(c, "order", o["id"], o)
                count += 1
            return {"prepared": count}
        if path == "admin/review":
            o = store.get(c, "order", field(d, "id"))
            require(
                o and o["reviews"] and o["reviews"][0].get("share"),
                "공개에 동의한 후기를 확인해 주세요.",
            )
            o["reviews"][0]["approved"] = d.get("approve") == "yes"
            store.put(c, "order", o["id"], o)
            return {"ok": True}
        if path == "admin/publish-policy":
            publication.publish(store, c, d)
            return {"ok": True}
        if path == "admin/sale-review":
            publication.approve(store, c, d)
            return {"ok": True}
        if path == "admin/sale-mode":
            require(
                d.get("mode") in ("preview", "approved"), "판매 기준을 선택해 주세요."
            )
            cfg["approvedOnly"] = d["mode"] == "approved"
            store.put(c, "cfg", "store", cfg)
            return {"ok": True}
        if path == "admin/farm-proof":
            p = store.get(c, "sku", field(d, "id"))
            require(p, "상품을 선택해 주세요.")
            verified = d.get("verified") is True
            if verified:
                require(
                    all(field(d, k) for k in ("producer", "origin", "reference")),
                    "생산자·원산지·검토 근거를 모두 입력해 주세요.",
                )
            p.update(
                verified=verified,
                producer=field(d, "producer") if verified else "",
                origin=field(d, "origin") if verified else "",
                farmStory=field(d, "farmStory", 1000) if verified else "",
            )
            store.put(c, "sku", p["id"], p)
            store.put(
                c,
                "evidence",
                p["id"],
                {
                    "reference": field(d, "reference"),
                    "approved": verified,
                    "batch": cfg["notesBySku"][p["id"]]["batch"],
                    "time": now(),
                },
            )
            return {"ok": True}
        if path == "admin/channel-try":
            key = field(d, "external")
            require(re.fullmatch(r"[\w-]{3,50}", key), "채널 주문번호를 입력하세요.")
            c.execute("savepoint channel_import")
            try:
                result = dispatch(store, c, "admin/import", d, sid)
            except ValueError as e:
                c.execute("rollback to channel_import")
                message = str(e)
                entry = dict(
                    id=key,
                    same=False,
                    message=message,
                    time=now(),
                    map=field(d, "map"),
                    qty=d.get("qty"),
                    job="import",
                    status="",
                    tracking="",
                )
                store.put(c, "channel-check", key, entry)
                result = {"retry": message}
            else:
                old = store.get(c, "channel-check", key)
                if old and old.get("job") == "import":
                    store.put(
                        c,
                        "channel-check",
                        key,
                        dict(old, same=True, message="수집 완료", time=now()),
                    )
            c.execute("release channel_import")
            return result
        if path == "admin/reconcile":
            key = field(d, "external")
            oid = store.get(c, "channel", key)
            require(key and field(d, "status"), "채널 주문번호와 상태를 입력하세요.")
            check = dict(
                id=key,
                status=field(d, "status"),
                tracking=field(d, "tracking"),
                time=now(),
            )
            if not oid:
                message = "수집되지 않은 주문 · 옵션 확인 후 수집 및 재대조"
                store.put(
                    c, "channel-check", key, dict(check, same=False, message=message)
                )
                return {"reconciliation": message}
            o = store.get(c, "order", oid)
            same = o["status"] == field(d, "status") and o["tracking"] == field(
                d, "tracking"
            )
            store.put(
                c,
                "channel-check",
                key,
                dict(check, same=same, message="일치" if same else "상태·송장 차이"),
            )
            return {
                "reconciliation": (
                    "일치"
                    if same
                    else "차이 있음 · 운영 기록 "
                    + o["status"]
                    + " / "
                    + (o["tracking"] or "송장 미등록")
                ),
                "id": oid,
            }
        if path == "admin/data":
            statements = pg_notify.notifications(c)
            virtual_ledgers = {row["order"]: row for row in store.all(c, "virtual-pg")}
            orders = store.all(c, "order")
            cohorts = [
                {
                    "group": group,
                    "prepared": sum(
                        o.get("offer", {}).get("group") == group
                        for o in orders
                        if o.get("offer")
                    ),
                    "used": sum(
                        bool(o["offer"].get("redeemed"))
                        for o in orders
                        if o.get("offer") and o["offer"]["group"] == group
                    ),
                    "optout": sum(
                        bool(o.get("optout"))
                        for o in orders
                        if o.get("offer") and o["offer"]["group"] == group
                    ),
                }
                for group in ("안내만", "안내+배송 혜택")
            ]
            return dict(
                config=cfg,
                inventoryRemaining={
                    week: {code: store.component_remaining(cfg, week, code) for code in crops}
                    for week, crops in cfg["weeks"].items()
                },
                asOf=now(),
                payouts=pg_payouts.report(c, THEMES, now()),
                campaign=workdesk.campaign_budget(orders),
                cohorts=cohorts,
                recoveries=customer_access.pending(store, c),
                expired=store.all(c, "recovery-expired")[-40:],
                staff=store.all(c, "staff"),
                manageStaff=not staff_key,
                audits=store.all(c, "staff-audit")[-40:],
                notices=store.all(c, "notice"),
                checks=store.all(c, "channel-check"),
                ledgers={
                    r["id"]: workdesk.compare(store.get(c, "order", r["id"]), r)
                    for r in store.all(c, "ledger")
                },
                policy=publication.current_terms(store, c),
                reviews={
                    p["id"]: {
                        brand: publication.review(store, c, cfg, p, brand)
                        for brand in THEMES
                    }
                    for p in store.all(c, "sku")
                },
                cutoffs=ff.cutoff_groups(orders),
                holds=ff.cutoff_holds(orders),
                farmPos=sorted(
                    (
                        {**p, "lines": ff.original_totals(p)}
                        for p in store.all(c, "farm-po")
                    ),
                    key=lambda p: p["created"],
                    reverse=True,
                ),
                items=[store.describe(c, cfg, p) for p in store.all(c, "sku")],
                recallItems=[
                    dict(id=p["id"], name=p["name"], archived=p.get("archived", False))
                    for p in store.all(c, "sku", include_archived=True)
                ],
                orders=[
                    {
                        **store.masked(o, True),
                        "virtualLedger": virtual_ledgers.get(o["id"]),
                        "pgStatement": statements.get(o["id"], []),
                        "shipReview": ff.needs_ship_date(o),
                        "profit": store.profit(o),
                    }
                    for o in reversed(orders)
                ],
                metrics=metrics(store, c),
                inquiries=[
                    {k: v for k, v in a.items() if k != "sid"}
                    for a in store.all(c, "inquiry")
                ],
                alerts=len(store.all(c, "alert")),
            )
        if path == "admin/packing-note":
            o = store.get(c, "order", field(d, "id"))
            allowed(
                o
                and o.get("farmPo")
                and ff.packing(o)
                and o["status"] in ("발주전달", "농가수신", "포장")
                and not o.get("hold")
            )
            lines = ff.note_lines(o)
            return dict(
                id=o["id"],
                brand=o["brand"],
                status=o["status"],
                tracking=o["tracking"],
                lines=lines,
                version=ff.signature([o["status"], lines]),
            )
        if path == "admin/farm":
            return {
                "batches": ff.batch_receipts(store, c),
                "rows": [
                    {
                        k: o[k]
                        for k in (
                            "id",
                            "ship",
                            "name",
                            "phone",
                            "zip",
                            "address",
                            "memo",
                            "status",
                        )
                    }
                    | {
                        "lines": [
                            [
                                p["name"],
                                p["qty"] - o["returned"].get(p["id"], 0),
                                p["batch"],
                            ]
                            for p in o["lines"]
                            if p["qty"] > o["returned"].get(p["id"], 0)
                        ]
                    }
                    for o in store.all(c, "order")
                    if not o.get("farmPo")
                    and ff.packing(o)
                    and not o.get("hold")
                    and o["status"] in ("발주전달", "농가수신", "포장")
                ],
            }
        if path in ("admin/action", "admin/ack"):
            o = store.get(c, "order", field(d, "id"))
            require(o, "주문을 확인해 주세요.")
            if path.endswith("ack"):
                require(o["status"] == "발주전달", "수신할 발주서를 확인해 주세요.")
            store.change(
                c,
                o,
                "advance" if path.endswith("ack") else field(d, "action"),
                d,
                "농가" if role == "farm" else "운영자",
            )
        elif path == "admin/recall":
            batch = field(d, "batch")
            sku = store.get(c, "sku", field(d, "id"))
            reason = field(d, "detail")
            require(batch and sku and reason, "상품·배치·안내를 입력해 주세요.")
            hits = 0
            parts = set(sku["parts"])
            for product in store.all(c, "sku"):
                descriptor = store.describe(c, cfg, product)
                if batch in [
                    descriptor["batch"],
                    *descriptor["componentBatches"],
                ] and parts.intersection(product["parts"]):
                    product["paused"] = True
                    store.put(c, "sku", product["id"], product)
            for o in store.all(c, "order"):
                if (
                    any(
                        batch in [p["batch"], *p.get("componentBatches", [])]
                        and parts.intersection(p["parts"])
                        for p in o["lines"]
                    )
                    and o["status"] != "환불완료"
                ):
                    o.pop("recallOutcome", None)
                    o["incident"] = True
                    o["hold"] = True
                    o["history"].append(["회수 안내 · " + reason, now(), "운영자"])
                    o.setdefault("messages", []).append("회수 안내 · " + reason)
                    store.put(c, "order", o["id"], o)
                    hits += 1
            return {"countOrders": hits}
        elif path == "admin/note":
            checked = integer(d.get("checked"), 1)
            selected = integer(d.get("selected"), 0, checked)
            excluded = field(d, "excluded")
            require(excluded and field(d, "batch"), "배치와 제외 기준을 확인해 주세요.")
            key = field(d, "id") or "tomato"
            require(key in cfg["notesBySku"], "선별 대상 상품을 확인해 주세요.")
            old = cfg["notesBySku"][key]
            same = old["batch"] == field(d, "batch")
            dates = {
                k: d.get(k, old.get(k, "") if same else "")
                for k in ("harvestDate", "packDate")
            }
            for value in dates.values():
                require(
                    isinstance(value, str)
                    and (
                        not value
                        or re.fullmatch(r"\d{4}-\d\d-\d\d", value)
                        and date.fromisoformat(value) <= datetime.now(KST).date()
                    ),
                    "기록일은 오늘까지 입력할 수 있습니다.",
                )
            require(
                not all(dates.values()) or dates["harvestDate"] <= dates["packDate"],
                "포장일은 수확일 이후여야 합니다.",
            )
            cfg["notesBySku"][key] = {
                **dates,
                "batch": field(d, "batch"),
                "stats": dict(
                    checked=checked, selected=selected, excluded=excluded, sample=True
                ),
            }
            if key == "tomato":
                cfg["batch"] = field(d, "batch")
                cfg["noteStats"] = cfg["notesBySku"][key]["stats"]
            store.put(c, "cfg", "store", cfg)
        elif path == "admin/costs":
            o = store.get(c, "order", field(d, "id"))
            require(o, "주문을 확인해 주세요.")
            for k in o["costs"]:
                if k in d:
                    value = integer(d[k])
                    require(k != "fee" or "paymentFeeBps" not in o or value == o["costs"][k], "가상 PG 수수료는 환불 후 잔액으로 계산합니다.")
                    o["costs"][k] = value
            o["history"].append(["비용 대조", now(), "운영자"])
            store.put(c, "order", o["id"], o)
        elif path == "admin/reply":
            a = store.get(c, "inquiry", field(d, "id"))
            require(a and field(d, "answer", 500), "답변을 입력해 주세요.")
            a.update(answer=field(d, "answer", 500), resolved=now())
            store.put(c, "inquiry", a["id"], a)
            store.log(c, "cs_resolved", a["sid"])
        elif path == "admin/sku":
            p = store.get(c, "sku", field(d, "id"))
            require(p and not p.get("archived"), "판매 중인 상품을 확인해 주세요.")
            for k in (
                "name",
                "weight",
                "tolerance",
                "criterion",
                "storage",
                "serve",
                "portion",
                "prepTime",
                "map",
            ):
                if k in d:
                    require(field(d, k), k + " 값을 입력해 주세요.")
                    p[k] = field(d, k)
            for k in ("price", "cost", "limit"):
                if k in d:
                    p[k] = integer(d[k], 1)
            if "weight" in d and p["id"] != "tablebox":
                match = re.fullmatch(r"(\d+(?:\.\d{1,3})?)\s*(kg|g)", p["weight"], re.I)
                require(match, "중량을 g 또는 kg 단위로 입력해 주세요.")
                grams = Decimal(match[1]) * (1000 if match[2].lower() == "kg" else 1)
                require(
                    grams == int(grams) and grams >= 1,
                    "중량은 1 g 이상의 정수 그램으로 입력해 주세요.",
                )
                p["grams"] = int(grams)
            if "paused" in d:
                p["paused"] = bool(d["paused"])
            if "components" in d:
                require(
                    p["id"] == "tablebox", "혼합 구성 상품에서 구성품을 변경해 주세요."
                )
                parts = {
                    k: integer(d["components"].get(k, 0), 0, 10) for k in COMPONENTS
                }
                require(any(parts.values()), "구성품을 한 가지 이상 선택해 주세요.")
                p["parts"] = {k: v for k, v in parts.items() if v}
            require(
                all(
                    v["id"] == p["id"] or v["map"] != p["map"]
                    for v in store.all(c, "sku")
                ),
                "이미 연결한 채널 옵션입니다.",
            )
            store.put(c, "sku", p["id"], p)
        elif path == "admin/cap":
            week = field(d, "week")
            comp = field(d, "comp")
            require(
                week in cfg["weeks"] and comp in cfg["weeks"][week],
                "주차와 원물 구성을 확인해 주세요.",
            )
            cap = cfg["weeks"][week][comp]
            fields = ("cap", "confirmed", "brand", "smart", "safety")
            if "expectedAllocation" in d:
                require(d["expectedAllocation"] == ",".join(str(cap[k]) for k in fields),
                        "다른 운영자가 배분을 변경했습니다. 재고를 새로 조회한 뒤 저장해 주세요.")
            for k in fields:
                cap[k] = integer(d.get(k))
            require(
                cap["cap"] == 0
                or cap["brand"] + cap["smart"] + cap["safety"] <= cap["cap"],
                "채널 배분과 안전 여유의 합이 상한을 초과합니다.",
            )
            store.put(c, "cfg", "store", cfg)
        elif path == "admin/config":
            if "theme" in d:
                require(d["theme"] in THEMES, "테마를 확인해 주세요.")
                cfg["theme"] = d["theme"]
            if "week" in d:
                require(d["week"] in cfg["weeks"], "등록한 주차를 선택해 주세요.")
                cfg["week"] = d["week"]
            for k in (
                "shipping",
                "free",
                "refundLimit",
                "shipDays",
                "retention",
                "useDays",
            ):
                if k in d:
                    cfg[k] = integer(
                        d[k], 0, 365 if k in ("retention", "shipDays") else 10000000
                    )
            if "cutoff" in d:
                require(
                    re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", field(d, "cutoff")),
                    "마감 시간을 확인해 주세요.",
                )
                cfg["cutoff"] = field(d, "cutoff")
            for k in ("notice", "replyHours"):
                if k in d:
                    cfg[k] = field(d, k)
            for k in ("holidays", "blocked"):
                if k in d:
                    values = [
                        s.strip() for s in field(d, k, 500).split(",") if s.strip()
                    ]
                    if k == "holidays":
                        for v in values:
                            date.fromisoformat(v)
                    else:
                        require(
                            all(re.fullmatch(r"\d{1,5}", v) for v in values),
                            "우편번호 앞자리를 확인해 주세요.",
                        )
                    cfg[k] = values
            store.put(c, "cfg", "store", cfg)
        elif path == "admin/import":
            key = field(d, "external")
            require(re.fullmatch(r"[\w-]{3,50}", key), "채널 주문번호를 입력해 주세요.")
            prior = store.get(c, "channel", key)
            if prior:
                return {"id": prior, "duplicate": True}
            match = next(
                (p for p in store.all(c, "sku") if p["map"] == field(d, "map")), None
            )
            require(match, "채널 옵션 매핑을 확인하고 재처리하세요.")
            cart = {match["id"]: integer(d.get("qty"), 1, match["limit"])}
            q = store.quote(c, cart, "smart")
            out = store.charge(
                c,
                {
                    **d,
                    "attempt": "channel-" + key,
                    "cart": cart,
                    "expected": q["total"],
                    "method": "channel",
                    "source": "smart",
                    "agree": True,
                },
                "smart-import",
                "smart",
            )
            store.put(c, "channel", key, out["id"])
            return {"id": out["id"]}
        elif path == "admin/purge":
            days = cfg["retention"]
            threshold = (datetime.now(KST) - timedelta(days=days)).isoformat()
            n = 0
            for o in store.all(c, "order"):
                closed = o["delivered"] or (
                    o["history"][-1][1] if o["status"] == "환불완료" else ""
                )
                if (
                    closed
                    and closed < threshold
                    and o["name"]
                    and not any(not a["resolved"] for a in o["claims"])
                ):
                    c.execute(
                        "delete from records where kind='recovery' and json_extract(value,'$.identity')=?",
                        (o["id"],),
                    )
                    for k in ("name", "phone", "address", "zip", "memo", "buyerEmail"):
                        o[k] = ""
                    store.put(c, "order", o["id"], o)
                    n += 1
            return {"count": n}
        else:
            raise ValueError("지원하지 않는 관리 작업입니다.")
    else:
        raise ValueError("페이지 주소를 확인해 주세요.")
    return {"ok": True}


class Handler(BaseHTTPRequestHandler):
    server_version = "HarvestDemo"

    def log_message(self, *args):
        pass

    def response(self, code, content, mime, extra=None):
        encode = (
            "gzip" in self.headers.get("Accept-Encoding", "")
            and len(content) > 1000
            and (mime.startswith("text/") or "javascript" in mime or "json" in mime)
        )
        if encode:
            content = gzip.compress(content, compresslevel=5)
        self.send_response(code)
        if encode:
            self.send_header("Content-Encoding", "gzip")
            self.send_header("Vary", "Accept-Encoding")
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(content)))
        self.send_header(
            "Cache-Control",
            "public,max-age=3600" if "/assets/" in self.path else "no-store",
        )
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'",
        )
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(content)

    def do_GET(self):
        path = unquote(urlsplit(self.path).path)
        brand_match = re.fullmatch(r"/stores/([a-z]+)(/item/[a-z]+|/)?", path)
        brand = None
        if brand_match:
            brand = brand_match[1]
            if brand not in THEMES:
                return self.send_error(404)
            path = brand_match[2] or "/"
        elif path in ("/stores", "/stores/"):
            path = "/"
        root = (ROOT / "static").resolve()
        file = (root / path.lstrip("/")).resolve()
        if not file.is_relative_to(root):
            return self.send_error(404)
        if (
            path == "/"
            or path == "/admin"
            or path == "/farm"
            or path.startswith("/item/")
        ):
            file = root / "index.html"
        if not file.is_file():
            return self.send_error(404)
        body = file.read_bytes()
        if path.startswith("/item/") and file.name == "index.html":
            try:
                with self.server.store.tx() as c:
                    store = self.server.store
                    cfg = store.cfg(c)
                    p = store.get(c, "sku", path[6:])
                    if p and not p.get("archived"):
                        brand = brand or cfg["theme"]
                        approved = (
                            cfg.get("approvedOnly")
                            and cfg.get("termsVersion")
                            and publication.review(store, c, cfg, p, brand)["ready"]
                        )
                        p = store.describe(c, cfg, p)
            except StorageUnavailable:
                return self.response(
                    503, STORE_RETRY.encode(), "text/plain; charset=utf-8"
                )
            if not p or p.get("archived"):
                return self.send_error(404)
            preload = ""
            if brand and p["id"] in COMPONENTS.values():
                im = "/assets/pack-" + brand + "-" + p["id"]
                revision = "?series=white" if brand == "ersa" else "?series=2"
                preload = (
                    f'<link rel="preload" as="image" href="{im}-320.webp{revision}" '
                    f'imagesrcset="{im}-320.webp{revision} 320w, {im}-620.webp{revision} 620w" '
                    'imagesizes="(max-width: 700px) 100vw, 70vw" fetchpriority="high">'
                )
            body = (
                product_meta.decorate(body.decode(), p, brand, approved)
                .replace("</head>", preload + "</head>")
                .encode()
            )
        if brand and file.name == "index.html":
            body = (
                body.decode()
                .replace("고운밭 · 제철 상점", THEMES[brand][0] + " · 제철 상점")
                .replace("#203b31", THEMES[brand][2])
                .encode()
            )
        self.response(
            200, body, mimetypes.guess_type(file)[0] or "application/octet-stream"
        )

    def do_POST(self):
        headers = {}
        status = 200
        try:
            host = self.headers.get("Host", "")
            allowed(
                host in self.server.hosts
                and self.headers.get("Origin", "http://" + host) == "http://" + host
            )
            require(
                self.path.startswith("/api/")
                and self.headers.get("Content-Type", "").startswith("application/json"),
                "JSON 요청을 확인해 주세요.",
            )
            length = int(self.headers.get("Content-Length", 0))
            require(0 < length <= 64000, "요청 크기를 확인해 주세요.")
            body = self.rfile.read(length)
            d = json.loads(body)
            require(isinstance(d, dict), "요청 형식을 확인해 주세요.")
            if self.path == pg_notify.PATH:
                with self.server.store.tx() as c:
                    secret = self.server.store.get(c, "secret", "pg-webhook")
                    supplied = self.headers.get("X-Virtual-PG-Signature", "")
                    allowed(hmac.compare_digest(pg_notify.signature(secret, body), supplied))
                    out = pg_notify.receive(c, d)
                self.response(200, json.dumps(out).encode(), "application/json")
                return
            cookies = SimpleCookie()
            cookies.load(self.headers.get("Cookie", ""))
            raw = cookies["harvest"].value if "harvest" in cookies else ""
            if not re.fullmatch(r"[\w-]{32}", raw):
                raw = token()
                headers["Set-Cookie"] = (
                    "harvest="
                    + raw
                    + "; Path=/; HttpOnly; SameSite=Strict; Max-Age=2592000"
                )
            with self.server.store.tx() as c:
                epoch = self.server.store.get(c, "secret", "session-epoch") or ""
                sid = digest(epoch + raw)
                out = dispatch(self.server.store, c, self.path[5:], d, sid)
            if self.path == "/api/logout":
                headers["Set-Cookie"] = (
                    "harvest=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0"
                )
        except StorageUnavailable:
            status = 503
            out = {"error": STORE_RETRY, "code": "storage_unavailable"}
        except DispatchChanged as e:
            status = 409
            out = {"error": str(e), "code": "dispatch_changed"}
        except ff.ProposalChanged as e:
            status = 409
            out = {"error": str(e), "code": "proposal_changed"}
        except StockShortage as e:
            status = 409
            out = {"error": str(e), "code": "stock_shortage"}
        except QuoteChanged as e:
            status = 409
            out = {"error": str(e), "code": "quote_changed"}
        except Forbidden:
            status = 403
            out = {"error": "권한 또는 조회 정보가 일치하지 않습니다."}
        except (ValueError, TypeError, KeyError) as e:
            status = 400
            out = {"error": str(e)}
        except Exception:
            import traceback

            traceback.print_exc()
            status = 500
            out = {"error": "처리 중 문제가 발생했습니다. 잠시 후 다시 시도해 주세요."}
        self.response(
            status,
            json.dumps(out, ensure_ascii=False).encode(),
            "application/json; charset=utf-8",
            headers,
        )


class MallServer(ThreadingHTTPServer):
    def serve_forever(self, poll_interval=0.5):
        if not self.deliver_pg:
            return super().serve_forever(poll_interval)
        stop = threading.Event()
        sender = threading.Thread(target=pg_notify.worker, args=(self.store, self.server_port, stop, now), daemon=True)
        sender.start()
        try:
            super().serve_forever(poll_interval)
        finally:
            stop.set()
            sender.join()


def serve(port, folder, *, deliver_pg=True):
    app = MallServer(("127.0.0.1", port), Handler)
    try:
        app.store = CommerceAdapter(folder)
    except BaseException:
        app.server_close()
        raise
    p = app.server_address[1]
    app.deliver_pg = deliver_pg
    app.hosts = {"127.0.0.1:" + str(p), "localhost:" + str(p)}
    return app


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=4387)
    ap.add_argument("--data", default=str(ROOT / ".local"))
    args = ap.parse_args()
    try:
        app = serve(args.port, args.data)
    except StorageUnavailable as error:
        ap.exit(1, f"{error}\n저장 폴더 {Path(args.data).resolve()}\n")
    (app.store.folder / "port").write_text(str(app.server_port))
    print("http://127.0.0.1:" + str(app.server_port), flush=True)
    print("운영 키 위치", app.store.passfile, flush=True)
    app.serve_forever()
