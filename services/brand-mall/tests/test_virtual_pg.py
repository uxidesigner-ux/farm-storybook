"""The virtual provider keeps its own balance and references within the checkout transaction."""

import unittest
from unittest.mock import patch

import test_commerce as base


class VirtualPG(unittest.TestCase):
    setUp = base.Flow.setUp
    payload = base.Flow.payload
    buy = base.Flow.buy
    action = base.Flow.action
    claim = base.Flow.claim

    def ledger(self, oid):
        with self.s.store.tx() as c:
            return self.s.store.get(c, "virtual-pg", oid)

    def test_decline_retry_and_full_refund_reference(self):
        payload = self.payload()
        self.assertIn("failed", self.a.call("checkout", **dict(payload, method="fail")))
        with self.s.store.tx() as c:
            self.assertEqual(self.s.store.all(c, "virtual-pg"), [])
        oid = self.a.call("checkout", **payload)["id"]
        self.assertEqual(self.a.call("checkout", **payload)["id"], oid)
        ledger = self.ledger(oid)
        self.assertEqual(len(ledger["transactions"]), 1)
        self.claim(oid, "출고 전 취소")
        self.action(oid, "refund", amount=ledger["paid"])
        with self.assertRaises(ValueError):
            self.action(oid, "refund", amount=ledger["paid"])
        new = self.ledger(oid)
        order = self.a.call("order", id=oid)["order"]
        self.assertNotIn("virtualLedger", order)
        self.assertEqual(order["virtualPayment"]["approvalKey"], ledger["transactions"][0]["key"])
        self.assertEqual(order["refunds"][0]["transactionKey"], new["transactions"][1]["key"])
        self.assertEqual((len(new["transactions"]), new["balance"], new["status"]), (2, 0, "CANCELED"))

    def test_ledger_and_stock_rollback_on_storage_failure(self):
        oid = self.buy()["id"]
        self.claim(oid, "출고 전 취소")
        ledger = self.ledger(oid)
        stock = self.a.call("catalog")["items"][0]["stock"]
        put = self.s.store.put
        def fail_order(c, kind, key, value):
            if kind == "order" and value["refunds"]:
                raise ValueError("주문 저장 실패")
            return put(c, kind, key, value)
        with patch.object(self.s.store, "put", fail_order), self.assertRaisesRegex(ValueError, "주문 저장 실패"):
            self.action(oid, "refund", amount=ledger["paid"])
        self.assertEqual(self.ledger(oid), ledger)
        with self.s.store.tx() as c:
            txkeys = c.execute("SELECT event FROM pg_statement WHERE oid=?", (oid,)).fetchall()
            self.assertEqual(txkeys, [(ledger["transactions"][0]["key"],)])
            unknown = c.execute("SELECT event FROM pg_outbox EXCEPT SELECT event FROM pg_statement").fetchall()
            self.assertEqual(unknown, [])
        self.assertEqual(self.a.call("catalog")["items"][0]["stock"], stock)
        self.assertEqual(self.a.call("order", id=oid)["order"]["refunds"], [])

    def test_revised_attempt_cannot_approve_after_being_closed(self):
        payload = self.payload()
        result = self.a.call("checkout-outcome", attempt=payload["attempt"], replace=True)
        self.assertEqual(result, {})
        with self.assertRaisesRegex(ValueError, "다시 작성"):
            self.a.call("checkout", **payload)
        paid = self.payload()
        receipt = self.a.call("checkout", **paid)
        self.assertEqual(self.a.call("checkout-outcome", attempt=paid["attempt"]), receipt)
        self.assertEqual(self.a.call("checkout", **paid), receipt)

    def test_last_unit_keeps_shipping_refund_open(self):
        oid = self.buy()["id"]
        self.claim(oid, "출고 전 취소")
        total = self.ledger(oid)["paid"]
        self.action(oid, "refund", amount=12900, units={"tomato": 1})
        o = self.a.call("order", id=oid)["order"]
        self.assertEqual(o["status"], "취소요청")
        self.assertTrue(o["claims"][-1]["balanceOnly"])
        with self.assertRaisesRegex(ValueError, "남은 취소 금액"):
            self.action(oid, "close")
        self.action(oid, "refund", amount=total - 12900, claimId=o["claims"][-1]["id"])
        self.assertEqual(self.ledger(oid)["balance"], 0)
        self.assertEqual(self.a.call("order", id=oid)["order"]["status"], "환불완료")

    def test_missing_ledger_and_legacy_orders(self):
        oid = self.buy()["id"]
        self.claim(oid, "출고 전 취소")
        ledger = self.ledger(oid)
        with self.s.store.tx() as c:
            c.execute("DELETE FROM records WHERE kind='virtual-pg' AND key=?", (oid,))
        with self.assertRaisesRegex(ValueError, "가상 PG"):
            self.action(oid, "refund", amount=ledger["paid"])
        with self.s.store.tx() as c:
            old = self.s.store.get(c, "order", oid)
            old.pop("virtualPayment")
            self.s.store.put(c, "order", oid, old)
        self.action(oid, "refund", amount=ledger["paid"])
        self.assertIsNone(self.ledger(oid))
