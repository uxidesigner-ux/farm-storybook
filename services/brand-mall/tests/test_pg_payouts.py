"""Virtual cash postings, cycle boundaries, cutover and replay protection."""
import unittest
from concurrent.futures import ThreadPoolExecutor

import test_commerce as base
import pg_payouts as pay

DUE = "2100-01-02T12:00:00+09:00"
LATE = "2100-01-03T12:01:00+09:00"


class Payouts(unittest.TestCase):
    setUp = base.Flow.setUp
    payload = base.Flow.payload
    buy = base.Flow.buy
    claim = base.Flow.claim
    action = base.Flow.action

    def account(self):
        return self.admin.call("admin/data")["payouts"]["gounbat"]

    def close(self):
        view = self.account()["next"]
        self.admin.call("admin/payout-close", brand="gounbat", revision=view["token"])
        return self.account()["cycles"][0]["id"]

    def test_close_retry_stale_or_changed_source(self):
        oid = self.buy()["id"]
        initial = self.account()["next"]
        with self.s.store.tx() as c:
            c.execute("UPDATE pg_statement SET deposit=deposit+1 WHERE oid=?", (oid,))
        self.assertFalse(self.account()["next"]["matched"])
        with self.assertRaisesRegex(ValueError, "마감"):
            self.admin.call("admin/payout-close", brand="gounbat", revision=initial["token"])
        with self.s.store.tx() as c:
            c.execute("UPDATE pg_statement SET deposit=deposit-1 WHERE oid=?", (oid,))
        def submit(_):
            return self.admin.call("admin/payout-close", brand="gounbat", revision=initial["token"])
        with ThreadPoolExecutor(2) as pool:
            results = list(pool.map(submit, range(2)))
        self.assertEqual(results[0], results[1])
        self.assertEqual(len(self.account()["cycles"]), 1)
        self.assertEqual(self.account()["next"]["count"], 0)
        with self.assertRaisesRegex(ValueError, "403"):
            self.a.call("admin/payout-sync")

    def test_negative_carry_persists_until_next_sales(self):
        oid = self.buy()["id"]
        one = self.close()
        self.claim(oid, "출고 전 취소")
        self.action(oid, "refund", amount=12900, units={"tomato": 1})
        view = self.account()["next"]
        self.assertEqual((view["shop"], view["pg"], view["carryOut"]), (0, 0, -12526))
        two = self.close()
        self.assertNotEqual(one, two)
        self.buy()
        view = self.account()["next"]
        self.assertEqual((view["carryIn"], view["shop"], view["pg"]), (-12526, 3398, 3398))
        self.close()
        with self.s.store.tx() as c:
            pay.process_due(c, DUE)
            pay.process_due(c, LATE)
        result = self.account()
        self.assertEqual(result["outstanding"], 0)
        self.assertEqual([r["cash"] for r in result["cycles"]], [3398, 0, 15924])
        self.assertEqual([len(r["transfers"]) for r in result["cycles"]], [1, 0, 1])

    def test_receipt_conflict_and_stale_correction_reversal(self):
        self.buy()
        cid = self.close()
        with self.s.store.tx() as c:
            pay.transfer(c, cid, 15000, DUE, "정기 입금", "one")
            pay.transfer(c, cid, 900, DUE, "추가 입금", "two")
            pay.import_receipts(c)
            c.execute("UPDATE payout_receipt SET amount=amount+CASE ref WHEN 'one' THEN 10 ELSE -10 END")
        state = self.account()["cycles"][0]
        self.assertEqual((state["cash"], state["pgCash"], state["status"]), (15900, 15900, "입금 거래 불일치"))
        with self.s.store.tx() as c:
            with self.assertRaises(ValueError):
                pay.rectify(c, "gounbat", cid, 24, state["revision"], LATE)
            c.execute("DELETE FROM payout_receipt")
            pay.import_receipts(c)
            pay.rectify(c, "gounbat", cid, 24, state["revision"], LATE)
            pay.transfer(c, cid, -24, LATE, "입금 취소", "three")
            pay.import_receipts(c)
            pay.rectify(c, "gounbat", cid, 24, state["revision"], LATE)
        new = self.account()["cycles"][0]
        self.assertEqual((len(new["transfers"]), new["outstanding"]), (4, 24))
        with self.s.store.tx() as c:
            pay.rectify(c, "gounbat", cid, 24, new["revision"], LATE)
        self.assertEqual(self.account()["outstanding"], 0)

    def test_manual_partial_cash_remains_visible_separately(self):
        oid = self.buy()["id"]
        fields = dict(id=oid, reference="입금 명세", deposit=1000, fee=476, freight=0, farmDue=0, farmPaid=0)
        self.admin.call("admin/ledger", **fields)
        acct = self.account()
        self.assertEqual(acct["prior"], [dict(order=oid, deposited=1000, outstanding=14924)])
        self.assertEqual(acct["next"]["count"], 0)
        with self.s.store.tx() as c:
            rev = self.s.store.get(c, "ledger", oid)["revision"]
        self.admin.call("admin/ledger", **dict(fields, deposit=0, revision=rev))
        self.assertEqual(self.account()["next"]["shop"], 15924)
        self.close()
        with self.s.store.tx() as c:
            rev = self.s.store.get(c, "ledger", oid)["revision"]
        with self.assertRaisesRegex(ValueError, "이미 가상 PG"):
            self.admin.call("admin/ledger", **dict(fields, revision=rev))

    def test_cutover_imports_existing_pg_and_itemizes_manual_and_unknown_orders(self):
        paid, manual, unknown = [self.buy()["id"] for _ in range(3)]
        self.admin.call("admin/ledger", id=manual, reference="이전 회차 입금", deposit=40, fee=476,
                        freight=0, farmDue=0, farmPaid=0)
        with self.s.store.tx() as c:
            for table in ("payout_entry", "payout_cycle", "payout_prior", "payout_receipt", "payout_transfer"):
                c.execute("DROP TABLE " + table)
            old = self.s.store.get(c, "order", unknown)
            del old["paymentFeeBps"]
            self.s.store.put(c, "order", unknown, old)
            pay.install(self.s.store, c)
            pay.install(self.s.store, c)
        view = self.account()
        balances = {p["order"]: p["outstanding"] for p in view["prior"]}
        self.assertEqual(balances, {manual: 15884, unknown: None})
        self.assertEqual((view["next"]["shop"], view["next"]["pg"], view["next"]["count"]), (15924,15924,1))
        self.assertNotIn(paid, balances)

    def test_wrong_reference_blocks_close_and_wrong_cycle_blocks_cash_import(self):
        oid = self.buy()["id"]
        rev = self.account()["next"]["token"]
        with self.s.store.tx() as c:
            c.execute("UPDATE pg_statement SET payment='other' WHERE oid=?", (oid,))
        with self.assertRaisesRegex(ValueError, "마감"):
            self.admin.call("admin/payout-close", brand="gounbat", revision=rev)
        with self.s.store.tx() as c:
            order = self.s.store.get(c, "order", oid)
            receipt = order["virtualPayment"]
            c.execute("UPDATE pg_statement SET payment=? WHERE oid=?", (receipt["paymentKey"], oid))
            original = receipt["approvalKey"]
            receipt["approvalKey"] = "other"
            self.s.store.put(c, "order", oid, order)
        self.assertFalse(self.account()["next"]["matched"])
        with self.s.store.tx() as c:
            receipt["approvalKey"] = original
            self.s.store.put(c, "order", oid, order)
        first = self.close()
        self.buy()
        second = self.close()
        with self.s.store.tx() as c:
            pay.transfer(c, first, 15924, DUE, "정기 입금", "posted")
            pay.import_receipts(c)
            c.execute("UPDATE payout_receipt SET ref='wrong'")
            pay.import_receipts(c)
            self.assertEqual(c.execute("SELECT sum(amount) FROM payout_receipt").fetchone()[0], 15924)
            c.execute("UPDATE payout_receipt SET ref='posted',cycle=?", (second,))
            pay.process_due(c, LATE)
        states = self.account()["cycles"]
        self.assertEqual([r["status"] for r in states], ["입금 거래 불일치"] * 2)
        self.assertEqual([r["pgCash"] for r in states], [0,15924])
