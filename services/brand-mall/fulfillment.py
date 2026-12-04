"""Customer-approved substitutions and cutoff purchase orders, inside the caller's transaction."""

from collections import defaultdict
from datetime import date
import hashlib, json, secrets
import virtual_pg
from commerce import DispatchChanged, field, integer, now, require


def brief(line):
    snapshot = {
        k: line.get(k)
        for k in (
            "id",
            "name",
            "weight",
            "price",
            "batch",
            "composition",
            "componentBatches",
            "qty",
            "tolerance",
            "harvestDate",
            "packDate",
        )
    }
    for key in ("contents", "photo"):
        if key in line:
            snapshot[key] = line[key]
    return snapshot


def matches_offer(line, offered):
    # Pending proposals from older versions lack the photo and structured contents.
    snapshot = brief(line)
    if "contents" in offered:
        rows = offered["contents"]
        current = snapshot.get("contents") or []
        if len(rows) != len(current):
            return False
        snapshot["contents"] = [
            {k: row.get(k) for k in original} for original, row in zip(rows, current)
        ]
    return all(
        snapshot.get(key) == value
        for key, value in offered.items()
        if key not in ("refund", "fingerprint")
    )


def pending(order):
    return order.get("proposal", {}).get("state") == "pending"


def needs_ship_date(o):
    return o["status"] == "결제완료" and not o.get("farmPo") and o["ship"] < now()[:10]


def reschedule(store, c, d):
    o = store.get(c, "order", field(d, "id"))
    require(
        o and needs_ship_date(o) and o["ship"] == field(d, "previous"),
        "주문 또는 출고일이 바뀌었습니다. 최신 주문을 확인해 주세요.",
    )
    ship = date.fromisoformat(field(d, "ship"))
    cfg = store.cfg(c)
    require(
        ship.isoformat() >= now()[:10]
        and ship.weekday() < 5
        and ship.isoformat() not in cfg["holidays"],
        "오늘 이후의 출고 가능한 영업일을 선택해 주세요.",
    )
    old = o["ship"]
    o["ship"] = ship.isoformat()
    message = (
        "예상 출고일 변경 · "
        + old
        + " → "
        + o["ship"]
        + ". 원하지 않으면 출고 전 취소를 요청해 주세요."
    )
    o.setdefault("messages", []).append(message)
    o["history"].append([message, now(), "운영자"])
    store.put(c, "order", o["id"], o)
    return {"ok": True}


def cutoff_holds(orders):
    held = []
    for o in orders:
        if o.get("farmPo") or o["status"] not in ("결제완료", "취소요청"):
            continue
        reasons = []
        if pending(o):
            reasons.append("고객 선택 대기")
        if o.get("hold"):
            reasons.append("회수 보류")
        if needs_ship_date(o):
            reasons.append("출고일 재확인")
        if o["status"] == "취소요청":
            reasons.append("취소 요청")
        if reasons:
            held.append(
                dict(
                    id=o["id"], cutoff=o["cutoffAt"], brand=o["brand"], reasons=reasons
                )
            )
    return sorted(held, key=lambda r: (r["cutoff"], r["id"]))


def order_ready(o):
    return (
        o["status"] == "결제완료"
        and not o.get("farmPo")
        and not o.get("hold")
        and not needs_ship_date(o)
        and not pending(o)
    )


