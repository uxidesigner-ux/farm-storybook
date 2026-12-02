"""Customer and operator view of order quantities and mock refunds."""


def settlement(order):
    refunded = sum(r["amount"] for r in order["refunds"])
    balance = order["total"] - refunded
    returns = {}
    unknown = False
    for entry in order["refunds"]:
        if entry.get("kind") == "상품 반품":
            for sku, qty in entry["units"].items():
                returns[sku] = returns.get(sku, 0) + qty
        elif (
            not entry.get("kind")
            and order["shipped"]
            and entry["time"] >= order["shipped"]
            and not entry.get("restored")
        ):
            # Earlier versions stored only money for these refunds.
            unknown = True
    claim = next((c for c in reversed(order["claims"]) if not c["resolved"]), {})
    requested = claim.get("itemReturn", {})
    decline = order.get("proposal", {}).get("state") in ("declined", "cancelled")
    rows = []
    for p in order["lines"]:
        sku = p["id"]
        cancelled = order["returned"].get(sku, 0)
        returned = returns.get(sku, 0)
        kept = p["qty"] - cancelled - returned
        pending = (
            kept
            if decline and claim
            else requested.get("qty", 0) if requested.get("sku") == sku else 0
        )
        rows.append(
            dict(
                id=sku,
                name=p["name"],
                ordered=p["qty"],
                cancelled=cancelled,
                returned=returned,
                kept=kept,
                requested=pending,
            )
        )
    return dict(
        paid=order["total"],
        refunded=refunded,
        balance=balance,
        refundableGoods=max(
            0, balance - max(0, order["shipping"] - order.get("benefit", 0))
        ),
        lines=rows,
        unknown=unknown,
    )


def item_return(order, sku, qty):
    totals = settlement(order)
    if order["status"] != "배송완료" or totals["unknown"]:
        raise ValueError("주문 상태와 이전 환불 내역을 확인해 주세요.")
    line = next((row for row in totals["lines"] if row["id"] == sku), None)
    if not line or type(qty) is not int or not 1 <= qty <= line["kept"]:
        raise ValueError("이 주문에서 반품 가능한 품목과 수량을 선택해 주세요.")
    price = next(p["price"] for p in order["lines"] if p["id"] == sku)
    amount = min(price * qty, totals["refundableGoods"])
    if not amount:
        raise ValueError("환불할 상품 금액이 남아 있지 않습니다.")
    return dict(sku=sku, qty=qty, amount=amount)
