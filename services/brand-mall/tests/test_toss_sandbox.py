"""Provider contract fixtures, never counted as external payment evidence."""

import io
import json
import os
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import patch

import toss_sandbox as pg

OID = "GB-0000000001"


class SandboxContract(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.dir = Path(self.tmp.name).resolve()
        self.db = pg.CommerceAdapter(self.dir)
        stat = self.db.db.stat()
        (self.dir / "pg-audit").write_text(json.dumps(dict(folder=str(self.dir), dev=str(stat.st_dev), ino=str(stat.st_ino))))
        self.order = dict(id=OID, brand="onari", total=11500, paymentRef="LOCAL-" + OID, refunds=[])
        # Only the existing order fields used by the isolated reconciliation tool.
        self.put(self.order)
        self.payment = dict(mId="qa", currency="KRW", orderId=OID, totalAmount=11500, paymentKey="fixture-payment",
                            lastTransactionKey="fixture-approval", status="DONE", balanceAmount=11500, cancels=[])
        self.env = patch.dict(os.environ, {"TOSS_TEST_SECRET_KEY": "test_sk_fixture", "TOSS_TEST_MID": "qa"}, clear=True)
        self.env.start()
        self.addCleanup(self.env.stop)
        self.posts = []

    def put(self, order):
        with self.db.tx() as c:
            c.execute("INSERT OR REPLACE INTO records VALUES('order', ?, ?)", (OID, json.dumps(order)))

    def get(self):
        with self.db.tx() as c:
            return self.db.get(c, "order", OID)

    def request(self, _secret, path, payload=None, request_id=None):
        if payload is None:
            self.assertEqual(path, "orders/" + OID)
        else:
            self.posts.append((path, request_id))
            if path.endswith("/cancel"):
                self.assertEqual(payload["refundableAmount"], self.payment["balanceAmount"])
                self.payment["balanceAmount"] -= payload["cancelAmount"]
                self.payment["status"] = "PARTIAL_CANCELED" if self.payment["balanceAmount"] else "CANCELED"
                self.payment["lastTransactionKey"] = "cancel-" + request_id
                self.payment["cancels"].append(dict(transactionKey=self.payment["lastTransactionKey"],
                                                    cancelStatus="DONE", cancelAmount=payload["cancelAmount"], cancelReason=payload["cancelReason"]))
        return self.payment.copy()

    def exercise(self, action, **auth):
        payload = dict(orderId=OID, amount=11500, paymentKey="fixture-payment")
        with patch.object(pg, "toss", self.request), patch("sys.stdin", io.StringIO(json.dumps(dict(payload, **auth)))), redirect_stdout(io.StringIO()):
            pg.run(self.dir, OID, action)

    def test_replayed_approval_and_refunds_are_read_back(self):
        self.exercise("confirm")
        self.exercise("confirm")
        for amount in [4000, 7500]:
            order = self.get()
            order["refunds"].append({"amount": amount})
            self.put(order)
            self.exercise("refund")
            self.exercise("refund")
            self.exercise("read")
        record = self.get()["pgSandbox"]
        self.assertEqual((record["approvalKey"], record["amounts"], record["balance"]), ("fixture-approval", [4000, 7500], 0))
        self.assertEqual(len(self.posts), 3)
        self.assertEqual(len(set(k for _, k in self.posts)), 3)

    def test_lost_cancel_response_recovers_from_provider_record(self):
        self.exercise("confirm")
        order = self.get()
        order["refunds"].append({"amount": 1250})
        self.put(order)
        self.request(None, "fixture-payment/cancel", {"cancelAmount": 1250, "refundableAmount": 11500, "cancelReason": pg.refund_reason(OID, 1)}, "qa-cancel-" + OID + "-1")
        self.exercise("refund")
        self.assertEqual(len(self.posts), 2)
        self.assertEqual(self.get()["pgSandbox"]["balance"], 10250)

    def test_reject_redirect_amount_and_wrong_merchant_currency_or_reference(self):
        with self.assertRaises(ValueError):
            self.exercise("confirm", amount=9000)
        self.assertEqual(self.posts, [])
        self.exercise("confirm")
        for key, value in [("orderId", "other"), ("mId", "other"), ("currency", "USD"), ("totalAmount", 11501),
                           ("balanceAmount", 0), ("paymentKey", "other"), ("lastTransactionKey", "other"), ("status", "READY")]:
            with self.subTest(key=key), patch.dict(self.payment, {key:value}), self.assertRaises(ValueError):
                self.exercise("read")

    def test_two_unsubmitted_refunds_and_altered_approval_proof(self):
        self.exercise("confirm")
        order = self.get()
        order["refunds"] = [{"amount": 1000}, {"amount": 2000}]
        self.put(order)
        self.exercise("refund")
        order = self.get()
        self.assertEqual(order["pgSandbox"]["balance"], 8500)
        order["pgSandbox"]["approvalKey"] = "unrelated"
        self.put(order)
        with self.assertRaisesRegex(ValueError, "최초 PG 승인"):
            self.exercise("read")

    def test_foreign_refund_of_same_amount_rejected(self):
        self.exercise("confirm")
        order = self.get()
        order["refunds"] = [{"amount": 1250}]
        self.put(order)
        self.request(None, "fixture-payment/cancel", {"cancelAmount": 1250, "refundableAmount": 11500,
                                                      "cancelReason": "unrelated-refund"}, "other")
        with self.assertRaisesRegex(ValueError, "다른 환불"):
            self.exercise("refund")
        self.assertEqual(self.get()["pgSandbox"]["amounts"], [])

    def test_linked_store_rejected(self):
        self.db.db.rename(self.dir / "other.sqlite")
        self.db.db.symlink_to(self.dir / "other.sqlite")
        with self.assertRaises(ValueError):
            self.exercise("confirm")
        self.assertEqual(self.posts, [])

    def test_refuses_non_test_key_and_ordinary_store(self):
        with patch.dict(os.environ, {"TOSS_TEST_SECRET_KEY": "live_sk_example"}), self.assertRaises(ValueError):
            self.exercise("confirm")
        (self.dir / "pg-audit").unlink()
        with self.assertRaises(ValueError):
            self.exercise("confirm")
        self.assertEqual(self.posts, [])
