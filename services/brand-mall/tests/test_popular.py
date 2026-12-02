import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from commerce import CommerceAdapter
from server import dispatch


class PopularCatalog(unittest.TestCase):
    def test_recent_kept_units_per_storefront(self):
        with tempfile.TemporaryDirectory() as folder:
            store = CommerceAdapter(folder)
            with store.tx() as c:
                # Start with an actual checkout on a non-default storefront.
                cart = {"basil": 1}
                checkout = dict(
                    storefront="onari",
                    cart=cart,
                    expected=store.quote(c, cart)["total"],
                    attempt="popular-test",
                    agree=True,
                    name="시험 고객",
                    method="mock",
                    phone="01000000000",
                    zip="04524",
                    address="시험로 10",
                )
                receipt = dispatch(store, c, "checkout", checkout, "guest")
                purchase = store.get(c, "order", receipt["id"])
                end = datetime.fromisoformat(purchase["created"])
                start = end - timedelta(days=30)

                def add(key, cart, **fields):
                    lines = [
                        dict(id=sku, name=sku, qty=qty) for sku, qty in cart.items()
                    ]
                    order = dict(purchase, id=key, brand="gounbat", lines=lines)
                    order.update(fields)
                    store.put(c, "order", key, order)

                add(
                    "first", {"rocket": 2, "basil": 4, "tablebox": 1},
                    status="배송완료", shipped=end.isoformat(),
                    returned={"basil": 1, "tablebox": 1},
                    refunds=[dict(kind="상품 반품", amount=2980, units={"basil": 1})],
                )
                # Equal totals arrive in reverse SKU order, across multiple orders.
                add(
                    "second", {"rocket": 1, "kale": 3},
                    created=start.astimezone(timezone.utc).isoformat(),
                )
                add("old", {"tomato": 4}, created=(start - timedelta(seconds=1)).isoformat())
                add("future", {"tomato": 4}, created=(end + timedelta(seconds=1)).isoformat())
                add("marketplace", {"tomato": 4}, channel="smart")
                add("unknown-brand", {"tomato": 4}, brand="former-store")
                for status in ("결제대기", "환불완료", "이전 상태"):
                    add(status, {"tomato": 4}, status=status)
                add("bad-date", {"tomato": 4}, created="unparseable")
                add("no-offset", {"tomato": 4}, created=end.replace(tzinfo=None).isoformat())
                for missing in ("status", "created"):
                    legacy = dict(purchase, id=missing, brand="ersa")
                    del legacy[missing]
                    del legacy["cutoffAt"]
                    store.put(c, "order", missing, legacy)
                add(
                    "unknown-units", {"tomato": 4}, shipped=end.isoformat(),
                    refunds=[dict(time=end.isoformat(), amount=1000)],
                )
                celery = store.get(c, "sku", "celery")
                store.put(c, "sku", "celery", dict(celery, archived=True))
                add("old-assortment", {"celery": 4, "mandarin": 4})

            store = CommerceAdapter(folder)
            expected = {
                "gounbat": ["kale", "rocket", "basil"],
                "onari": ["basil"],
                "hecale": [],
                "ersa": [],
            }
            with store.tx() as c, patch("commerce.datetime", wraps=datetime) as clock:
                clock.now.return_value = end
                for brand, ranking in expected.items():
                    with self.subTest(brand=brand):
                        catalog = dispatch(
                            store, c, "catalog", {"storefront": brand}, "guest"
                        )
                        self.assertEqual(catalog["popularByBrand"], expected)
                        theme = catalog["config"]["theme"]
                        self.assertEqual(theme, brand)
                        self.assertEqual(catalog["popularByBrand"][theme], ranking)