def choose_line(store, c, o, source, target, qty):
    cfg = store.cfg(c)
    cfg["week"] = o["week"]
    item = store.get(c, "sku", target)
    require(
        item and not item.get("archived") and target != source["id"],
        "현재 구성과 다른 상품을 선택해 주세요.",
    )
    other = next((p for p in o["lines"] if p["id"] == target), None)
    integer(qty, 1, item["limit"])
    require(
        not other or qty + other["qty"] <= item["limit"],
        "다른 주문행을 합친 수량이 구매 한도를 넘습니다.",
    )
    line = {**store.describe(c, cfg, item), "qty": qty, "week": o["week"]}
    if other:
        require(
            matches_offer(line, brief(dict(other, qty=qty)))
            and other["parts"] == line["parts"],
            "기존 주문행과 배치 또는 단가가 다릅니다. 다른 후보를 선택하세요.",
        )
    diff = source["price"] * source["qty"] - line["price"] * qty
    require(
        0
        <= diff
        <= min(cfg["refundLimit"], o["total"] - sum(r["amount"] for r in o["refunds"])),
        "기존 구성 금액과 환불 승인 한도 안에서 제안해 주세요.",
    )
    # Credit this line's existing reservation before checking the alternative.
    caps = cfg["weeks"][o["week"]]
    used = "used" + o["channel"].title()
    for k, n in source["parts"].items():
        caps[k][used] -= n * source["qty"]
        require(caps[k][used] >= 0, "기존 배정 수량을 확인해 주세요.")
    require(
        store.sale_stock(c, cfg, item, o["channel"], o["brand"]) >= qty,
        "해당 배치의 대체 가능 수량이 부족하거나 판매가 중단됐습니다.",
    )
    for k, n in item["parts"].items():
        caps[k][used] += n * qty
    return line, diff, caps


def propose(store, c, d):
    o = store.get(c, "order", field(d, "id"))
    require(
        o
        and o["channel"] == "brand"
        and o["status"] == "결제완료"
        and not o.get("hold")
        and not o.get("farmPo"),
        "브랜드몰 발주 전 주문만 대체 제안을 작성할 수 있습니다.",
    )
    require(
        not any(r.get("kind") != "대체 차액" for r in o["refunds"]),
        "보상이 진행된 주문은 취소·환불 창구에서 처리해 주세요.",
    )
    old = o.get("proposal")
    require(
        d.get("revision", "") == (old["id"] + "." + old["state"] if old else ""),
        "제안 상태가 바뀌었습니다. 주문을 다시 확인해 주세요.",
    )
    source = next((p for p in o["lines"] if p["id"] == field(d, "source")), None)
    choices = d.get("options")
    reason = field(d, "reason", 350)
    require(
        source and reason and isinstance(choices, list) and 1 <= len(choices) <= 3,
        "바꿀 주문행, 사유와 대체 후보를 한 가지 이상 선택하세요.",
    )
    options = []
    for spec in choices:
        require(isinstance(spec, dict), "대체 구성을 확인해 주세요.")
        line, diff, _ = choose_line(
            store, c, o, source, field(spec, "id"), spec.get("qty")
        )
        require(
            not any(x["id"] == line["id"] and x["qty"] == line["qty"] for x in options),
            "중복된 후보입니다.",
        )
        options.append(
            {**brief(line), "refund": diff, "fingerprint": signature(line["parts"])}
        )
    if old:
        if old["state"] == "pending":
            old.update(state="replaced", decided=now())
        o.setdefault("proposalHistory", []).append(old)
    proposal = dict(
        id=secrets.token_hex(8),
        source=brief(source),
        options=options,
        reason=reason,
        state="pending",
        created=now(),
    )
    o["proposal"] = proposal
    o["history"].append(["대체 구성 선택 요청", now(), "운영자"])
    store.put(c, "order", o["id"], o)
    return {"proposal": proposal["id"]}


class ProposalChanged(ValueError):
    """The buyer needs to see the current proposal or the recorded decision."""


