"""Regression checks for publication, identity, exception handling and recovery."""

import threading
import time
import tempfile
import unittest
from datetime import datetime, timedelta
from pathlib import Path
from unittest.mock import patch

import test_commerce as base
import test_fulfillment as ff
from commerce import CommerceAdapter, KST
from metrics import metrics
from store_backup import copy_store


class Readiness(unittest.TestCase):
    setUp = base.Flow.setUp
    payload = base.Flow.payload
    farm = ff.Fulfillment.farm

    def desk(self):
        return self.admin.call("admin/data")

    def test_policy_snapshot_stale_checkout_and_legacy(self):
        def publish(previous, terms):
            self.admin.call(
                "admin/publish-policy",
                previous=previous,
                confirmed="yes",
                seller="시험 판매자",
                registration="TEST",
                address="시험 주소",
                contact="help@example.invalid",
                privacy="시험 개인정보 문서",
                returns="시험 반품 조건",
                terms=terms,
            )

        old = self.a.call("policy")
        before = self.payload()
        q = self.a.call("quote", cart=before["cart"])
        publish(old["version"], "첫 조건")
        with self.assertRaisesRegex(ValueError, "409"):
            self.a.call("checkout", **before, review=q["review"])
        q = self.a.call("quote", cart=before["cart"])
        oid = self.a.call("checkout", **before, review=q["review"])["id"]
        version = self.a.call("order", id=oid)["order"]["policyVersion"]
        publish(version, "둘째 조건")
        self.assertEqual(self.a.call("policy", version=version)["terms"], "첫 조건")
        self.assertEqual(self.a.call("policy", version="local-1"), old)
        self.assertEqual(self.a.call("policy")["terms"], "둘째 조건")

    def test_batch_and_brand_specific_approval(self):
        self.admin.call("admin/sale-mode", mode="approved")

        def quote(brand):
            return self.a.call("quote", cart={"tablebox": 1}, storefront=brand)

        with self.assertRaises(ValueError):
            quote("onari")
        for sku in ("tomato", "rocket"):
            self.admin.call(
                "admin/farm-proof",
                id=sku,
                origin="시험산지",
                producer="시험농가",
                reference="TEST",
                verified=True,
            )
        state = self.desk()["reviews"]["tablebox"]["onari"]
        self.admin.call(
            "admin/sale-review",
            id="tablebox",
            brand="onari",
            stamp=state["stamp"],
            confirmed="yes",
            reference="시험 포장 대조",
        )
        self.assertTrue(
            all(
                p["origin"] == "시험산지"
                for p in quote("onari")["lines"][0]["contents"]
            )
        )
        with self.assertRaises(ValueError):
            quote("ersa")
        self.admin.call(
            "admin/note",
            id="rocket",
            batch="R-NEW",
            checked=20,
            selected=16,
            excluded="눌림",
        )
        with self.assertRaises(ValueError):
            quote("onari")
        self.assertIn(
            "루꼴라 산지·생산자 근거",
            self.desk()["reviews"]["tablebox"]["onari"]["reasons"],
        )

    def test_new_device_guest_rotates_access_and_owns_only_order(self):
        payload = self.payload(buyerEmail="owner@example.invalid", storefront="hecale")
        out = self.a.call("checkout", **payload)
        o = out["id"]
        self.a.call("inquiry", storefront="hecale", order=o, detail="이 주문 문의")
        self.b.call("recovery-request", kind="order", identity=o, storefront="ersa")
        self.assertEqual(self.desk()["recoveries"], [])
        self.b.call("recovery-request", kind="order", identity=o, storefront="hecale")
        row = self.desk()["recoveries"][0]
        self.assertEqual(row["contact"], "owner@example.invalid")
        grant = self.admin.call(
            "admin/recovery-issue",
            id=row["id"],
            confirmed="yes",
            reference="시험 구매 증빙",
        )
        cmd = dict(kind="order", identity=o, code=grant["secret"], storefront="hecale")
        self.b.call("recovery-redeem", **cmd)
        self.assertNotEqual(self.b.call("order", id=o)["lookup"], out["lookup"])
        self.assertEqual(len(self.b.call("inquiries", storefront="hecale")["rows"]), 1)
        with self.assertRaises(ValueError):
            self.a.call("order", id=o)
        with self.assertRaises(ValueError):
            self.a.call("lookup", id=o, lookup=out["lookup"])
        with self.assertRaises(ValueError):
            self.a.call("checkout", **payload)
        with self.assertRaises(ValueError):
            self.b.call("recovery-redeem", **cmd)

    def test_member_reset_and_named_staff_revocation(self):
        email = "member@example.invalid"
        self.a.call("auth", mode="join", email=email, password="initial-pass")
        member_order = self.a.call("checkout", **self.payload())["id"]
        self.a.call("inquiry", detail="회원 문의 내용")
        self.b.call(
            "recovery-request", kind="member", identity=email, storefront="ersa"
        )
        other = self.admin.call(
            "admin/recovery-issue",
            id=self.desk()["recoveries"][0]["id"],
            confirmed="yes",
            reference="시험 확인",
        )["secret"]
        self.b.call("recovery-request", kind="member", identity=email)
        row = next(r for r in self.desk()["recoveries"] if r["brand"] != "ersa")
        secret = self.admin.call(
            "admin/recovery-issue",
            id=row["id"],
            confirmed="yes",
            reference="메일 소유 확인",
        )["secret"]
        self.b.call(
            "recovery-redeem",
            kind="member",
            identity=email,
            password="updated-pass",
            code=secret,
        )
        self.assertFalse(self.a.call("catalog")["signed"])
        with self.assertRaises(ValueError):
            self.a.call("order", id=member_order)
        with self.assertRaises(ValueError):
            self.a.call(
                "recovery-redeem",
                kind="member",
                identity=email,
                password="another-pass",
                code=other,
                storefront="ersa",
            )
        self.b.call("auth", mode="login", email=email, password="updated-pass")
        self.assertEqual(len(self.b.call("inquiries")["rows"]), 1)
        person = self.admin.call(
            "admin/staff-create", name="시험 담당", role="operator"
        )
        self.b.call("auth", mode="operator", password=person["secret"])
        with self.assertRaises(ValueError):
            self.b.call("admin/staff-create", name="추가", role="operator")
        self.admin.call("admin/staff-revoke", id=self.desk()["staff"][0]["id"])
        with self.assertRaises(ValueError):
            self.b.call("admin/data")

    def test_packing_hold_scoped_release_and_evidence(self):
        oid = self.a.call("checkout", **self.payload(storefront="gounbat"))["id"]
        order = lambda: self.a.call("order", id=oid)["order"]
        with patch("fulfillment.now", return_value=order()["cutoffAt"]):
            group = self.desk()["cutoffs"][0]
            po = self.admin.call(
                "admin/issue-cutoff", cutoff=group["cutoff"], version=group["version"]
            )["po"]
        farm = self.farm()
        farm.call(
            "admin/ack-cutoff",
            po=po,
            version=farm.call("admin/farm")["batches"][0]["version"],
        )

        def cmd():
            o = order()
            return dict(
                id=oid,
                po=po,
                expectedHistory=len(o["history"]),
                expectedStatus=o["status"],
            )

        farm.call("admin/farm-hold", detail="포장 손상", **cmd())
        with self.assertRaises(ValueError):
            farm.call("admin/farm-dispatch", **cmd())
        with self.assertRaises(ValueError):
            self.admin.call("admin/action", action="advance", **cmd())
        self.admin.call("admin/resolve-hold", detail="자재 교체 확인", **cmd())
        farm.call("admin/farm-dispatch", **cmd())
        with self.assertRaises(ValueError):
            farm.call(
                "admin/farm-dispatch",
                tracking="0012345678",
                carrier="CJ대한통운",
                **cmd(),
            )
        farm.call(
            "admin/farm-dispatch",
            tracking="0012345678",
            carrier="CJ대한통운",
            handoff="시험 집하 근거",
            **cmd(),
        )
        self.assertEqual(order()["handoff"], "시험 집하 근거")
        self.assertEqual(
            farm.call("admin/farm")["batches"][0]["rows"][0]["carrier"],
            order()["carrier"],
        )
        self.assertEqual(len(self.desk()["notices"]), len(order()["history"]) - 1)

    def test_statement_notice_channel_retry(self):
        out = self.a.call("checkout", **self.payload())
        o = self.a.call("order", id=out["id"])["order"]
        self.admin.call(
            "admin/ledger",
            id=o["id"],
            deposit=o["total"] - 200,
            fee=100,
            freight=50,
            farmDue=2500,
            farmPaid=2000,
            reference="QA",
        )
        record = self.desk()["ledgers"][o["id"]]
        self.assertEqual((record["depositDiff"], record["farmDiff"]), (100, 500))
        r = self.desk()["notices"][0]
        self.admin.call(
            "admin/notice-state",
            id=r["id"],
            previous=r["state"],
            state="전달 실패",
            detail="시험 실패",
        )
        with self.assertRaises(ValueError):
            self.admin.call(
                "admin/notice-state",
                id=r["id"],
                previous=r["state"],
                state="전달 확인",
                detail="중복",
            )
        self.admin.call(
            "admin/notice-state",
            id=r["id"],
            previous="전달 실패",
            state="전달 확인",
            detail="수동 전달 확인",
        )
        self.admin.call("admin/reconcile", external="QA-123", status="결제완료")
        self.assertFalse(self.desk()["checks"][0]["same"])
        res = self.admin.call("admin/channel-try", external="QA-777", map="BAD", qty=1)
        self.assertIn("retry", res)
        self.assertEqual(len(self.desk()["checks"]), 2)

    def test_return_pickup_cost_and_recall_outcome(self):
        self.action = base.Flow.action.__get__(self)
        oid = self.a.call("checkout", **self.payload({"tomato": 2}))["id"]
        base.Flow.ship(self, oid)
        self.action(oid, "advance", expectedStatus="출고")
        order = self.a.call("order", id=oid)["order"]
        self.a.call(
            "customer-action",
            id=oid,
            action="claim",
            reason="품질 불량",
            itemReturn={"sku": "tomato", "qty": 1},
            expectedStatus=order["status"],
            expectedHistory=len(order["history"]),
        )
        data = dict(
            id=oid,
            index="0",
            revision="0",
            state="수거 완료",
            detail="시험 수거증",
            cost=3000,
            payer="판매자",
        )
        self.admin.call("admin/collection", **data)
        with self.assertRaises(ValueError):
            self.admin.call("admin/collection", **data)
        customer = self.a.call("order", id=oid)["order"]
        operator = self.desk()["orders"][0]
        self.assertEqual(customer["claims"], operator["claims"])
        self.assertEqual(operator["costs"]["returnFreight"], 3000)
        self.admin.call(
            "admin/recall",
            id="tomato",
            batch=order["lines"][0]["batch"],
            detail="시험 회수",
        )
        updated = self.a.call("order", id=oid)["order"]
        self.admin.call(
            "admin/recall-outcome",
            id=oid,
            expectedHistory=len(updated["history"]),
            state="회수 완료",
            detail="수거 확인",
        )
        self.assertEqual(
            self.a.call("order", id=oid)["order"]["recallOutcome"]["state"], "회수 완료"
        )

    def test_campaign_budget_and_pause(self):
        self.admin.call("admin/campaign", budget=1000, state="paused")
        with self.assertRaisesRegex(ValueError, "중단"):
            self.admin.call("admin/second-table")
        self.admin.call("admin/campaign", budget=1000, state="active")
        self.assertEqual(self.admin.call("admin/second-table")["prepared"], 0)
        self.assertEqual(self.desk()["campaign"], {"spent": 0, "reserved": 0})

    def test_healthcheck_changes_and_store_recovery(self):
        from healthcheck import check
        from contextlib import redirect_stdout
        import io

        state = Path(self.tmp.name) / "health.json"
        base_url = "http://127.0.0.1:" + str(self.s.server_port)
        output = io.StringIO()
        with redirect_stdout(output):
            self.assertTrue(check(base_url, state))
            with patch("healthcheck.urlopen", side_effect=TimeoutError):
                self.assertFalse(check(base_url, state))
                self.assertFalse(check(base_url, state))
            self.assertTrue(check(base_url, state))
        self.assertEqual(output.getvalue().count("실패"), 1)
        self.assertEqual(output.getvalue().count("정상"), 2)

    def test_restore_orders_inventory_and_credentials(self):
        out = self.a.call("checkout", **self.payload())
        oid = out["id"]
        with tempfile.TemporaryDirectory() as folder:
            directory = Path(folder)
            with self.s.store.tx() as c:
                row = self.s.store.get(c, "order", oid)
                row.update(delivered="2001-01-01T12:00:00+09:00", status="배송완료")
                self.s.store.put(c, "order", oid, row)
            copy_store(self.tmp.name, directory / "copy")
            copy_store(directory / "copy", directory / "restored", True)
            restored = CommerceAdapter(directory / "restored")
            self.assertNotEqual(restored.adminpass, self.s.store.adminpass)
            with restored.tx() as c:
                self.assertEqual(
                    restored.get(c, "order", oid)["total"],
                    self.a.call("order", id=oid)["order"]["total"],
                )
                self.assertEqual(
                    restored.cfg(c)["weeks"], self.desk()["config"]["weeks"]
                )
                self.assertEqual(restored.all(c, "session"), [])
                self.assertTrue(restored.get(c, "secret", "session-epoch"))
                self.assertEqual(restored.get(c, "order", oid)["phone"], "")
                self.assertTrue(self.a.call("order", id=oid)["order"]["phone"])
            replica = base.serve(0, directory / "restored")
            thread = threading.Thread(target=replica.serve_forever, daemon=True)
            thread.start()
            try:
                self.a.base = f"http://127.0.0.1:{replica.server_port}/api/"
                with self.assertRaisesRegex(ValueError, "403"):
                    self.a.call("order", id=oid)
                self.a.call("lookup", id=oid, lookup=out["lookup"])
                self.assertEqual(self.a.call("order", id=oid)["order"]["id"], oid)
            finally:
                replica.shutdown()
                thread.join()
                replica.server_close()
            with self.assertRaises(FileExistsError):
                copy_store(directory / "copy", directory / "restored", True)

    def test_expired_code_leaves_only_redacted_reference(self):
        self.a.call(
            "auth", mode="join", email="qa@example.invalid", password="initial-pass"
        )
        self.a.call("recovery-request", kind="member", identity="qa@example.invalid")
        with self.s.store.tx() as c:
            r = self.s.store.all(c, "recovery")[0]
            r["until"] = time.time() - 300
            self.s.store.put(c, "recovery", r["id"], r)
        desk = self.desk()
        self.assertEqual(desk["recoveries"], [])
        self.assertEqual(set(desk["expired"][0]), {"kind", "ref", "brand", "until"})

    def test_old_pending_offer_uses_original_component_fields(self):
        from fulfillment import brief, matches_offer

        line = {
            "id": "rocket",
            "name": "루꼴라",
            "price": 4990,
            "qty": 1,
            "contents": [
                {"id": "rocket", "count": 1, "weight": "50 g", "origin": "시험산지"}
            ],
        }
        offer = brief(line)
        offer["contents"] = [{"id": "rocket", "count": 1, "weight": "50 g"}]
        self.assertTrue(matches_offer(line, offer))
        offer["contents"][0]["count"] = 2
        self.assertFalse(matches_offer(line, offer))

    def test_product_metadata_all_shops_and_index_gate(self):
        from urllib.request import urlopen
        from html.parser import HTMLParser

        class Metadata(HTMLParser):
            def __init__(self):
                super().__init__()
                self.tags = {}

            def handle_starttag(self, tag, attrs):
                row = dict(attrs)
                if tag == "meta":
                    self.tags[row.get("name") or row.get("property")] = row.get(
                        "content"
                    )

        base_url = "http://127.0.0.1:" + str(self.s.server_port)
        items = self.a.call("catalog")["items"]
        self.assertEqual(len(items), 12)

        def metadata(url):
            with urlopen(base_url + url) as response:
                page = Metadata()
                page.feed(response.read().decode())
                return page.tags

        with patch.dict(
            "os.environ", MALL_PUBLIC_ORIGIN="https://shop.example.invalid"
        ):
            for brand in ("gounbat", "onari", "hecale", "ersa"):
                for p in items:
                    path = "/stores/" + brand + "/item/" + p["id"]
                    tags = metadata(path)
                    self.assertEqual(
                        tags["og:url"], "https://shop.example.invalid" + path
                    )
                    self.assertIn(p["name"], tags["og:title"])
                    self.assertTrue(
                        tags["og:image"].endswith(brand + "-" + p["id"] + "-620.webp")
                    )
                    self.assertEqual(tags["robots"], "noindex,nofollow")
            self.assertEqual(metadata("/admin")["robots"], "noindex,nofollow")
            self.admin.call(
                "admin/publish-policy",
                previous="local-1",
                confirmed="yes",
                seller="시험",
                registration="QA",
                contact="QA",
                address="QA",
                terms="QA",
                returns="QA",
                privacy="QA",
            )
            self.admin.call(
                "admin/farm-proof",
                id="basil",
                origin="시험",
                producer="시험",
                reference="QA",
                verified=True,
            )
            stamp = self.desk()["reviews"]["basil"]["ersa"]["stamp"]
            self.admin.call(
                "admin/sale-review",
                id="basil",
                brand="ersa",
                stamp=stamp,
                confirmed="yes",
                reference="QA",
            )
            self.admin.call("admin/sale-mode", mode="approved")
            self.assertEqual(
                metadata("/stores/ersa/item/basil")["robots"], "index,follow"
            )
            self.assertEqual(
                metadata("/stores/onari/item/basil")["robots"], "noindex,nofollow"
            )

    def test_healthy_repeat_boundaries(self):
        one = self.a.call("checkout", **self.payload())["id"]
        two = self.a.call("checkout", **self.payload())["id"]
        store = self.s.store
        today = datetime.now(KST)
        with store.tx() as c:
            first, repeat = [store.get(c, "order", k) for k in (one, two)]
            for days, discount, incident, profit, expected in [
                (60, 0, False, 1, 1),
                (61, 0, False, 1, 0),
                (60, 1, False, 1, 0),
                (60, 0, True, 1, 0),
                (60, 0, False, 0, 0),
            ]:
                for order, when in (
                    (first, today - timedelta(days=days)),
                    (repeat, today),
                ):
                    order.update(
                        delivered=when.isoformat(),
                        created=when.isoformat(),
                        incident=False,
                        benefit=0,
                        customer="QA",
                    )
                first["discount"] = 500
                repeat.update(discount=discount, incident=incident)
                for order in (first, repeat):
                    store.put(c, "order", order["id"], order)
                with patch.object(store, "profit", return_value=profit):
                    self.assertEqual(
                        next(
                            r["value"]
                            for r in metrics(store, c)
                            if r["name"] == "건강한 재구매 고객"
                        ),
                        expected,
                    )
