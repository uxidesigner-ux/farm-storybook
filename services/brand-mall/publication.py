"""Published terms and batch-specific product review for the shared seller."""

import hashlib
import json
from functools import lru_cache
from pathlib import Path
from datetime import datetime, timezone

from catalog import COMPONENTS, THEMES

PREVIEW = {
    "version": "local-1",
    "seller": "",
    "contact": "",
    "address": "",
    "registration": "",
    "terms": "이 상점은 모의 주문을 제공합니다. 결제 화면의 상품·수량·배송비·예상 출고일을 확인해 주세요. 품절 시 대체 구성을 선택하거나 전체 취소를 요청할 수 있습니다.",
    "returns": "출고 전에는 주문 상세에서 취소를 요청할 수 있습니다. 배송 완료 후에는 반품할 품목과 수량을 선택하세요. 품질 불량·오배송·누락은 주문 상세에서 문의할 수 있습니다.",
    "privacy": "주문 처리에 필요한 수령인·연락처·주소를 이 기기의 운영 서버에 저장합니다. 농가는 발주받은 주문을 포장하는 동안 수령 정보를 확인합니다. 개인정보에 관한 문의는 이용 안내에서 접수해 주세요.",
}


def current_terms(store, c):
    version = store.cfg(c).get("termsVersion")
    return store.get(c, "policy", version) if version else PREVIEW


def publish(store, c, d):
    current = current_terms(store, c)
    if d.get("previous") != current["version"]:
        raise ValueError("정책이 변경되었습니다. 최신 내용을 확인해 주세요.")
    fields = {k: str(d.get(k, "")).strip() for k in PREVIEW if k != "version"}
    if not all(0 < len(v) <= 8000 for v in fields.values()):
        raise ValueError("판매자 정보와 세 문서의 승인 원문을 모두 입력해 주세요.")
    if d.get("confirmed") != "yes":
        raise ValueError("게시할 판매자 정보와 문서를 확인해 주세요.")
    version = hashlib.sha256(json.dumps(fields, sort_keys=True).encode()).hexdigest()[
        :20
    ]
    policy = dict(fields, version=version)
    store.put(c, "policy", version, policy)
    cfg = store.cfg(c)
    cfg["termsVersion"] = version
    store.put(c, "cfg", "store", cfg)


@lru_cache(maxsize=512)
def asset_digest(path, modified, size):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def review(store, c, cfg, sku, brand=None):
    """A changed ingredient, proof, packaging or batch invalidates this approval."""
    reasons, material = [], []
    brand = brand or cfg["theme"]
    assets = Path(__file__).parent / "static" / "assets"
    for pattern in (
        "pack-{}-{}-620.webp",
        "story-{}-{}-raw-1200.webp",
        "story-{}-{}-dish-1200.webp",
    ):
        asset = assets / pattern.format(brand, sku["id"])
        if asset.is_file():
            stat = asset.stat()
            material.append(asset_digest(asset, stat.st_mtime_ns, stat.st_size))
        else:
            reasons.append("판매 사진 누락 · " + asset.name)
    ids = list(dict.fromkeys([sku["id"], *(COMPONENTS[k] for k in sku["parts"])]))
    for ident in ids:
        item = sku if ident == sku["id"] else store.get(c, "sku", ident)
        batch = cfg["notesBySku"][ident]["batch"]
        proof = store.get(c, "evidence", ident) or {}
        if ident in COMPONENTS.values() and not (
            item.get("verified")
            and item.get("origin")
            and item.get("producer")
            and proof.get("reference")
            and proof.get("batch") == batch
        ):
            reasons.append(item["name"] + " 산지·생산자 근거")
        if item.get("paused") or item.get("archived"):
            reasons.append(item["name"] + " 판매 중단")
        material.append(
            [
                cfg["notesBySku"][ident],
                proof,
                {
                    k: item.get(k)
                    for k in (
                        "id",
                        "name",
                        "weight",
                        "grams",
                        "tolerance",
                        "price",
                        "parts",
                        "photo",
                        "criterion",
                        "serve",
                        "storage",
                        "origin",
                        "producer",
                        "farmStory",
                        "verified",
                    )
                },
            ]
        )
    stamp = hashlib.sha256(json.dumps(material, sort_keys=True).encode()).hexdigest()
    approval = (
        store.get(c, "sale-review", (brand or cfg["theme"]) + ":" + sku["id"]) or {}
    )
    if approval.get("stamp") != stamp:
        reasons.append("현재 구성의 실물·포장·라벨 검수")
    return {"ready": not reasons, "reasons": reasons, "stamp": stamp}


def approve(store, c, d):
    sku = store.get(c, "sku", d.get("id", ""))
    if not sku or sku.get("archived"):
        raise ValueError("현재 판매 상품을 선택해 주세요.")
    brand = d.get("brand")
    if brand not in THEMES:
        raise ValueError("검수 대상 브랜드를 선택해 주세요.")
    state = review(store, c, store.cfg(c), sku, brand)
    if d.get("stamp") != state["stamp"]:
        raise ValueError(
            "구성 또는 배치가 바뀌었습니다. 검수 내용을 다시 확인해 주세요."
        )
    if any(reason != "현재 구성의 실물·포장·라벨 검수" for reason in state["reasons"]):
        raise ValueError("구성 원물의 산지 근거와 판매 상태를 먼저 확인해 주세요.")
    reference = str(d.get("reference", "")).strip()
    if not reference or len(reference) > 500 or d.get("confirmed") != "yes":
        raise ValueError("실물·사진·라벨 대조 기록을 입력하고 확인해 주세요.")
    store.put(
        c,
        "sale-review",
        brand + ":" + sku["id"],
        {
            "stamp": state["stamp"],
            "reference": reference,
            "time": datetime.now(timezone.utc).isoformat(),
        },
    )
