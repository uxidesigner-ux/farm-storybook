"""Confirm, cancel and independently read a Toss test payment for an isolated QA order."""

import argparse
import base64
import json
import os
import re
import sys
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import quote
from urllib.request import HTTPRedirectHandler, Request, build_opener

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from commerce import CommerceAdapter


def check(ok, message):
    if not ok:
        raise ValueError(message)


def credentials(brand):
    def setting(name):
        return os.environ.get("TOSS_TEST_" + name + "_" + brand.upper()) or os.environ.get("TOSS_TEST_" + name, "")

    secret, mid = setting("SECRET_KEY"), setting("MID")
    check(secret.startswith("test_sk_") and mid, "테스트 API 개별 연동 시크릿 키와 MID가 필요합니다.")
    return secret, mid


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def toss(secret, path, payload=None, request_id=None):
    headers = {"Authorization": "Basic " + base64.b64encode((secret + ":").encode()).decode()}
    body = None
    if payload is not None:
        body = json.dumps(payload).encode()
        headers.update({"Content-Type": "application/json", "Idempotency-Key": request_id})
    req = Request("https://api.tosspayments.com/v1/payments/" + path, data=body, headers=headers)
    try:
        with build_opener(NoRedirect()).open(req, timeout=35) as response:
            return json.load(response)
    except HTTPError as err:
        try:
            code = json.load(err)["code"]
        except (KeyError, ValueError):
            code = "HTTP_ERROR"
        raise ValueError(f"토스페이먼츠 HTTP {err.code} ({code})") from None


def refund_reason(oid, index):
    return f"브랜드몰 검수 환불 {oid}-{index}"


def verify_directory(folder):
    db, marker = folder / "store.sqlite", folder / "pg-audit"
    check(folder.resolve() == folder and db.is_file() and not db.is_symlink()
          and marker.is_file() and not marker.is_symlink(), "PG 검수 전용 주문 저장소가 필요합니다.")
    stat = db.stat()
    identity = json.loads(marker.read_text())
    check(identity == dict(folder=str(folder), dev=str(stat.st_dev), ino=str(stat.st_ino))
          and stat.st_nlink == 1, "검수 DB 식별 정보 불일치")


def snapshot(payment, order, mid):
    check(payment.get("mId") == mid and payment.get("orderId") == order["id"], "가맹점 또는 주문번호 불일치")
    check(payment.get("currency") == "KRW" and payment.get("totalAmount") == order["total"], "승인 통화 또는 금액 불일치")
    key, last = payment.get("paymentKey"), payment.get("lastTransactionKey")
    check(isinstance(key, str) and key and isinstance(last, str) and last, "PG 결제번호 또는 거래번호 누락")
    saved = order.get("pgSandbox", {})
    check(not saved or saved["paymentKey"] == key, "기존 PG 결제번호 불일치")
    cancels = payment.get("cancels") or []
    amounts, refs = [], []
    for index, row in enumerate(cancels, 1):
        check(row.get("cancelReason") == refund_reason(order["id"], index), "다른 환불 요청의 PG 기록입니다.")
        ref, amount = row.get("transactionKey"), row.get("cancelAmount")
        check(row.get("cancelStatus") == "DONE" and isinstance(ref, str) and ref and ref not in refs
              and type(amount) is int and amount > 0, "취소 기록이 미완료이거나 중복되었습니다.")
        refs.append(ref)
        amounts.append(amount)
    balance = order["total"] - sum(amounts)
    status = "DONE" if not amounts else "CANCELED" if balance == 0 else "PARTIAL_CANCELED"
    check(0 <= balance == payment.get("balanceAmount") and status == payment.get("status"), "PG 환불액·잔액·상태 불일치")
    check(not refs or last == refs[-1], "최근 취소 거래번호 불일치")
    previous = saved.get("cancelKeys", [])
    check(refs[:len(previous)] == previous and amounts[:len(previous)] == saved.get("amounts", []),
          "이미 대조한 환불의 거래번호 또는 금액이 변경되었습니다.")
    approval = saved.get("approvalKey") or (last if not refs else None)
    check(approval and (refs or last == approval) and approval not in refs, "승인 거래번호 불일치")
    return dict(paymentKey=key, approvalKey=approval, transactionKey=last,
                amounts=amounts, cancelKeys=refs, balance=balance, status=status)


def run(folder, oid, action):
    verify_directory(folder)
    check(re.fullmatch(r"GB-[0-9A-F]{10}", oid), "주문번호 형식 오류")
    store = CommerceAdapter(folder)
    with store.tx() as c:
        order = store.get(c, "order", oid)
    check(order and order.get("paymentRef") == "LOCAL-" + oid, "검수용 브랜드 주문이 아닙니다.")
    secret, mid = credentials(order["brand"])
    expected = [r["amount"] for r in order["refunds"]]
    if action == "confirm":
        auth = json.load(sys.stdin)
        check(not expected and auth.get("orderId") == oid and auth.get("amount") == order["total"]
              and isinstance(auth.get("paymentKey"), str) and auth["paymentKey"], "결제창 인증 요청과 주문서 불일치")
        if not order.get("pgSandbox"):
            toss(secret, "confirm", {k: auth[k] for k in ("orderId", "amount", "paymentKey")}, "qa-approve-" + oid)
    def read():
        return snapshot(toss(secret, "orders/" + quote(oid, safe="")), order, mid)

    pg = read()
    if action == "confirm":
        check(pg["paymentKey"] == auth["paymentKey"], "결제창과 조회된 결제번호 불일치")
    approval_file = folder / ("approval-" + oid + ".json")
    proof = dict(merchant=mid, order=oid, amount=order["total"], payment=pg["paymentKey"], approval=pg["approvalKey"])
    if action == "confirm" and not approval_file.exists():
        fd = os.open(approval_file, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w") as fh:
            json.dump(proof, fh)
    check(approval_file.is_file() and json.loads(approval_file.read_text()) == proof, "최초 PG 승인 조회 기록 불일치")
    if action == "refund":
        saved = order.get("pgSandbox")
        check(saved and expected, "먼저 승인 대조와 상점 환불 처리를 완료하세요.")
        while len(pg["amounts"]) < len(expected):
            n = len(pg["amounts"])
            amount = expected[n]
            check(pg["amounts"] == expected[:n] and 0 < amount <= pg["balance"], "이전 환불 또는 취소 가능 금액 불일치")
            toss(secret, quote(pg["paymentKey"], safe="") + "/cancel", {
                "cancelAmount": amount, "cancelReason": refund_reason(oid, n + 1),
                "refundableAmount": pg["balance"],
            }, f"qa-cancel-{oid}-{n + 1}")
            pg = read()
            check(pg["amounts"] == expected[:n + 1], "요청한 취소 거래가 재조회되지 않았습니다.")
    check(pg["amounts"] == expected, "PG 환불 건별 금액과 상점 원장이 다릅니다.")
    with store.tx() as c:
        current = store.get(c, "order", oid)
        check(current == order, "대조 중 주문이 변경되었습니다. 조회부터 다시 실행하세요.")
        if action == "read":
            check(pg == current.get("pgSandbox"), "결제사 재조회 결과가 저장된 대조 기록과 다릅니다.")
        else:
            current["pgSandbox"] = pg
            store.put(c, "order", oid, current)
    print(json.dumps(pg))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    parser.add_argument("order")
    parser.add_argument("action", choices=("confirm", "refund", "read"))
    args = parser.parse_args()
    try:
        run(args.folder, args.order, args.action)
    except (ValueError, OSError) as err:
        sys.exit(str(err))
