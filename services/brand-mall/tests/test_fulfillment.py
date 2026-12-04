"""Transactional rules for the four storefronts, substitutions and cutoff POs."""

import hashlib, hmac, unittest
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch
import test_commerce as base
from commerce import CommerceAdapter, cutoff_for


class Fulfillment(unittest.TestCase):
    setUp = base.Flow.setUp
    payload = base.Flow.payload

    def buy(self, brand="gounbat", cart=None, **extra):
        return self.a.call("checkout", **self.payload(cart, storefront=brand, **extra))[
            "id"
        ]

    def proposal(self, oid, **extra):
        return self.admin.call(
            "admin/propose",
            **dict(
                dict(
                    id=oid,
                    source="tomato",
                    reason="선별 수량 변경",
                    options=[dict(id="rocket", qty=1), dict(id="butterhead", qty=1)],
                ),
                **extra
            )
        )["proposal"]

    def accept(self, oid, p, **extra):
        return self.a.call(
            "proposal-decision",
            **dict(
                dict(
                    id=oid,
                    proposal=p,
                    decision="accept",
                    selection=0,
                    storefront="gounbat",
                ),
                **extra
            )
        )

    def order(self, oid):
        return self.a.call("order", id=oid)["order"]

    def caps(self):
        return {p["id"]: p["stock"] for p in self.a.call("catalog")["items"]}

    def desk(self):
        return self.admin.call("admin/data")

    def farm(self):
        farm = base.Browser(self.s)
        key = hmac.new(
            self.s.store.adminpass.encode(), b"farm", hashlib.sha256
        ).hexdigest()[:24]
        farm.call("auth", mode="farm", password=key)
        return farm

    def issue(self, g):
        return self.admin.call(
            "admin/issue-cutoff", cutoff=g["cutoff"], version=g["version"]
        )

    def test_four_brand_scope_and_idempotency(self):
        first = self.buy(attempt="the-same-123")
        self.assertEqual(first, self.buy(attempt="the-same-123"))
        second = self.buy("onari", attempt="the-same-123")
        self.assertNotEqual(first, second)
        for brand, oid in [("gounbat", first), ("onari", second)]:
            self.assertEqual(
                [o["id"] for o in self.a.call("orders", storefront=brand)["orders"]],
                [oid],
            )
            self.assertEqual(
                self.a.call("catalog", storefront=brand)["config"]["theme"], brand
            )
        with self.assertRaisesRegex(ValueError, "403"):
            self.a.call("order", id=first, storefront="ersa")
        with self.assertRaisesRegex(ValueError, "403"):
            self.b.call("order", id=first, storefront="gounbat")
        with self.assertRaisesRegex(ValueError, "마감"):
            self.admin.call("admin/action", action="advance", id=first)

    def test_concurrent_approval_once_and_full_cancel_after_substitution(self):
        before = self.caps()
        oid = self.buy()
        p = self.proposal(oid)
        self.assertEqual([], self.desk()["cutoffs"])
        with ThreadPoolExecutor(2) as pool:
            answers = list(pool.map(lambda _: self.accept(oid, p), range(2)))
        self.assertEqual(sum(bool(r.get("duplicate")) for r in answers), 1)
        o = self.order(oid)
        self.assertEqual([r["amount"] for r in o["refunds"]], [7910])
        pg = self.desk()["orders"][0]["virtualLedger"]
        self.assertEqual(pg["balance"], o["total"] - 7910)
        self.assertEqual([tx["key"] for tx in pg["transactions"]],
                         [o["virtualPayment"]["approvalKey"], o["refunds"][0]["transactionKey"]])
        self.assertEqual(o["lines"][0]["id"], "rocket")
        self.assertEqual(self.caps()["tomato"], before["tomato"])
        self.assertEqual(self.caps()["rocket"], before["rocket"] - 1)
        self.a.call("customer-action", action="claim", id=oid, reason="출고 전 취소")
        self.admin.call(
            "admin/action", action="refund", id=oid, amount=o["total"] - 7910
        )
        self.assertEqual(self.caps(), before)
        self.assertEqual(
            sum(x["amount"] for x in self.order(oid)["refunds"]), o["total"]
        )

    def test_stale_candidate_revision_permissions_and_price(self):
        oid = self.buy()
        p = self.proposal(oid)
        with self.assertRaisesRegex(ValueError, "403"):
            self.accept(oid, p, storefront="onari")
        with self.assertRaisesRegex(ValueError, "403"):
            self.b.call("proposal-decision", id=oid, proposal=p, decision="decline")
        with self.assertRaisesRegex(ValueError, "제안 상태"):
            self.proposal(oid)
        p2 = self.proposal(oid, revision=p + ".pending")
        with self.assertRaisesRegex(ValueError, "갱신"):
            self.accept(oid, p)
        self.admin.call(
            "admin/note",
            id="rocket",
            batch="ROC-NEW",
            checked=10,
            selected=8,
            excluded="눌림",
        )
        with self.assertRaisesRegex(ValueError, "배치"):
            self.accept(oid, p2)
        self.assertEqual(self.order(oid)["lines"][0]["id"], "tomato")
        self.accept(oid, p2, selection=1)
        with self.assertRaisesRegex(ValueError, "제안 상태"):
            self.proposal(oid, revision=p2 + ".pending")

    def test_merged_target_and_composite_source(self):
        before = self.caps()
        oid = self.buy(cart={"tablebox": 1, "rocket": 1})
        p = self.proposal(oid, source="tablebox", options=[dict(id="rocket", qty=2)])
        self.accept(oid, p)
        o = self.order(oid)
        self.assertEqual([(l["id"], l["qty"]) for l in o["lines"]], [("rocket", 3)])
        self.assertEqual(o["refunds"][0]["amount"], 7910)
        self.assertEqual(self.caps()["tomato"], before["tomato"])
        self.assertEqual(self.caps()["rocket"], before["rocket"] - 3)

    def test_recall_while_deciding_refreshes_choice_and_allows_decline(self):
        oid = self.buy()
        proposal = self.proposal(oid)
        source = self.order(oid)["proposal"]["source"]
        self.admin.call("admin/recall", id=source["id"], batch=source["batch"], detail="배치 확인")
        with self.assertRaisesRegex(ValueError, "409 회수 대상"):
            self.accept(oid, proposal)
        self.assertEqual(self.order(oid)["proposal"]["state"], "pending")
        self.accept(oid, proposal, decision="decline")
        self.assertEqual(self.order(oid)["status"], "취소요청")

    def test_decline_blocks_dispatch_and_partial_settlement(self):
        before = self.caps()
        oid = self.buy()
        p = self.proposal(oid)
        self.accept(oid, p, decision="decline")
        self.assertTrue(self.accept(oid, p, decision="decline")["duplicate"])
        with self.assertRaisesRegex(ValueError, "환불"):
            self.admin.call("admin/action", action="close", id=oid)
        self.admin.call("admin/action", action="refund", amount=500, id=oid)
        self.assertEqual(self.order(oid)["status"], "취소요청")
        with self.assertRaisesRegex(ValueError, "이미 같은 금액"):
            self.admin.call("admin/action", action="refund", amount=500, id=oid)
        self.assertEqual(sum(r["amount"] for r in self.order(oid)["refunds"]), 500)
        self.assertFalse(self.desk()["cutoffs"])
        self.admin.call(
            "admin/action",
            action="refund",
            amount=self.order(oid)["total"] - 500,
            id=oid,
        )
        self.assertEqual(self.order(oid)["status"], "환불완료")
        self.assertEqual(self.caps(), before)

    def test_pending_offer_created_before_packing_photos(self):
        oid = self.buy()
        proposal = self.proposal(oid)
        with self.s.store.tx() as c:
            o = self.s.store.get(c, "order", oid)
            for option in [o["proposal"]["source"], *o["proposal"]["options"]]:
                option.pop("contents", None)
                option.pop("photo", None)
            self.s.store.put(c, "order", oid, o)
        self.accept(oid, proposal)
        self.assertEqual(self.order(oid)["lines"][0]["id"], "rocket")

    def test_stock_rechecked_when_last_unit_taken(self):
        oid = self.buy()
        p = self.proposal(oid)
        w = self.desk()["config"]["week"]
        self.admin.call(
            "admin/cap",
            week=w,
            comp="R",
            cap=2,
            confirmed=2,
            brand=2,
            smart=0,
            safety=0,
        )
        self.buy("ersa", {"rocket": 1})
        with self.assertRaisesRegex(ValueError, "수량"):
            self.accept(oid, p)
        self.assertEqual(self.order(oid)["proposal"]["state"], "pending")

    def test_general_inquiry_cannot_decline_pending_proposal(self):
        oid = self.buy()
        proposal = self.proposal(oid)
        with self.assertRaisesRegex(ValueError, "대체 제안"):
            self.a.call("customer-action", id=oid, action="claim", reason="배송 지연")
        current = self.order(oid)
        self.assertEqual(current["proposal"]["state"], "pending")
        self.assertFalse(current["claims"])
        self.accept(oid, proposal)

    def test_shipdate_uses_same_business_cutoff_on_weekends_and_holidays(self):
        from datetime import datetime
        from commerce import KST

        config = dict(cutoff="14:00", shipDays=2, week="2026-11-30", holidays=["2026-12-07"])
        for day, hour, minute, expected in [
            (4, 13, 59, "2026-12-09"), (4, 14, 0, "2026-12-10"),
            (5, 13, 59, "2026-12-10"), (5, 14, 0, "2026-12-10"),
            (7, 13, 59, "2026-12-10"), (7, 14, 0, "2026-12-10"),
        ]:
            with self.subTest(day=day, hour=hour), patch("commerce.datetime", wraps=datetime) as clock:
                clock.now.return_value = datetime(2026, 12, day, hour, minute, tzinfo=KST)
                self.assertEqual(self.s.store.shipdate(config), expected)

    def test_cutoff_calendar_and_date_snapshot(self):
        cfg = {"cutoff": "14:00", "holidays": ["2026-12-07"]}
        self.assertEqual(
            cutoff_for("2026-12-04T13:59:59+09:00", cfg), "2026-12-04T14:00:00+09:00"
        )
        self.assertEqual(
            cutoff_for("2026-12-04T14:00:00+09:00", cfg), "2026-12-08T14:00:00+09:00"
        )
        fields = dict(
            id="tomato", batch="TOM-24", checked=30, selected=28, excluded="눌림"
        )
        self.admin.call(
            "admin/note", **fields, harvestDate="2025-01-02", packDate="2025-01-03"
        )
        oid = self.buy()
        self.admin.call("admin/note", **dict(fields, batch="TOM-41"))
        self.assertEqual(self.order(oid)["lines"][0]["packDate"], "2025-01-03")
        with self.assertRaisesRegex(ValueError, "포장일"):
            self.admin.call(
                "admin/note", **fields, harvestDate="2025-01-05", packDate="2025-01-01"
            )

    def test_issue_stale_idempotent_supplement_and_farm_ack(self):
        first = self.buy()
        second = self.buy("onari")
        third = self.buy("hecale")
        with patch("fulfillment.now", return_value="2000-01-01T00:00:00+09:00"):
            g = self.desk()["cutoffs"][0]
            with self.assertRaisesRegex(ValueError, "마감 전"):
                self.issue(g)
        p = self.proposal(third)
        with patch("fulfillment.now", return_value=g["cutoff"]):
            with self.assertRaisesRegex(ValueError, "목록이 바뀌"):
                self.issue(g)
            g = self.desk()["cutoffs"][0]
            with ThreadPoolExecutor(2) as pool:
                res = list(pool.map(lambda _: self.issue(g), range(2)))
            self.assertEqual(res[0]["po"], res[1]["po"])
            self.assertEqual(sum(bool(r.get("duplicate")) for r in res), 1)
            farm = self.farm()
            doc = farm.call("admin/farm")["batches"][0]
            self.assertEqual(doc["lines"][0]["qty"], 2)
            with self.assertRaisesRegex(ValueError, "403"):
                self.admin.call(
                    "admin/ack-cutoff", po=doc["id"], version=doc["version"]
                )
            self.a.call(
                "customer-action", action="claim", id=second, reason="출고 전 취소"
            )
            with self.assertRaisesRegex(ValueError, "상태가 바뀌"):
                farm.call("admin/ack-cutoff", po=doc["id"], version=doc["version"])
            doc = farm.call("admin/farm")["batches"][0]
            self.assertIsNone(
                next(r["recipient"] for r in doc["rows"] if r["id"] == second)
            )
            self.assertEqual(doc["currentLines"][0]["qty"], 1)
            ack = dict(po=doc["id"], version=doc["version"])
            farm.call("admin/ack-cutoff", **ack)
            self.assertTrue(farm.call("admin/ack-cutoff", **ack)["duplicate"])
            self.assertEqual(self.order(first)["status"], "농가수신")
            self.accept(third, p, storefront="hecale")
            later = self.issue(self.desk()["cutoffs"][0])
            self.assertNotEqual(later["po"], doc["id"])

    def test_legacy_po_brand_split_and_zero_pack_acknowledgment(self):
        first = self.buy()
        second = self.buy("onari")
        with self.s.store.tx() as c:
            o = self.s.store.get(c, "order", first)
            o["lines"][0].pop("contents")
            self.s.store.put(c, "order", first, o)
        with patch("fulfillment.now", return_value=self.order(first)["cutoffAt"]):
            g = self.desk()["cutoffs"][0]
            self.assertEqual(len(g["lines"]), 1)
            self.assertEqual(g["lines"][0]["byBrand"], {"onari": 1, "gounbat": 1})
            po = self.issue(g)["po"]
            with self.s.store.tx() as c:
                doc = self.s.store.get(c, "farm-po", po)
                doc["lines"][0].pop("byBrand")
                self.s.store.put(c, "farm-po", po, doc)
            self.a.call(
                "customer-action", action="claim", id=first, reason="출고 전 취소"
            )
            self.admin.call(
                "admin/action",
                action="refund",
                id=first,
                amount=12900,
                units={"tomato": 1},
            )
            farm = self.farm()
            doc = farm.call("admin/farm")["batches"][0]
            self.assertEqual(doc["lines"][0]["byBrand"], {"onari": 1, "gounbat": 1})
            self.assertEqual(doc["waiting"], [second])
            withdrawn = next(row for row in doc["rows"] if row["id"] == first)
            self.assertEqual(withdrawn["approvedLines"][0]["qty"], 1)
            self.assertEqual(withdrawn["lines"], [])
            self.assertIsNone(
                next(r["recipient"] for r in doc["rows"] if r["id"] == first)
            )
            with self.assertRaisesRegex(ValueError, "403"):
                farm.call("admin/packing-note", id=first)
            farm.call("admin/ack-cutoff", po=po, version=doc["version"])
            self.assertEqual(self.order(second)["status"], "농가수신")
            self.assertNotEqual(self.order(first)["status"], "농가수신")

    def test_farm_dispatch_checks_receipt_revision_and_single_writer(self):
        oid = self.buy()
        with patch("fulfillment.now", return_value=self.order(oid)["cutoffAt"]):
            po = self.issue(self.desk()["cutoffs"][0])["po"]
        farm = self.farm()
        doc = farm.call("admin/farm")["batches"][0]
        farm.call("admin/ack-cutoff", po=po, version=doc["version"])
        revision = farm.call("admin/farm")["batches"][0]["rows"][0]["historyLength"]
        command = dict(id=oid, po=po, expectedStatus="농가수신", expectedHistory=revision)
        for actor in (self.a, self.admin):
            with self.assertRaisesRegex(ValueError, "403"):
                actor.call("admin/farm-dispatch", **command)
        with self.assertRaisesRegex(ValueError, "403"):
            farm.call("admin/farm-dispatch", **dict(command, po="unknown"))
        with self.assertRaisesRegex(ValueError, "400"):
            farm.call("admin/farm-dispatch", id=oid, po=po, expectedStatus="농가수신")

        def pack(actor):
            try:
                if actor is farm:
                    actor.call("admin/farm-dispatch", **command)
                else:
                    actor.call("admin/action", **command, action="advance")
                return "applied"
            except ValueError as error:
                self.assertIn("409", str(error))
                return "stale"

        with ThreadPoolExecutor(2) as pool:
            self.assertCountEqual(pool.map(pack, [farm, self.admin]), ["applied", "stale"])
        self.assertEqual(len(self.order(oid)["history"]), revision + 1)
        shipping = dict(command, expectedStatus="포장", expectedHistory=revision + 1)
        with self.assertRaisesRegex(ValueError, "400"):
            farm.call("admin/farm-dispatch", **shipping, tracking="12")
        farm.call("admin/farm-dispatch", **shipping, tracking="0012345678")
        delivered = dict(command, expectedStatus="출고", expectedHistory=revision + 2)
        with self.assertRaisesRegex(ValueError, "400"):
            farm.call("admin/farm-dispatch", **delivered)
        farm.call("admin/farm-dispatch", **delivered, receiptConfirmed="yes")
        self.assertEqual(self.order(oid)["tracking"], "0012345678")
        self.assertEqual(len(self.order(oid)["history"]), revision + 3)

    def test_partial_pack_manifest_and_concurrent_dispatch(self):
        oid = self.buy(cart={"tomato": 2})
        with patch("fulfillment.now", return_value=self.order(oid)["cutoffAt"]):
            po = self.issue(self.desk()["cutoffs"][0])["po"]
        farm = self.farm()
        receipt = farm.call("admin/farm")["batches"][0]
        farm.call("admin/ack-cutoff", po=po, version=receipt["version"])
        note = farm.call("admin/packing-note", id=oid)
        self.a.call("customer-action", id=oid, action="claim", reason="출고 전 취소")
        self.admin.call(
            "admin/action", id=oid, action="refund", amount=12900, units={"tomato": 1}
        )
        revised = farm.call("admin/packing-note", id=oid)
        self.assertNotEqual(note["version"], revised["version"])
        self.assertEqual(self.order(oid)["noteLines"], revised["lines"])
        self.assertEqual(revised["lines"][0]["qty"], 1)
        advance = dict(
            id=oid,
            action="advance",
            expectedStatus="농가수신",
            expectedHistory=len(self.order(oid)["history"]),
        )
        self.admin.call("admin/action", **advance)
        shipping = dict(
            advance,
            expectedStatus="포장",
            expectedHistory=len(self.order(oid)["history"]),
            tracking="0012345678",
        )
        self.admin.call("admin/action", **shipping)
        for stale in (advance, shipping, dict(id=oid, action="advance")):
            with self.assertRaises(ValueError):
                self.admin.call("admin/action", **stale)
        self.assertEqual(self.order(oid)["status"], "출고")
        row = farm.call("admin/farm")["batches"][0]["rows"][0]
        self.assertIsNone(row["recipient"])
        self.assertEqual(row["shippedLines"][0]["qty"], 1)
        self.assertEqual(row["tracking"], shipping["tracking"])

    def test_inquiries_alerts_and_packing_role(self):
        for brand in ("gounbat", "onari"):
            self.a.call("inquiry", detail=brand + " 문의", storefront=brand)
            self.a.call(
                "alert", email="buyer@example.invalid", agree=True, storefront=brand
            )
            self.a.call(
                "alert", email="buyer@example.invalid", agree=True, storefront=brand
            )
        self.assertEqual(self.desk()["alerts"], 2)
        rows = self.a.call("inquiries", storefront="onari")["rows"]
        self.assertEqual([r["body"] for r in rows], ["onari 문의"])
        oid = self.buy()
        for b in (self.a, self.farm()):
            with self.assertRaisesRegex(ValueError, "403"):
                b.call("admin/packing-note", id=oid)

    def test_restart_migrates_legacy_cutoff(self):
        oid = self.buy()
        with self.s.store.tx() as c:
            o = self.s.store.get(c, "order", oid)
            del o["brand"], o["cutoffAt"]
            self.s.store.put(c, "order", oid, o)
        CommerceAdapter(self.tmp.name)
        o = self.order(oid)
        self.assertTrue(o["legacyCutoff"])
        self.assertEqual(o["brand"], "gounbat")
