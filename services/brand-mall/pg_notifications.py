"""Durable notifications and deposit statement issued by the loopback virtual PG."""

import hashlib
import hmac
import http.client
import json
import logging
import secrets
import sqlite3
import time

import pg_payouts

PATH = "/api/virtual-pg/webhook"
RECOVERY_DELAY = 30


def install(store, c):
    # Individual DDL statements preserve the surrounding SQLite transaction.
    c.execute("""CREATE TABLE IF NOT EXISTS pg_statement (
        event TEXT PRIMARY KEY, oid TEXT NOT NULL, payment TEXT NOT NULL, seq INTEGER NOT NULL,
        gross INTEGER NOT NULL, fee INTEGER, deposit INTEGER, created REAL NOT NULL,
        UNIQUE(oid, seq))""")
    c.execute("CREATE TABLE IF NOT EXISTS pg_outbox (event TEXT PRIMARY KEY, due REAL NOT NULL)")
    c.execute("CREATE INDEX IF NOT EXISTS pg_due ON pg_outbox(due)")
    c.execute("""CREATE TABLE IF NOT EXISTS pg_inbox (
        event TEXT PRIMARY KEY, source TEXT NOT NULL, received REAL NOT NULL, duplicates INTEGER NOT NULL)""")
    if not store.get(c, "secret", "pg-webhook"):
        store.put(c, "secret", "pg-webhook", secrets.token_hex(32))


def issue(c, pg, gross):
    """A statement line is a signed change in the provider's expected transfer."""
    bps = pg.get("feeBps")
    fee = deposit = None
    if bps is not None:
        after = (pg["balance"] * bps + 5000) // 10000
        before = ((pg["balance"] - gross) * bps + 5000) // 10000
        fee = after - before
        deposit = gross - fee
    key = pg["transactions"][-1]["key"]
    stamp = time.time()
    c.execute("INSERT INTO pg_statement VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
              (key, pg["order"], pg["paymentKey"], len(pg["transactions"]), gross, fee, deposit, stamp))
    c.execute("INSERT INTO pg_outbox VALUES (?, ?)", (key, stamp))
    if deposit is not None:
        pg_payouts.entry(c, "pg", key, pg["brand"], pg["order"], deposit)


def signature(secret, body):
    return hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()


def receive(c, data):
    event = data.get("transactionKey")
    if not all(isinstance(data.get(key), str) for key in ("orderId", "paymentKey", "transactionKey")):
        raise ValueError("가상 PG 거래 식별자를 확인해 주세요.")
    row = c.execute("SELECT oid, payment FROM pg_statement WHERE event=?", (event,)).fetchone()
    if not row or row != (data.get("orderId"), data.get("paymentKey")):
        raise ValueError("가상 PG 거래 기록이 일치하지 않습니다.")
    created = c.execute("INSERT OR IGNORE INTO pg_inbox VALUES (?, 'webhook', ?, 0)", (event, time.time())).rowcount
    if not created:
        c.execute("UPDATE pg_inbox SET duplicates=duplicates+1 WHERE event=?", (event,))
    return {"duplicate": not created}


def reconcile(c, cutoff, oid=None):
    # Recover from the provider statement even if no outbox entry survived.
    sql = """INSERT INTO pg_inbox(event, source, received, duplicates)
             SELECT s.event, 'statement', ?, 0 FROM pg_statement s
             LEFT JOIN pg_inbox i ON i.event=s.event WHERE i.event IS NULL AND s.created<=?"""
    args = [time.time(), cutoff]
    if oid is not None:
        sql += " AND s.oid=?"
        args.append(oid)
    count = c.execute(sql, args).rowcount
    # A durable receipt also settles a sender that never got its HTTP response.
    clear = """DELETE FROM pg_outbox WHERE event IN (
                 SELECT s.event FROM pg_statement s JOIN pg_inbox i ON i.event=s.event WHERE s.created<=?"""
    scope = [cutoff]
    if oid is not None:
        clear += " AND s.oid=?"
        scope.append(oid)
    c.execute(clear + ")", scope)
    return count


def notifications(c):
    result = {}
    rows = c.execute("""SELECT s.oid,s.payment,s.event,s.seq,s.gross,s.fee,s.deposit,i.source,COALESCE(i.duplicates,0)
                        FROM pg_statement s LEFT JOIN pg_inbox i ON i.event=s.event ORDER BY s.oid,s.seq""")
    for oid, payment, event, seq, gross, fee, deposit, source, duplicates in rows:
        result.setdefault(oid, []).append(dict(paymentKey=payment, event=event, sequence=seq, gross=gross, fee=fee, deposit=deposit,
                                              source=source, duplicates=duplicates))
    return result


def send(port, secret, data):
    body = json.dumps(data, separators=(",", ":")).encode()
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=2)
    try:
        conn.request("POST", PATH, body, {"Content-Type": "application/json", "X-Virtual-PG-Signature": signature(secret, body)})
        response = conn.getresponse()
        response.read()
        return response.status == 200
    finally:
        conn.close()


def dispatch_due(store, port, stop):
    stamp = time.time()
    with store.tx() as c:
        rows = c.execute("""SELECT s.oid,s.payment,s.event FROM pg_outbox q JOIN pg_statement s ON s.event=q.event
                            WHERE q.due<=? ORDER BY q.due LIMIT 32""", (stamp,)).fetchall()
        secret = store.get(c, "secret", "pg-webhook")
    for oid, payment, event in rows:
        if stop.is_set():
            return
        try:
            sent = send(port, secret, dict(orderId=oid, paymentKey=payment, transactionKey=event))
        except (OSError, http.client.HTTPException):
            sent = False
        with store.tx() as c:
            if sent:
                c.execute("DELETE FROM pg_outbox WHERE event=?", (event,))
            else:
                c.execute("UPDATE pg_outbox SET due=? WHERE event=?", (time.time() + 5, event))


def worker(store, port, stop, clock):
    next_scan = 0
    while not stop.wait(1):
        try:
            dispatch_due(store, port, stop)
            if time.monotonic() >= next_scan:
                with store.tx() as c:
                    reconcile(c, time.time() - RECOVERY_DELAY)
                    pg_payouts.process_due(c, clock())
                next_scan = time.monotonic() + 10
        except (OSError, sqlite3.Error, RuntimeError):
            logging.exception("가상 PG 알림 처리 지연")