def decide(store, c, o, d):
    p = o.get("proposal")
    if not p or field(d, "proposal") != p["id"]:
        raise ProposalChanged("대체 제안이 갱신됐어요. 최신 주문 내용을 확인해 주세요.")
    decision = field(d, "decision")
    require(decision in ("accept", "decline"), "승인 또는 취소 요청을 선택해 주세요.")
    selection = d.get("selection")
    if p["state"] != "pending":
        same = (
            decision == "accept"
            and p["state"] == "accepted"
            and p["selection"] == selection
        ) or (decision == "decline" and p["state"] == "declined")
        if not same:
            raise ProposalChanged("이미 처리된 제안이에요. 주문에 반영된 결과를 확인해 주세요.")
        return {"duplicate": True}
    require(
        o["status"] == "결제완료" and not o.get("farmPo"), "주문 상태가 바뀌었습니다."
    )
    if decision == "decline":
        p.update(state="declined", decided=now())
        store.change(
            c,
            o,
            "claim",
            {"reason": "구성 변경 거절", "detail": "대체 구성 거절 및 잔액 환불 요청"},
            "고객",
        )
        return {"ok": True}
    if o.get("hold"):
        raise ProposalChanged("회수 대상 주문입니다. 취소·환불을 요청해 주세요.")
    chosen = p["options"][integer(selection, 0, len(p["options"]) - 1)]
    source = next(l for l in o["lines"] if l["id"] == p["source"]["id"])
    line, diff, caps = choose_line(store, c, o, source, chosen["id"], chosen["qty"])
    require(
        matches_offer(line, chosen)
        and diff == chosen["refund"]
        and signature(line["parts"]) == chosen["fingerprint"],
        "상품의 가격·구성 또는 배치가 바뀌었습니다. 운영자에게 새 제안을 요청해 주세요.",
    )
    cfg = store.cfg(c)
    cfg["weeks"][o["week"]] = caps
    store.put(c, "cfg", "store", cfg)
    o["costs"]["raw"] += line["cost"] * line["qty"] - source["cost"] * source["qty"]
    other = next((l for l in o["lines"] if l["id"] == line["id"]), None)
    if other:
        other["qty"] += line["qty"]
        o["lines"].remove(source)
    else:
        o["lines"][o["lines"].index(source)] = line
    need = defaultdict(int)
    for l in o["lines"]:
        for k, n in l["parts"].items():
            need[k] += l["qty"] * n
    o["need"] = dict(need)
    if diff:
        virtual_pg.refund(store, c, o,
            dict(
                kind="대체 차액", amount=diff, time=now(), proposal=p["id"], restored={}
            )
        )
        store.log(c, "refund", o["sid"], order=o["id"])
    p.update(state="accepted", decided=now(), selection=selection)
    o["history"].append(
        ["대체 승인 · " + line["name"] + " × " + str(line["qty"]), now(), "고객"]
    )
    store.put(c, "order", o["id"], o)
    return {"ok": True}


def signature(value):
    return hashlib.sha256(
        json.dumps(value, sort_keys=True, ensure_ascii=False).encode()
    ).hexdigest()


def note_lines(o):
    """Packing-note fields from the approved order, including only units being sent."""
    keys = (
        "id",
        "name",
        "batch",
        "weight",
        "contents",
        "photo",
        "criterion",
        "serve",
        "note",
        "storage",
        "harvestDate",
        "packDate",
        "composition",
        "tolerance",
    )
    return [
        {key: p.get(key) for key in keys}
        | {"qty": p["qty"] - o["returned"].get(p["id"], 0)}
        for p in o["lines"]
        if p["qty"] > o["returned"].get(p["id"], 0)
    ]


def packing(o):
    return [
        {
            "sku": p["id"],
            "contents": p.get("contents", []),
            "photo": p.get("photo"),
            "name": p["name"],
            "batch": p["batch"],
            "qty": p["qty"] - o["returned"].get(p["id"], 0),
            "weight": p["weight"],
            "componentBatches": p.get("componentBatches", []),
            "composition": p.get("composition", ""),
        }
        for p in o["lines"]
        if p["qty"] > o["returned"].get(p["id"], 0)
    ]


def totals(rows):
    counts = {}
    for row in rows:
        for line in row["lines"]:
            key = (
                line["sku"],
                line["batch"],
                line["weight"],
                tuple(line.get("componentBatches", [])),
                line.get("composition", ""),
            )
            if key not in counts:
                counts[key] = {**line, "qty": 0, "byBrand": {}}
            if not counts[key].get("contents") and line.get("contents"):
                counts[key]["contents"] = line["contents"]
            counts[key]["qty"] += line["qty"]
            split = counts[key]["byBrand"]
            split[row["brand"]] = split.get(row["brand"], 0) + line["qty"]
    return list(counts.values())


def original_totals(doc):
    if any("byBrand" not in p for p in doc["lines"]):
        return totals(doc["rows"])
    return doc["lines"]


