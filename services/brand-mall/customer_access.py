"""Assisted recovery. Only staff see the verified destination and one-time code."""

import hmac
import json
import secrets
import time

from commerce import digest, field, password, require, token


def request(store, c, data, brand):
    kind = field(data, "kind")
    require(kind in ("order", "member"), "복구 방법을 선택해 주세요.")
    identity = field(data, "identity")
    if kind == "order":
        identity = identity.upper()
        order = store.get(c, "order", identity)
        contact = (
            order.get("buyerEmail")
            if order and not order.get("member") and order["brand"] == brand
            else ""
        )
    else:
        identity = identity.lower()
        contact = identity if store.get(c, "member", digest(identity)) else ""
    if contact:
        pending(store, c)
        key = digest("|".join((brand, kind, identity)))
        old = store.get(c, "recovery", key)
        if not old or old["until"] <= time.time():
            store.put(
                c,
                "recovery",
                key,
                dict(
                    id=key,
                    kind=kind,
                    brand=brand,
                    identity=identity,
                    contact=contact,
                    until=time.time() + 900,
                    state="접수",
                ),
            )
    return {"ok": True}


def issue(store, c, data):
    row = store.get(c, "recovery", field(data, "id"))
    require(
        row and row["state"] == "접수" and row["until"] > time.time(),
        "접수가 만료되었거나 이미 발급했습니다.",
    )
    require(
        data.get("confirmed") == "yes" and field(data, "reference"),
        "구매자 또는 계정 소유를 확인한 근거를 입력하세요.",
    )
    code = secrets.token_urlsafe(18)
    pending(store, c)
    row.update(
        state="발급",
        reference=field(data, "reference"),
        proof=digest(code),
        until=min(time.time() + 600, row["until"]),
    )
    store.put(c, "recovery", row["id"], row)
    return {"secret": code, "destination": row["contact"]}


def redeem(store, c, data, sid, brand):
    kind = field(data, "kind")
    require(kind in ("order", "member"), "복구 방법을 확인해 주세요.")
    identity = field(data, "identity")
    identity = identity.upper() if kind == "order" else identity.lower()
    key = digest("|".join((brand, kind, identity)))
    row = store.get(c, "recovery", key)
    require(
        row
        and row["state"] == "발급"
        and row["until"] > time.time()
        and hmac.compare_digest(row["proof"], digest(field(data, "code"))),
        "확인 코드 또는 유효시간을 확인해 주세요.",
    )
    session = store.session(c, sid)
    if kind == "order":
        order = store.get(c, "order", identity)
        require(
            order and order.get("buyerEmail") == row["contact"],
            "주문 연락처를 확인할 수 없습니다.",
        )
        order.update(accessReset=True, lookupVersion=token())
        store.put(c, "order", identity, order)
        for session_id, value in c.execute(
            "select key,value from records where kind='session'"
        ).fetchall():
            other = json.loads(value)
            if identity in other.get("grants", []):
                other["grants"].remove(identity)
                store.put(c, "session", session_id, other)
        session["grants"] = list(dict.fromkeys(session.get("grants", []) + [identity]))
        store.put(c, "session", sid, session)
    else:
        pw = field(data, "password")
        require(len(pw) >= 8, "새 비밀번호를 8자 이상 입력해 주세요.")
        member = digest(identity)
        salt = token()
        store.put(c, "member", member, dict(salt=salt, hash=password(pw, salt)))
        c.execute(
            "delete from records where kind='recovery' and json_extract(value,'$.kind')='member' and json_extract(value,'$.identity')=?",
            (identity,),
        )
        for session_id, value in c.execute(
            "select key,value from records where kind='session'"
        ).fetchall():
            existing = json.loads(value)
            if existing.get("member") == member:
                existing.pop("member")
                store.put(c, "session", session_id, existing)
    c.execute("delete from records where kind='recovery' and key=?", (key,))
    return {"ok": True}


def pending(store, c):
    cutoff = time.time()
    for row in store.all(c, "recovery"):
        if row["until"] <= cutoff:
            store.put(
                c,
                "recovery-expired",
                token(),
                dict(
                    brand=row["brand"],
                    kind=row["kind"],
                    ref=row["id"][:12],
                    until=row["until"],
                ),
            )
    c.execute(
        "delete from records where kind='recovery' and json_extract(value,'$.until') <= ?",
        (cutoff,),
    )
    c.execute(
        "delete from records where kind='recovery-expired' and json_extract(value,'$.until') < ?",
        (cutoff - 30 * 86400,),
    )
    return [
        {k: v for k, v in r.items() if k != "proof"} for r in store.all(c, "recovery")
    ]
