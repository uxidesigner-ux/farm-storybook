"""Exercise virtual PG delivery through the HTTP receiver and durable store."""
import json
import tempfile
import threading
import time
import unittest
from unittest.mock import patch
from concurrent.futures import ThreadPoolExecutor
from urllib import request, error

import test_commerce as base
import pg_notifications as pg
from server import serve


class Notifications(unittest.TestCase):
    payload = base.Flow.payload
    buy = base.Flow.buy
    action = base.Flow.action
    claim = base.Flow.claim

    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        self.start(False)
        self.addCleanup(self.stop)
        self.a = base.Browser(self.s)
        self.admin = base.Browser(self.s)
        self.admin.call("auth", mode="operator", password=self.s.store.adminpass)

    def start(self, delivery):
        self.s = serve(0, self.folder.name, deliver_pg=delivery)
        self.thread = threading.Thread(target=self.s.serve_forever)
        self.thread.start()

    def stop(self):
        self.s.shutdown()
        self.thread.join()
        self.s.server_close()

    def details(self, oid):
        with self.s.store.tx() as c:
            return pg.notifications(c)[oid]

    def send(self, oid, secret=None, **overrides):
        with self.s.store.tx() as c:
            receipt = self.s.store.get(c, "order", oid)["virtualPayment"]
            secret = secret or self.s.store.get(c, "secret", "pg-webhook")
        data = dict(orderId=oid, paymentKey=receipt["paymentKey"], transactionKey=receipt["approvalKey"])
        body = json.dumps(dict(data, **overrides)).encode()
        url = "http://127.0.0.1:" + str(self.s.server_port) + pg.PATH
        req = request.Request(url, body, {"Content-Type": "application/json",
                                          "X-Virtual-PG-Signature": pg.signature(secret, body)})
        with request.urlopen(req) as res:
            return json.load(res)

    def test_parallel_duplicates_and_invalid_notifications(self):
        oid = self.buy()["id"]
        order = self.a.call("order", id=oid)["order"]
        for change, code in [({"secret": "incorrect"}, 403), ({"paymentKey": "other"}, 400),
                             ({"transactionKey": {}}, 400), ({"orderId": "other"}, 400)]:
            with self.subTest(change=change), self.assertRaises(error.HTTPError) as failure:
                self.send(oid, **change)
            self.assertEqual(failure.exception.code, code)
        self.assertFalse(self.details(oid)[0]["source"])
        with self.assertRaisesRegex(ValueError, "403"):
            self.a.call("admin/pg-reconcile", id=oid)
        with ThreadPoolExecutor(max_workers=4) as pool:
            duplicates = list(pool.map(lambda _: self.send(oid)["duplicate"], range(8)))
        self.assertEqual(duplicates.count(False), 1)
        self.assertEqual(self.details(oid)[0]["duplicates"], 7)
        self.assertEqual(self.a.call("order", id=oid)["order"], order)

    def test_normal_dispatch_and_recovery_after_restart_for_all_brands(self):
        orders = []
        for brand in ("gounbat", "onari", "hecale", "ersa"):
            oid = self.a.call("checkout", **self.payload(storefront=brand))["id"]
            orders.append(oid)
        with self.s.store.tx() as c:
            c.execute("DELETE FROM pg_outbox")
            c.execute("UPDATE pg_statement SET created=?", (time.time() - pg.RECOVERY_DELAY - 1,))
        normal = self.buy()["id"]
        self.stop()
        self.start(True)
        deadline = time.monotonic() + 8
        while time.monotonic() < deadline:
            if self.details(normal)[0]["source"] and all(self.details(oid)[0]["source"] for oid in orders):
                break
            time.sleep(.1)
        self.assertEqual(self.details(normal)[0]["source"], "webhook")
        for oid in orders:
            self.assertEqual(self.details(oid)[0]["source"], "statement")
            self.assertTrue(self.send(oid)["duplicate"])
            self.assertEqual(len(self.details(oid)), 1)
        with self.s.store.tx() as c:
            self.assertEqual(c.execute("SELECT COUNT(*) FROM pg_outbox").fetchone()[0], 0)

    def test_retry_when_receiver_commits_but_sender_loses_response(self):
        oid = self.buy()["id"]
        original = pg.send
        def lose_reply(*args):
            self.assertTrue(original(*args))
            return False
        stop = threading.Event()
        with patch.object(pg, "send", side_effect=lose_reply):
            pg.dispatch_due(self.s.store, self.s.server_port, stop)
        self.assertEqual(self.details(oid)[0]["duplicates"], 0)
        with self.s.store.tx() as c:
            self.assertGreater(c.execute("SELECT due FROM pg_outbox").fetchone()[0], time.time())
            c.execute("UPDATE pg_outbox SET due=0")
        pg.dispatch_due(self.s.store, self.s.server_port, stop)
        self.assertEqual(self.details(oid)[0]["duplicates"], 1)
        with self.s.store.tx() as c:
            self.assertEqual(c.execute("SELECT count(*) FROM pg_outbox").fetchone()[0], 0)
            self.assertEqual(len(self.s.store.get(c, "virtual-pg", oid)["transactions"]), 1)

    def test_recovered_outage_stops_retries_and_preserves_other_orders(self):
        first, second = self.buy()["id"], self.buy()["id"]
        self.admin.call("admin/pg-reconcile", id=first)
        with self.s.store.tx() as c:
            remaining = c.execute("SELECT s.oid FROM pg_outbox q JOIN pg_statement s ON s.event=q.event").fetchall()
            self.assertEqual(remaining, [(second,)])
        self.assertEqual(self.details(first)[0]["source"], "statement")
        self.assertIsNone(self.details(second)[0]["source"])

    def test_fee_snapshot_rounding_and_manual_cost_edit(self):
        oid = self.buy()["id"]
        with self.s.store.tx() as c:
            cfg = self.s.store.get(c, "cfg", "store")
            cfg["feeBps"] = 999
            self.s.store.put(c, "cfg", "store", cfg)
        self.claim(oid, "출고 전 취소")
        self.action(oid, "refund", amount=12900, units={"tomato": 1})
        order = self.a.call("order", id=oid)["order"]
        self.assertNotIn("paymentFeeBps", order)
        lines = self.details(oid)
        # 16,400 -> 3,500 KRW: 475.6 -> 476, 101.5 -> 102.
        self.assertEqual([(r["gross"], r["fee"], r["deposit"]) for r in lines],
                         [(16400, 476, 15924), (-12900, -374, -12526)])
        with self.assertRaisesRegex(ValueError, "수수료"):
            self.admin.call("admin/costs", id=oid, fee=476)
        merchant = next(o for o in self.admin.call("admin/data")["orders"] if o["id"] == oid)
        self.assertEqual((merchant["paymentFeeBps"], merchant["costs"]["fee"]), (290, 102))
        self.action(oid, "refund", amount=3500, claimId=order["claims"][-1]["id"])
        self.assertEqual([sum(row[k] for row in self.details(oid)) for k in ("gross", "fee", "deposit")], [0, 0, 0])

    def test_legacy_rate_is_unknown_and_not_reconstructed(self):
        oid = self.buy()["id"]
        with self.s.store.tx() as c:
            for kind, key in [("order", "paymentFeeBps"), ("virtual-pg", "feeBps")]:
                obj = self.s.store.get(c, kind, oid)
                obj.pop(key)
                self.s.store.put(c, kind, oid, obj)
            c.execute("DELETE FROM pg_statement")
            c.execute("DELETE FROM pg_outbox")
        self.claim(oid, "출고 전 취소")
        self.action(oid, "refund", amount=12900, units={"tomato": 1})
        self.assertEqual([(r["sequence"], r["fee"], r["deposit"]) for r in self.details(oid)], [(2, None, None)])