def cutoff_groups(orders):
    groups = defaultdict(list)
    for o in orders:
        if order_ready(o) and packing(o):
            groups[o["cutoffAt"]].append(
                dict(
                    id=o["id"],
                    brand=o["brand"],
                    ship=o["ship"],
                    lines=packing(o),
                    substituted=o.get("proposal", {}).get("state") == "accepted",
                )
            )
    result = []
    for cutoff, rows in sorted(groups.items()):
        rows.sort(key=lambda x: x["id"])
        result.append(
            dict(
                cutoff=cutoff,
                rows=rows,
                lines=totals(rows),
                version=signature(rows),
                closed=cutoff <= now(),
            )
        )
    return result


def issue(store, c, d):
    cutoff = field(d, "cutoff")
    version = field(d, "version")
    key = signature([cutoff, version])
    existing = store.get(c, "po-attempt", key)
    if existing:
        return {"po": existing, "duplicate": True}
    group = next(
        (g for g in cutoff_groups(store.all(c, "order")) if g["cutoff"] == cutoff), None
    )
    require(
        group and version == group["version"],
        "주문 목록이 바뀌었습니다. 최신 집계로 다시 확인하세요.",
    )
    require(group["closed"], "마감 전입니다. 마감 시각 이후 전달할 수 있습니다.")
    po = "PO-" + secrets.token_hex(5).upper()
    for row in group["rows"]:
        o = store.get(c, "order", row["id"])
        o["farmPo"] = po
        store.change(c, o, "advance", {}, "운영자")
    record = dict(
        id=po,
        cutoff=cutoff,
        created=now(),
        rows=group["rows"],
        lines=group["lines"],
        acknowledgments=[],
    )
    store.put(c, "farm-po", po, record)
    store.put(c, "po-attempt", key, po)
    return {"po": po}


def batch_receipts(store, c):
    orders = {o["id"]: o for o in store.all(c, "order")}
    result = []
    for doc in reversed(store.all(c, "farm-po")):
        rows = []
        for row in doc["rows"]:
            o = orders[row["id"]]
            visible = o["status"] in ("발주전달", "농가수신", "포장") and not o.get(
                "hold"
            )
            packable = packing(o) if visible else []
            rows.append(
                {
                    **row,
                    "status": o["status"],
                    "shipped": o["shipped"],
                    "delivered": o["delivered"],
                    "substituted": o.get("proposal", {}).get("state") == "accepted",
                    "hold": o.get("hold", False),
                    "packingHold": o.get("packingHold"),
                    "carrier": o.get("carrier"),
                    "handoff": o.get("handoff"),
                    "approvedLines": row["lines"],
                    "lines": packable,
                    "tracking": o.get("tracking", ""),
                    "shippedLines": packing(o) if o.get("shipped") else [],
                    "recipient": (
                        {k: o[k] for k in ("name", "phone", "zip", "address", "memo")}
                        if packable
                        else None
                    ),
                }
            )
        waiting = [r["id"] for r in rows if r["status"] == "발주전달" and r["lines"]]
        result.append(
            {
                **doc,
                "lines": original_totals(doc),
                "rows": [dict(r, historyLength=len(orders[r["id"]]["history"])) for r in rows],
                "waiting": waiting,
                "currentLines": totals(rows),
                "version": signature(rows),
            }
        )
    return result


def acknowledge(store, c, d):
    po = field(d, "po")
    receipt = next((doc for doc in batch_receipts(store, c) if doc["id"] == po), None)
    require(receipt, "발주서를 확인해 주세요.")
    record = store.get(c, "farm-po", po)
    if any(a["version"] == d.get("version") for a in record["acknowledgments"]):
        return {"duplicate": True}
    if receipt["version"] != d.get("version") or not receipt["waiting"]:
        raise DispatchChanged("주문 상태가 바뀌었습니다. 최신 발주서를 확인해 주세요.")
    for oid in receipt["waiting"]:
        store.change(c, store.get(c, "order", oid), "advance", {}, "농가 일괄수신")
    record["acknowledgments"].append(
        dict(
            time=now(),
            actor="농가",
            orders=receipt["waiting"],
            version=receipt["version"],
        )
    )
    store.put(c, "farm-po", po, record)
    return {"ok": True}
