"""In-process virtual card provider. Its ledger and the merchant receipt commit atomically."""

from secrets import token_hex

import pg_notifications
import pg_payouts


def approve(store, c, order, fee_bps):
    oid, amount = order["id"], order["total"]
    if type(amount) is not int or amount <= 0 or store.get(c, "virtual-pg", oid):
        raise ValueError("가상 PG 승인 요청을 확인해 주세요.")
    payment = "VP-" + token_hex(10).upper()
    approval = "VT-" + token_hex(10).upper()
    ledger = dict(feeBps=fee_bps,
        order=oid, brand=order["brand"], currency="KRW", paymentKey=payment,
        paid=amount, refunded=0, balance=amount, status="DONE",
        transactions=[dict(key=approval, kind="승인", amount=amount, time=order["created"])],
    )
    store.put(c, "virtual-pg", oid, ledger)
    pg_notifications.issue(c, ledger, amount)
    pg_payouts.merchant_change(c, order, approval, 0, amount)
    return dict(paymentKey=payment, approvalKey=approval, transactionKey=approval)


def refund(store, c, order, entry):
    receipt = order.get("virtualPayment")
    ledger = store.get(c, "virtual-pg", order["id"])
    if ledger and not receipt:
        raise ValueError("주문의 가상 PG 승인 기록을 확인해 주세요.")
    if receipt:
        transactions = ledger.get("transactions", []) if ledger else []
        expected = [(r.get("transactionKey"), r["amount"]) for r in order["refunds"]]
        if (
            not transactions
            or ledger["order"] != order["id"]
            or ledger["currency"] != "KRW"
            or ledger["brand"] != order["brand"]
            or ledger["paymentKey"] != receipt["paymentKey"]
            or ledger["paid"] != order["total"]
            or transactions[0]["amount"] != order["total"]
            or transactions[0]["key"] != receipt["approvalKey"]
            or transactions[-1]["key"] != receipt["transactionKey"]
            or [(r["key"], r["amount"]) for r in transactions[1:]] != expected
            or ledger["refunded"] != sum(amount for _, amount in expected)
        ):
            raise ValueError("가상 PG의 거래번호와 이전 환불 내역을 다시 확인해 주세요.")
        amount = entry["amount"]
        if type(amount) is not int or not 0 < amount <= ledger["balance"] or ledger["balance"] != ledger["paid"] - ledger["refunded"]:
            raise ValueError("가상 PG의 환불 가능 잔액을 확인해 주세요.")
        tx = "VT-" + token_hex(10).upper()
        ledger["refunded"] += amount
        ledger["balance"] -= amount
        ledger["status"] = "PARTIAL_CANCELED" if ledger["balance"] else "CANCELED"
        ledger["transactions"].append(dict(key=tx, kind="환불", amount=amount, time=entry["time"]))
        store.put(c, "virtual-pg", order["id"], ledger)
        pg_notifications.issue(c, ledger, -amount)
        if "paymentFeeBps" in order:
            remaining = order["total"] - sum(r["amount"] for r in order["refunds"]) - amount
            pg_payouts.merchant_change(c, order, tx, remaining + amount, remaining)
            order["costs"]["fee"] = (remaining * order["paymentFeeBps"] + 5000) // 10000
        receipt["transactionKey"] = tx
        entry["transactionKey"] = tx
    order["refunds"].append(entry)
