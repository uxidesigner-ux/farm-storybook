"""Operational evidence alongside the order and its immutable transaction history."""

from commerce import field, integer, now, require, token


def record_events(store, c, order, previous):
    if order.get("channel") != "brand":
        return
    campaign = order["id"] + "-rebuy"
    if (
        order.get("marketing")
        and order.get("offer")
        and not (previous or {}).get("offer")
    ):
        store.put(
            c,
            "notice",
            campaign,
            dict(
                id=campaign,
                order=order["id"],
                brand=order["brand"],
                event="재구매 안내",
                time=now(),
                state="전달 대기",
                log=[],
            ),
        )
    if order.get("optout") or not order.get("marketing"):
        row = store.get(c, "notice", campaign)
        if row and row["state"] in ("전달 대기", "전달 실패"):
            row["state"] = "수신 철회"
            store.put(c, "notice", campaign, row)
    start = len(previous.get("history", [])) if previous else 1
    for i, (event, created, _) in enumerate(order["history"][start:], start):
        key = order["id"] + "-" + str(i)
        store.put(
            c,
            "notice",
            key,
            dict(
                id=key,
                order=order["id"],
                brand=order["brand"],
                event=event,
                time=created,
                state="전달 대기",
                log=[],
            ),
        )


def notice_state(store, c, data, actor):
    row = store.get(c, "notice", field(data, "id"))
    state, reason = field(data, "state"), field(data, "detail", 400)
    require(
        row and state in ("전달 확인", "전달 실패", "전달 대기") and reason,
        "전달 결과와 확인 근거를 입력하세요.",
    )
    require(row["state"] != "수신 철회", "재구매 안내 수신을 철회한 주문입니다.")
    require(
        row["state"] == field(data, "previous"),
        "전달 상태가 바뀌었습니다. 새로 확인하세요.",
    )
    row.update(state=state, log=row["log"] + [[now(), actor, state, reason]])
    store.put(c, "notice", row["id"], row)


def hold(store, c, data, release, actor):
    o = store.get(c, "order", field(data, "id"))
    doc = store.get(c, "farm-po", field(data, "po"))
    require(
        o
        and doc
        and doc["id"] == o.get("farmPo")
        and any(r["id"] == o["id"] for r in doc["rows"]),
        "발주서의 주문을 확인하세요.",
    )
    require(
        o["status"] in ("농가수신", "포장")
        and bool(o.get("packingHold")) == release
        and str(len(o["history"])) == str(data.get("expectedHistory")),
        "현재 포장 상태를 새로 확인하세요.",
    )
    reason = field(data, "detail", 400)
    require(reason, "사유를 입력하세요.")
    o["packingHold"] = "" if release else reason
    o["history"].append(
        [("포장 보류 해제 · " if release else "포장 보류 · ") + reason, now(), actor]
    )
    store.put(c, "order", o["id"], o)


def campaign_budget(orders):
    by_id = {o["id"]: o for o in orders}
    spent, reserved = 0, 0
    for o in orders:
        offer = o.get("offer")
        if not offer:
            continue
        redeemed = offer.get("redeemed")
        if redeemed:
            spent += by_id.get(redeemed, {}).get("benefit", offer["limit"])
        elif o.get("marketing") and not o.get("optout"):
            reserved += offer["limit"]
    return {"spent": spent, "reserved": reserved}


def ledger(store, c, data, actor):
    o = store.get(c, "order", field(data, "id"))
    reference = field(data, "reference", 200)
    require(o and reference, "주문과 명세서 근거를 입력하세요.")
    record = {
        k: integer(data.get(k))
        for k in ("deposit", "fee", "freight", "farmDue", "farmPaid")
    }
    old = store.get(c, "ledger", o["id"]) or {}
    require(
        old.get("revision", "") == field(data, "revision"),
        "이 명세서가 변경되었습니다. 다시 확인하세요.",
    )
    if record["deposit"] and o.get("paymentFeeBps") is not None:
        assigned = c.execute("SELECT 1 FROM payout_entry WHERE oid=? AND cycle IS NOT NULL LIMIT 1", (o["id"],)).fetchone()
        require(not assigned, "이미 가상 PG 회차에 마감한 주문입니다. 회차별 입금 명세에서 확인해 주세요.")
        c.execute("INSERT OR IGNORE INTO payout_prior VALUES(?,?)", (o["id"], o["brand"]))
    elif o.get("paymentFeeBps") is not None:
        c.execute("DELETE FROM payout_prior WHERE oid=?", (o["id"],))
    record["statementPayment"] = field(data, "statementPayment")
    record.update(
        id=o["id"],
        reference=reference,
        owner=actor,
        revision=token(),
        log=old.get("log", []) + [[now(), actor, reference]],
    )
    store.put(c, "ledger", o["id"], record)


def compare(order, row):
    paid = order["total"] - sum(r["amount"] for r in order["refunds"])
    return dict(
        row,
        net=paid,
        depositDiff=paid - row["fee"] - row["deposit"],
        feeDiff=order["costs"].get("fee", 0) - row["fee"],
        farmDiff=row["farmDue"] - row["farmPaid"],
        farmCostDiff=order["costs"].get("raw", 0) - row["farmDue"],
        freightDiff=order["costs"].get("freight", 0)
        + order["costs"].get("returnFreight", 0)
        - row["freight"],
    )


def collection(store, c, data, actor):
    o = store.get(c, "order", field(data, "id"))
    index = str(data.get("index", ""))
    require(index.isdigit() and len(index) < 6, "반품 건을 선택하세요.")
    idx = int(index)
    require(
        o and idx < len(o["claims"]) and o["claims"][idx].get("itemReturn"),
        "품목 반품 건을 선택하세요.",
    )
    claim = o["claims"][idx]
    state, detail = field(data, "state"), field(data, "detail", 400)
    require(
        state in ("회수 예정", "수거 완료", "회수 불필요", "폐기 확인") and detail,
        "처리 결과와 근거를 입력하세요.",
    )
    history = claim.setdefault("collection", [])
    require(
        str(len(history)) == str(data.get("revision")), "회수 기록이 변경되었습니다."
    )
    payer = data.get("payer", "판매자")
    require(payer in ("판매자", "고객 직접 지급"), "회수 비용 부담을 선택하세요.")
    history.append(
        dict(
            payer=payer,
            time=now(),
            state=state,
            detail=detail,
            cost=integer(data.get("cost")),
            owner=actor,
        )
    )
    last = [r["collection"][-1] for r in o["claims"] if r.get("collection")]
    o["costs"]["returnFreight"] = sum(
        r["cost"]
        for r in last
        if r.get("payer") == "판매자" and r["state"] == "수거 완료"
    )
    store.put(c, "order", o["id"], o)
