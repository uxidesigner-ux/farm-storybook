import sys, tempfile, threading, unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import hashlib, hmac, json, time
from datetime import datetime, timedelta
from server import serve
from commerce import KST, digest, token
from catalog import THEMES
from urllib import request, error
from http.cookiejar import CookieJar


class Browser:
    def __init__(self, server):
        self.base = "http://127.0.0.1:" + str(server.server_port) + "/api/"
        self.client = request.build_opener(request.HTTPCookieProcessor(CookieJar()))
        self.call("catalog")

    def call(self, path, **d):
        req = request.Request(
            self.base + path,
            json.dumps(d).encode(),
            {"Content-Type": "application/json"},
        )
        try:
            with self.client.open(req) as r:
                return json.load(r)
        except error.HTTPError as e:
            raise ValueError(str(e.code) + " " + json.load(e)["error"])


class Flow(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.s = serve(0, self.tmp.name)
        self.addCleanup(self.s.server_close)
        self.t = threading.Thread(target=self.s.serve_forever, daemon=True)
        self.t.start()
        self.addCleanup(self.t.join)
        self.addCleanup(self.s.shutdown)
        self.a = Browser(self.s)
        self.b = Browser(self.s)
        self.admin = Browser(self.s)
        self.admin.call("auth", mode="operator", password=self.s.store.adminpass)

    def test_review_binds_brand_and_availability_before_payment(self):
        payload = self.payload()
        reviewed = self.a.call("quote", cart=payload["cart"])
        self.admin.call("admin/config", theme="onari")
        with self.assertRaisesRegex(ValueError, "409"):
            self.a.call("checkout", **payload, review=reviewed["review"])
        current = self.a.call("quote", cart=payload["cart"])
        self.admin.call("admin/sku", id="tomato", paused=True)
        with self.assertRaisesRegex(ValueError, "409"):
            self.a.call("checkout", **payload, review=current["review"])
        self.assertEqual(self.a.call("orders")["orders"], [])

    def test_old_box_keeps_original_component_counts(self):
        line = {"id": "tablebox", "parts": {"T": 1, "R": 2}}
        result = self.s.store.public_sku(line)
        self.assertEqual(
            result["contents"],
            [{"id": "tomato", "count": 1}, {"id": "rocket", "count": 2}],
        )
        self.assertNotIn("parts", result)
        self.assertNotIn("contents", line)

    def test_missing_database_recovers_original_order_without_creating_empty_store(
        self,
    ):
        from commerce import CommerceAdapter, StorageUnavailable

        order = self.buy()["id"]
        db = self.s.store.db
        backup = db.with_suffix(".offline")
        db.rename(backup)
        try:
            with self.assertRaisesRegex(ValueError, "503 .*저장소"):
                self.a.call("orders")
            with self.assertRaises(StorageUnavailable):
                CommerceAdapter(self.tmp.name)
            self.assertFalse(db.exists())
        finally:
            backup.rename(db)
        self.assertEqual(self.a.call("orders")["orders"][0]["id"], order)

    def test_missing_configuration_preserves_guest_credential(self):
        from commerce import CommerceAdapter, StorageUnavailable

        order = self.buy()["id"]
        key = self.a.call("order", id=order)["lookup"]
        store = self.s.store
        with store.tx() as c:
            config = store.cfg(c)
            c.execute("delete from records where kind='cfg' and key='store'")
        with self.assertRaisesRegex(StorageUnavailable, "설정"):
            CommerceAdapter(self.tmp.name)
        with store.tx() as c:
            self.assertIsNone(store.get(c, "cfg", "store"))
            store.put(c, "cfg", "store", config)
        self.b.call("lookup", id=order, lookup=key)
        self.assertEqual(self.b.call("order", id=order)["order"]["id"], order)

    def test_unwritable_journal_does_not_partially_commit_checkout(self):
        payload = self.payload()
        journal = self.s.store.db.with_suffix(".sqlite-journal")
        journal.mkdir()
        try:
            with self.assertRaisesRegex(ValueError, "503 .*저장소"):
                self.a.call("checkout", **payload)
        finally:
            journal.rmdir()
        self.assertEqual(self.a.call("orders")["orders"], [])
        receipt = self.a.call("checkout", **payload)
        self.assertEqual(
            [o["id"] for o in self.a.call("orders")["orders"]], [receipt["id"]]
        )

    def payload(self, cart=None, **over):
        cart = cart or {"tomato": 1}
        q = self.a.call("quote", cart=cart)
        return dict(
            dict(
                cart=cart,
                expected=q["total"],
                agree=True,
                name="시험 고객",
                phone="01000000000",
                zip="04524",
                address="시험로 10 가상 주소",
                method="mock",
                attempt=token(),
            ),
            **over
        )

    def buy(self, cart=None):
        return self.a.call("checkout", **self.payload(cart))

    def stock(self):
        return self.a.call("catalog")["items"][0]["stock"]

    def action(self, oid, action, **kw):
        return self.admin.call("admin/action", id=oid, action=action, **kw)

    def claim(self, oid, reason):
        self.a.call("customer-action", id=oid, action="claim", reason=reason)

    def cap(self, n):
        w = self.a.call("catalog")["config"]["week"]
        self.admin.call(
            "admin/cap",
            week=w,
            comp="T",
            cap=n,
            confirmed=n,
            brand=n,
            smart=0,
            safety=0,
        )

    def ship(self, i):
        for j in range(3):
            self.action(i, "advance")
        self.action(i, "advance", tracking="1234567890")

    def test_assortment_migration_preserves_recall_and_refund(self):
        from commerce import CommerceAdapter

        oid = self.buy()["id"]
        store = self.s.store
        with store.tx() as c:
            cfg = store.cfg(c)
            cfg.pop("assortment")
            old = store.get(c, "sku", "tomato")
            old.update(
                id="mandarin",
                name="온주밀감",
                photo="bowl",
                weight="3 kg",
                parts={"M": 1},
            )
            store.put(c, "sku", old["id"], old)
            note = cfg["notesBySku"]["tomato"].copy()
            note["batch"] = "OLD-M"
            cfg["notesBySku"]["mandarin"] = note
            for week in cfg["weeks"].values():
                week["M"] = week.pop("T")
            order = store.get(c, "order", oid)
            order["lines"][0].update(
                id="mandarin",
                name="온주밀감",
                weight="3 kg",
                parts={"M": 1},
                batch="OLD-M",
                componentBatches=["OLD-M"],
                composition="온주밀감 3 kg",
            )
            store.put(c, "order", oid, order)
            store.put(c, "cfg", "store", cfg)
        for _ in range(2):
            migrated = CommerceAdapter(self.tmp.name)
            with migrated.tx() as c:
                self.assertEqual(migrated.get(c, "order", oid), order)
        available = self.stock()
        self.assertNotIn("mandarin", [p["id"] for p in self.a.call("catalog")["items"]])
        self.assertIn(
            "mandarin", [p["id"] for p in self.admin.call("admin/data")["recallItems"]]
        )
        self.admin.call(
            "admin/recall", id="mandarin", batch="OLD-M", detail="이전 배치 회수 시험"
        )
        self.assertTrue(self.a.call("order", id=oid)["order"]["messages"])
        self.claim(oid, "출고 전 취소")
        self.action(oid, "refund", amount=order["total"])
        with migrated.tx() as c:
            self.assertEqual(
                migrated.cfg(c)["weeks"][order["week"]]["M"]["usedBrand"], 0
            )
        self.assertEqual(self.stock(), available)

    def test_bundle_mass_and_unit_price_follow_components(self):
        self.admin.call("admin/sku", id="tablebox", components={"T": 1, "B": 2, "R": 2})
        self.admin.call("admin/sku", id="butterhead", weight="0.15 kg")
        p = next(p for p in self.a.call("catalog")["items"] if p["id"] == "tablebox")
        self.assertEqual(
            (p["componentCount"], p["grams"], p["weight"]), (3, 1900, "1.9 kg")
        )
        self.assertIn("버터헤드레터스", p["name"])
        self.assertEqual(
            set(p["photo"].split(":")[1].split(",")), {"tomato", "rocket", "butterhead"}
        )
        line = self.a.call("quote", cart={"tablebox": 1})["lines"][0]
        self.assertEqual((line["grams"], line["weight"]), (1900, "1.9 kg"))

    def test_01_concurrent_last_unit(self):
        self.cap(2)
        self.assertEqual(self.stock(), 1)
        p = self.payload()

        def run(b):
            try:
                return b.call("checkout", **p).get("id")
            except ValueError:
                return None

        with ThreadPoolExecutor(2) as pool:
            out = list(pool.map(run, [self.a, self.b]))
        self.assertEqual(sum(bool(x) for x in out), 1)
        self.assertEqual(self.stock(), 0)

    def test_last_tomato_shared_across_four_stores_and_two_skus(self):
        self.cap(2)
        buyers = []
        for brand in THEMES:
            for sku in ("tomato", "tablebox"):
                client = Browser(self.s)
                cart = {sku: 1}
                quote = client.call("quote", cart=cart, storefront=brand)
                buyers.append((client, self.payload(cart, storefront=brand, review=quote["review"])))
        gate = threading.Barrier(len(buyers), timeout=10)

        def checkout(buyer):
            client, payload = buyer
            gate.wait()
            try:
                return client.call("checkout", **payload)
            except ValueError as error:
                self.assertRegex(str(error), r"^409 .*대추방울토마토.*품절")
                return None

        with ThreadPoolExecutor(len(buyers)) as pool:
            results = list(pool.map(checkout, buyers))
        self.assertEqual(sum(r is not None for r in results), 1)
        for (client, payload), result in zip(buyers, results):
            if result:
                self.assertEqual(client.call("checkout", **payload), result)
            public = client.call("catalog", storefront=payload["storefront"])
            self.assertEqual(public["componentStock"]["tomato"], 0)
        admin = self.admin.call("admin/data")
        week = admin["config"]["week"]
        self.assertEqual(admin["inventoryRemaining"][week]["T"], 0)
        self.assertEqual(admin["config"]["weeks"][week]["T"]["usedBrand"], 1)
        self.assertEqual(len(admin["orders"]), 1)
        with self.s.store.tx() as c:
            ledgers = self.s.store.all(c, "virtual-pg")
            self.assertEqual(len(ledgers), 1)
            self.assertEqual(len(ledgers[0]["transactions"]), 1)

    def test_02_stale_cart_and_bundle(self):
        self.cap(3)
        p = self.payload({"tomato": 2})
        self.buy({"tablebox": 1})
        with self.assertRaisesRegex(ValueError, "수량"):
            self.a.call("checkout", **p)
        with self.assertRaisesRegex(ValueError, "대추방울토마토.*남은 수량"):
            self.a.call("quote", cart={"tomato": 1, "tablebox": 1})

    def test_03_payment_failure_retry_idempotent(self):
        p = self.payload()
        n = self.stock()
        self.assertIn("failed", self.a.call("checkout", **dict(p, method="fail")))
        self.assertEqual(self.stock(), n)
        first = self.a.call("checkout", **p)
        self.assertEqual(first, self.a.call("checkout", **p))
        self.assertEqual(self.stock(), n - 1)

    def test_04_cancel_before_shipping(self):
        n = self.stock()
        i = self.buy()["id"]
        self.claim(i, "출고 전 취소")
        o = self.a.call("order", id=i)["order"]
        self.action(i, "refund", amount=o["total"])
        self.assertEqual(self.stock(), n)
        self.assertEqual(self.a.call("order", id=i)["order"]["status"], "환불완료")

    def test_05_post_ship_return(self):
        n = self.stock()
        i = self.buy()["id"]
        self.ship(i)
        with self.assertRaisesRegex(ValueError, "반품"):
            self.claim(i, "출고 전 취소")
        self.claim(i, "단순 변심")
        self.action(i, "refund", amount=16400)
        self.assertEqual(self.stock(), n - 1)

    def test_06_partial_refund_no_duplicate(self):
        n = self.stock()
        i = self.buy({"tomato": 2})["id"]
        self.claim(i, "출고 전 취소")
        self.action(i, "refund", amount=12900, units={"tomato": 1})
        self.assertEqual(self.stock(), n - 1)
        with self.assertRaises(ValueError):
            self.action(i, "refund", amount=12900)
        self.claim(i, "출고 전 취소")
        o = self.a.call("order", id=i)["order"]
        self.action(i, "refund", amount=o["total"] - 12900)
        self.assertEqual(self.stock(), n)
        o = self.admin.call("admin/data")["orders"][0]
        self.assertEqual(o["profit"], 0)

    def test_07_address_invalid_and_excluded(self):
        p = self.payload()
        for z in ["12", "12A45", "１２３４５", "63000"]:
            with self.assertRaises(ValueError):
                self.a.call("checkout", **dict(p, zip=z))
        self.assertEqual(self.a.call("orders")["orders"], [])

    def test_08_missing_tracking(self):
        i = self.buy()["id"]
        for _ in range(3):
            self.action(i, "advance")
        with self.assertRaisesRegex(ValueError, "송장"):
            self.action(i, "advance")
        self.assertEqual(self.a.call("order", id=i)["order"]["status"], "포장")

    def test_scoped_return_separates_received_units_and_rejects_stale_refund(self):
        oid = self.buy({"tomato": 2, "rocket": 1})["id"]
        self.ship(oid)
        self.action(oid, "advance", expectedStatus="출고")
        get = lambda: self.a.call("order", id=oid)["order"]
        before = get()
        stock = self.stock()

        def request(sku, qty):
            order = get()
            return self.a.call(
                "customer-action",
                id=oid,
                action="claim",
                reason="품질 불량",
                itemReturn={"sku": sku, "qty": qty},
                expectedHistory=len(order["history"]),
                expectedStatus=order["status"],
            )

        for sku, qty in [("tomato", 3), ("basil", 1), ("tomato", True)]:
            with self.assertRaises(ValueError):
                request(sku, qty)
        request("tomato", 1)
        claim = get()["claims"][-1]
        with self.assertRaisesRegex(ValueError, "환불액"):
            self.action(oid, "refund", amount=before["total"], claimId=claim["id"])

        def resolve(_):
            try:
                self.action(oid, "refund", amount=12900, claimId=claim["id"])
                return True
            except ValueError:
                return False

        with ThreadPoolExecutor(2) as pool:
            self.assertEqual(sorted(pool.map(resolve, [0, 1])), [False, True])
        order = get()
        self.assertEqual(order["noteLines"], before["noteLines"])
        self.assertEqual(self.stock(), stock)
        self.assertEqual(order["returned"], {})
        self.assertEqual(order["settlement"]["balance"], order["total"] - 12900)
        tomato = next(s for s in order["settlement"]["lines"] if s["id"] == "tomato")
        self.assertEqual(
            (tomato["ordered"], tomato["returned"], tomato["kept"]), (2, 1, 1)
        )
        with self.assertRaises(ValueError):
            request("tomato", 2)
        request("tomato", 1)
        with self.assertRaisesRegex(ValueError, "요청이 바뀌"):
            self.action(oid, "refund", amount=12900, claimId=claim["id"])
        self.assertEqual(len(get()["refunds"]), 1)

    def test_item_return_installments_preserve_freight_and_record_units_once(self):
        oid = self.buy({"tomato": 2})["id"]
        self.ship(oid)
        self.action(oid, "advance", expectedStatus="출고")
        get = lambda: self.a.call("order", id=oid)["order"]
        self.claim(oid, "품질 불량")
        self.action(oid, "refund", amount=5000)
        self.admin.call("admin/config", refundLimit=15000)
        o = get()
        self.a.call(
            "customer-action",
            id=oid,
            action="claim",
            reason="품질 불량",
            expectedStatus=o["status"],
            expectedHistory=len(o["history"]),
            itemReturn={"sku": "tomato", "qty": 2},
        )
        o = get()
        claim = o["claims"][-1]
        self.assertEqual(claim["itemReturn"]["amount"], 20800)
        fields = dict(
            claimId=claim["id"],
            expectedStatus=o["status"],
            expectedHistory=len(o["history"]),
        )
        with self.assertRaisesRegex(ValueError, "409"):
            self.action(oid, "refund", amount=15000, expectedRefundLimit=30000, **fields)
        self.assertEqual(len(get()["refunds"]), len(o["refunds"]))
        self.action(oid, "refund", amount=15000, **fields)
        with self.assertRaises(ValueError):
            self.action(oid, "refund", amount=15000, **fields)
        o = get()
        self.assertEqual(o["settlement"]["lines"][0]["returned"], 0)
        self.assertEqual(o["settlement"]["lines"][0]["requested"], 2)
        self.assertFalse(o["claims"][-1]["resolved"])
        self.action(
            oid,
            "refund",
            amount=5800,
            **dict(fields, expectedHistory=len(o["history"]))
        )
        o = get()
        self.assertEqual(o["settlement"]["balance"], o["shipping"])
        self.assertEqual(o["settlement"]["lines"][0]["returned"], 2)
        self.assertEqual(o["status"], "배송완료")
        self.claim(oid, "품질 불량")
        with self.assertRaisesRegex(ValueError, "재발송할 상품"):
            self.action(oid, "reship", tracking="0012345678", cost=5000)

    def test_legacy_amount_only_refund_preserves_unknown_quantity(self):
        oid = self.buy()["id"]
        self.ship(oid)
        self.action(oid, "advance", expectedStatus="출고")
        with self.s.store.tx() as c:
            o = self.s.store.get(c, "order", oid)
            o["refunds"].append(dict(amount=1000, time=o["delivered"], restored={}))
            self.s.store.put(c, "order", oid, o)
        o = self.a.call("order", id=oid)["order"]
        self.assertTrue(o["settlement"]["unknown"])
        self.assertEqual(o["settlement"]["balance"], o["total"] - 1000)
        with self.assertRaisesRegex(ValueError, "이전 환불"):
            self.a.call(
                "customer-action",
                id=oid,
                action="claim",
                reason="품질 불량",
                itemReturn={"sku": "tomato", "qty": 1},
                expectedHistory=len(o["history"]),
                expectedStatus=o["status"],
            )

    def test_09_quality_reship(self):
        i = self.buy()["id"]
        self.ship(i)
        self.action(i, "advance", expectedStatus="출고")
        self.claim(i, "품질 불량")
        self.action(i, "reship", tracking="9876543210", cost=5000)
        self.action(i, "reship_delivered")
        o = self.admin.call("admin/data")["orders"][0]
        self.assertEqual(o["costs"]["reship"], 5000)
        config = self.admin.call("admin/data")["config"]
        self.assertEqual(config["weeks"][config["week"]]["T"]["reshipUsed"], 1)
        self.assertTrue(o["incident"])
        self.assertEqual(o["status"], "배송완료")

    def test_10_guest_order_access(self):
        o = self.buy()
        for path, d in [
            ("order", {"id": o["id"]}),
            ("customer-action", {"id": o["id"], "action": "claim"}),
            ("lookup", {"id": o["id"], "lookup": "wrong"}),
            ("admin/data", {}),
        ]:
            with self.assertRaisesRegex(ValueError, "403"):
                self.b.call(path, **d)
        self.b.call("lookup", **o)
        self.assertEqual(self.b.call("order", id=o["id"])["order"]["id"], o["id"])
        self.b.call("logout")
        self.assertEqual(self.b.call("orders")["orders"], [])

    def test_11_stop_and_confirmed_shortfall(self):
        p = self.payload()
        self.admin.call("admin/sku", id="tomato", paused=True)
        with self.assertRaises(ValueError):
            self.a.call("checkout", **p)
        self.cap(0)
        self.assertEqual(
            next(
                p["stock"]
                for p in self.a.call("catalog")["items"]
                if p["id"] == "tablebox"
            ),
            0,
        )

    def test_12_channel_dedup_and_farm_scope(self):
        d = dict(
            external="smart-123",
            map="EX-TOMATO",
            qty=1,
            name="모의 농가",
            phone="01000000000",
            zip="04524",
            address="가상 주소 123",
        )
        i = self.admin.call("admin/import", **d)["id"]
        self.assertTrue(self.admin.call("admin/import", **d)["duplicate"])
        key = hmac.new(
            self.s.store.adminpass.encode(), b"farm", hashlib.sha256
        ).hexdigest()[:24]
        self.b.call("auth", mode="farm", password=key)
        self.assertEqual(self.b.call("admin/farm")["rows"], [])
        self.action(i, "advance")
        self.assertEqual(len(self.b.call("admin/farm")["rows"]), 1)
        self.b.call("admin/ack", id=i)
        with self.assertRaisesRegex(ValueError, "403"):
            self.b.call("admin/data")

    def test_13_member_and_theme(self):
        d = dict(email="sample@example.invalid", password="local-pass123")
        self.a.call("auth", mode="join", **d)
        i = self.buy()["id"]
        self.b.call("auth", mode="login", **d)
        self.assertEqual(self.b.call("order", id=i)["order"]["id"], i)
        for theme in THEMES:
            self.admin.call("admin/config", theme=theme)
            self.assertEqual(self.a.call("catalog")["config"]["theme"], theme)

    def test_14_integer_totals_and_price_change(self):
        p = self.payload()
        self.admin.call("admin/sku", id="tomato", price=19900)
        with self.assertRaisesRegex(ValueError, "금액"):
            self.a.call("checkout", **p)

    def test_15_metrics_and_consent(self):
        self.a.call("event", event="view_item")
        i = self.buy()["id"]
        self.a.call(
            "alert", email="sample@example.invalid", agree=True, marketing=False
        )
        out = self.admin.call("admin/data")
        self.assertEqual(len(out["metrics"]), 9)
        self.assertEqual(out["metrics"][6]["value"], 100)
        self.assertEqual(out["alerts"], 1)

    def test_16_batch_snapshot_and_recall(self):
        i = self.buy()["id"]
        self.admin.call(
            "admin/note", batch="TOM-02", checked=200, selected=190, excluded="갈라짐"
        )
        o = self.a.call("order", id=i)["order"]
        self.assertEqual(o["lines"][0]["note"]["selected"], 86)
        self.assertEqual(o["lines"][0]["batch"], "TOM-01")
        r = self.admin.call(
            "admin/recall",
            batch="TOM-01",
            id="tomato",
            detail="예시 회수. 문의 창구에서 환불을 접수하세요.",
        )
        self.assertEqual(r["countOrders"], 1)
        with self.assertRaisesRegex(ValueError, "회수"):
            self.action(i, "advance")
        self.assertTrue(self.a.call("order", id=i)["order"]["messages"])
        self.assertGreater(self.stock(), 0)

    def test_17_separate_public_data_and_consent(self):
        i = self.buy()["id"]
        self.assertNotIn("cost", self.a.call("catalog")["items"][0])
        self.assertNotIn("costs", self.a.call("order", id=i)["order"])
        with self.assertRaises(ValueError):
            self.a.call("alert", email="a@example.invalid", agree=False)
        self.a.call("inquiry", detail="예시 보관 문의")
        self.assertFalse(self.b.call("inquiries")["rows"])

    def test_18_marketing_and_diary(self):
        p = self.payload(marketing=True)
        i = self.a.call("checkout", **p)["id"]
        self.ship(i)
        self.action(i, "advance", expectedStatus="출고")
        with self.assertRaisesRegex(ValueError, "기록일"):
            self.a.call(
                "customer-action", id=i, action="diary", day=3, detail="절반 사용"
            )
        with self.s.store.tx() as c:
            o = self.s.store.get(c, "order", i)
            o["delivered"] = (datetime.now(KST) - timedelta(days=8)).isoformat()
            self.s.store.put(c, "order", i, o)
        self.a.call("customer-action", id=i, action="diary", day=3, detail="절반 사용")
        self.assertEqual(self.admin.call("admin/second-table")["prepared"], 1)
        self.assertEqual(self.admin.call("admin/second-table")["prepared"], 0)
        self.a.call("customer-action", id=i, action="unsubscribe")
        with self.assertRaisesRegex(ValueError, "4%"):
            self.admin.call("admin/second-table")

    def test_19_shipping_offer_profit_and_single_use(self):
        p = self.payload(marketing=True)
        i = self.a.call("checkout", **p)["id"]
        with self.s.store.tx() as c:
            o = self.s.store.get(c, "order", i)
            o["offer"] = {"limit": 3500, "group": "안내+배송 혜택"}
            self.s.store.put(c, "order", i, o)
        q = self.a.call("quote", cart={"tomato": 1}, offer=i)
        self.assertEqual(q["total"], 12900)
        o = self.a.call("checkout", **self.payload(offer=i, expected=q["total"]))
        paid = self.admin.call("admin/data")["orders"][0]
        self.assertEqual(paid["profit"], q["total"] - sum(paid["costs"].values()))
        self.assertEqual(paid["benefit"], 3500)
        with self.assertRaises(ValueError):
            self.a.call("quote", cart={"tomato": 1}, offer=i)

    def test_20_farm_partial_quantity(self):
        i = self.buy({"tomato": 2})["id"]
        self.claim(i, "출고 전 취소")
        self.action(i, "refund", amount=12900, units={"tomato": 1})
        self.action(i, "advance")
        self.assertEqual(self.admin.call("admin/farm")["rows"][0]["lines"][0][1], 1)

    def test_21_smart_reservation_shared_cap(self):
        week = self.a.call("catalog")["config"]["week"]
        self.admin.call(
            "admin/cap",
            week=week,
            comp="T",
            cap=4,
            confirmed=4,
            brand=2,
            smart=2,
            safety=0,
        )
        self.buy({"tomato": 2})
        d = dict(
            external="smart-001",
            map="EX-TOMATO",
            qty=1,
            name="시험 고객",
            phone="01000000000",
            zip="04524",
            address="예시 도로 90",
        )
        with self.assertRaisesRegex(ValueError, "수량"):
            self.admin.call("admin/import", **d)

    def test_22_cutoff_holiday_and_week(self):
        c = self.a.call("catalog")
        ship = c["ship"]
        self.admin.call("admin/config", holidays=ship)
        self.assertGreaterEqual(self.a.call("catalog")["ship"], ship)
        self.assertNotEqual(self.a.call("catalog")["ship"], ship)

    def test_23_public_feedback_requires_consent_and_review(self):
        i = self.buy()["id"]
        self.ship(i)
        self.action(i, "advance", expectedStatus="출고")
        self.a.call(
            "customer-action",
            id=i,
            action="review",
            detail="모의 사용 기록입니다.",
            share=True,
            sku="tomato",
        )
        self.assertEqual(self.b.call("reviews", sku="tomato")["rows"], [])
        self.admin.call("admin/review", id=i, approve="yes")
        self.assertEqual(len(self.b.call("reviews", sku="tomato")["rows"]), 1)

    def test_24_optional_farm_evidence(self):
        with self.assertRaises(ValueError):
            self.admin.call(
                "admin/farm-proof", id="tomato", verified=True, producer="예시"
            )
        self.admin.call(
            "admin/farm-proof",
            id="tomato",
            verified=True,
            producer="예시 농가",
            origin="예시 원산지",
            reference="MOCK",
            farmStory="검증 자료에 기재된 재배 기록",
        )
        shown = self.a.call("catalog")["items"][0]
        self.assertTrue(shown["verified"])
        self.assertEqual(shown["farmStory"], "검증 자료에 기재된 재배 기록")
        self.assertNotIn("reference", shown)
        self.admin.call("admin/farm-proof", id="tomato", verified=False)
        hidden = self.a.call("catalog")["items"][0]
        self.assertEqual((hidden["producer"], hidden["farmStory"]), ("", ""))

    def test_25_scoped_notes_and_bundle_recall(self):
        o = self.buy({"tablebox": 1})
        self.assertIn(
            "TOM-01",
            self.a.call("order", id=o["id"])["order"]["lines"][0]["componentBatches"],
        )
        self.assertIsNone(self.a.call("catalog")["items"][1]["note"])
        r = self.admin.call(
            "admin/recall", batch="TOM-01", id="tomato", detail="회수 시험"
        )
        self.assertEqual(r["countOrders"], 1)
        self.assertEqual(self.a.call("catalog")["items"][3]["stock"], 0)

    def test_26_staff_one_use_grant(self):
        grant = token()
        with self.s.store.tx() as c:
            self.s.store.put(
                c, "grant", digest(grant), dict(role="farm", until=time.time() + 60)
            )
        self.a.call("auth", mode="launch", password=grant)
        self.a.call("admin/farm")
        with self.assertRaisesRegex(ValueError, "403"):
            self.b.call("auth", mode="launch", password=grant)


if __name__ == "__main__":
    unittest.main(verbosity=2)
