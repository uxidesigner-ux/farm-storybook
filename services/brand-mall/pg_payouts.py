"""KRW settlement cycles for the local virtual PG. All mutations use the caller's transaction."""
import hashlib
import json
from datetime import datetime, timedelta, timezone

KST = timezone(timedelta(hours=9))


def entry(c, side, event, brand, oid, amount):
    c.execute("INSERT INTO payout_entry(side,event,brand,oid,amount) VALUES(?,?,?,?,?)",
              (side, event, brand, oid, amount))


def merchant_change(c, order, event, previous, current):
    rate = order.get("paymentFeeBps")
    if rate is None:
        return
    def net(balance):
        return balance - (balance * rate + 5000) // 10000
    entry(c, "shop", event, order["brand"], order["id"], net(current) - net(previous))


def install(store, c):
    existing = c.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='payout_entry'").fetchone()
    if existing:
        return
    c.execute("""CREATE TABLE payout_entry(side TEXT, event TEXT, brand TEXT NOT NULL, oid TEXT NOT NULL,
                 amount INTEGER NOT NULL, cycle INTEGER, PRIMARY KEY(side,event))""")
    c.execute("CREATE INDEX payout_open ON payout_entry(brand,cycle,side)")
    c.execute("CREATE INDEX payout_order ON payout_entry(oid,side)")
    c.execute("""CREATE TABLE payout_cycle(id INTEGER PRIMARY KEY, brand TEXT NOT NULL, closed TEXT NOT NULL,
                 due TEXT NOT NULL, shop INTEGER NOT NULL, pg INTEGER NOT NULL, carry INTEGER NOT NULL,
                 token TEXT NOT NULL UNIQUE)""")
    c.execute("""CREATE TABLE payout_transfer(ref TEXT PRIMARY KEY, cycle INTEGER NOT NULL, amount INTEGER NOT NULL,
                 posted TEXT NOT NULL, reason TEXT NOT NULL)""")
    c.execute("CREATE INDEX payout_transfer_cycle ON payout_transfer(cycle)")
    c.execute("""CREATE TABLE payout_receipt(ref TEXT PRIMARY KEY, cycle INTEGER NOT NULL,
                 amount INTEGER NOT NULL, posted TEXT NOT NULL)""")
    c.execute("CREATE TABLE payout_prior(oid TEXT PRIMARY KEY, brand TEXT NOT NULL)")
    # Prior hand-entered statements may already represent a deposit. Exclude those orders at cutover.
    for order in store.all(c, "order"):
        if not order.get("virtualPayment"):
            continue
        if order.get("paymentFeeBps") is None or (store.get(c, "ledger", order["id"]) or {}).get("deposit", 0) > 0:
            c.execute("INSERT INTO payout_prior VALUES(?,?)", (order["id"], order["brand"]))
        if order.get("paymentFeeBps") is None:
            continue
        balance = order["total"]
        merchant_change(c, order, order["virtualPayment"]["approvalKey"], 0, balance)
        for r in order["refunds"]:
            merchant_change(c, order, r["transactionKey"], balance, balance - r["amount"])
            balance -= r["amount"]
    c.execute("""INSERT INTO payout_entry(side,event,brand,oid,amount)
                 SELECT 'pg',s.event,json_extract(p.value,'$.brand'),s.oid,s.deposit FROM pg_statement s
                 JOIN records p ON p.kind='virtual-pg' AND p.key=s.oid WHERE s.deposit IS NOT NULL""")


def references_match(row, brand):
    event, oid, _, payment, sequence, gross, provider, merchant = row
    pg, order = json.loads(provider), json.loads(merchant) if merchant else {}
    receipt = order.get("virtualPayment", {})
    tx = pg.get("transactions", [])
    if not 1 <= sequence <= len(tx) or len(tx) != 1 + len(order.get("refunds", [])):
        return False
    expected = (receipt.get("approvalKey"), order.get("total"))
    if sequence > 1:
        refund = order["refunds"][sequence - 2]
        expected = (refund.get("transactionKey"), -refund["amount"])
    current = tx[sequence - 1]
    return (order.get("id") == pg.get("order") == oid and order.get("brand") == pg.get("brand") == brand
            and pg.get("currency") == "KRW" and pg.get("feeBps") == order.get("paymentFeeBps")
            and receipt.get("paymentKey") == pg.get("paymentKey") == payment
            and receipt.get("approvalKey") == tx[0]["key"] and receipt.get("transactionKey") == tx[-1]["key"]
            and expected == (event, gross) and current["key"] == event and current["amount"] == abs(gross))


def preview(c, brand):
    rows = c.execute("""SELECT event,oid,amount FROM payout_entry WHERE brand=? AND side='shop'
                        AND cycle IS NULL AND oid NOT IN (SELECT oid FROM payout_prior) ORDER BY event""", (brand,)).fetchall()
    shop = {event: (oid, amount) for event, oid, amount in rows}
    # Re-read the issuing statement at close, rather than trusting an old preview.
    source = c.execute("""SELECT s.event,s.oid,s.deposit,s.payment,s.seq,s.gross,p.value,o.value FROM pg_statement s JOIN records p
              ON p.kind='virtual-pg' AND p.key=s.oid
              LEFT JOIN records o ON o.kind='order' AND o.key=s.oid
              WHERE json_extract(p.value,'$.brand')=? AND s.deposit IS NOT NULL
                AND s.oid NOT IN (SELECT oid FROM payout_prior)
                AND NOT EXISTS (SELECT 1 FROM payout_entry e WHERE e.side='pg' AND e.event=s.event AND e.cycle IS NOT NULL)
              ORDER BY s.event""", (brand,)).fetchall()
    issued = [row[:3] for row in source]
    attached = all(references_match(row, brand) for row in source)
    pg = {event: (oid, amount) for event, oid, amount in issued}
    indexed = c.execute("""SELECT event,oid,amount FROM payout_entry WHERE brand=? AND side='pg'
                    AND cycle IS NULL AND oid NOT IN (SELECT oid FROM payout_prior) ORDER BY event""", (brand,)).fetchall()
    last = c.execute("SELECT id,carry FROM payout_cycle WHERE brand=? ORDER BY id DESC LIMIT 1", (brand,)).fetchone()
    last_id, carry = last or (0, 0)
    shop_net = sum(amount for _, amount in shop.values()) + carry
    pg_net = sum(amount for _, amount in pg.values()) + carry
    digest = hashlib.sha256(json.dumps([brand, last_id, rows, issued, indexed]).encode()).hexdigest()
    return dict(token=digest, count=len(shop), matched=attached and shop == pg and issued == indexed, carryIn=carry,
                refunds=sum(min(0, amount) for _, amount in shop.values()),
                shop=max(0, shop_net), pg=max(0, pg_net), carryOut=min(0, shop_net))


def close(c, brand, token, stamp):
    past = c.execute("SELECT id FROM payout_cycle WHERE brand=? AND token=?", (brand, token)).fetchone()
    if past:
        return past[0]
    view = preview(c, brand)
    if view["token"] != token or not view["matched"] or not view["count"]:
        raise ValueError("마감할 거래와 PG 명세를 다시 확인해 주세요.")
    dt = datetime.fromisoformat(stamp).astimezone(KST)
    due = (dt + timedelta(days=1)).replace(hour=12, minute=0, second=0, microsecond=0)
    cycle = c.execute("""INSERT INTO payout_cycle(brand,closed,due,shop,pg,carry,token)
                         VALUES(?,?,?,?,?,?,?)""", (brand, stamp, due.isoformat(), view["shop"], view["pg"],
                                                   view["carryOut"], token)).lastrowid
    c.execute("""UPDATE payout_entry SET cycle=? WHERE brand=? AND cycle IS NULL
                 AND oid NOT IN (SELECT oid FROM payout_prior)""", (cycle, brand))
    return cycle


def transfer(c, cycle, amount, stamp, reason, ref):
    """Provider cash posting, independent of the operator's bank receipt import."""
    previous = c.execute("SELECT cycle,amount,reason FROM payout_transfer WHERE ref=?", (ref,)).fetchone()
    if previous:
        if previous != (cycle, amount, reason):
            raise ValueError("기존 입금 거래번호의 내용이 다릅니다.")
        return
    c.execute("INSERT INTO payout_transfer VALUES(?,?,?,?,?)", (ref, cycle, amount, stamp, reason))


def conflicted_cycles(c):
    affected = set()
    for seen, source in c.execute("""SELECT r.cycle,t.cycle FROM payout_receipt r
            LEFT JOIN payout_transfer t ON t.ref=r.ref
            WHERE t.ref IS NULL OR (r.cycle,r.amount,r.posted) != (t.cycle,t.amount,t.posted)"""):
        affected.add(seen)
        if source is not None:
            affected.add(source)
    return affected


def import_receipts(c):
    blocked = conflicted_cycles(c)
    missing = c.execute("""SELECT t.ref,t.cycle,t.amount,t.posted FROM payout_transfer t
             LEFT JOIN payout_receipt r ON r.ref=t.ref WHERE r.ref IS NULL""").fetchall()
    c.executemany("INSERT INTO payout_receipt VALUES(?,?,?,?)", (row for row in missing if row[1] not in blocked))


def process_due(c, stamp):
    blocked = conflicted_cycles(c)
    for cycle, amount in c.execute("""SELECT id,pg FROM payout_cycle WHERE due<=? AND pg>0
                    AND NOT EXISTS (SELECT 1 FROM payout_transfer WHERE cycle=payout_cycle.id)""", (stamp,)).fetchall():
        if cycle in blocked:
            continue
        transfer(c, cycle, amount, stamp, "정기 입금", "VPAY-" + str(cycle))
    import_receipts(c)


def transfer_revision(cycle, transfers):
    fields = [(r["ref"], r["amount"], r["posted"]) for r in transfers]
    return hashlib.sha256(json.dumps([cycle, fields]).encode()).hexdigest()


def ledger_rows(c, table):
    result = {}
    reason = ",reason" if table == "payout_transfer" else ""
    for ref, cid, amount, posted, *kind in c.execute(
            f"SELECT ref,cycle,amount,posted{reason} FROM {table} ORDER BY posted,rowid"):
        result.setdefault(cid, []).append(dict(ref=ref, amount=amount, posted=posted, reason=kind[0] if kind else ""))
    return result


def receipt_state(transfers, receipts):
    issued = {r["ref"]: (r["amount"], r["posted"]) for r in transfers}
    seen = {r["ref"]: (r["amount"], r["posted"]) for r in receipts}
    if any(issued.get(key) != value for key, value in seen.items()):
        return "입금 거래 불일치"
    return "" if issued == seen else "입금 명세 동기화 필요"


def rectify(c, brand, cycle, expected_gap, revision, stamp):
    row = c.execute("SELECT pg,due FROM payout_cycle WHERE id=? AND brand=?", (cycle, brand)).fetchone()
    if not row or stamp < row[1]:
        raise ValueError("입금 예정 시각이 지난 회차를 선택하세요.")
    entries = ledger_rows(c, "payout_transfer").get(cycle, [])
    receipts = ledger_rows(c, "payout_receipt").get(cycle, [])
    ref = "VADJ-" + revision
    if any(r["ref"] == ref for r in entries):
        return
    if cycle in conflicted_cycles(c) or receipt_state(entries, receipts) or revision != transfer_revision(cycle, entries):
        raise ValueError("입금 내역이 바뀌었습니다. 최신 거래를 확인해 주세요.")
    gap = row[0] - sum(r["amount"] for r in entries)
    if gap != expected_gap:
        raise ValueError("차액이 변경되었습니다. 입금 명세를 다시 확인해 주세요.")
    if gap:
        transfer(c, cycle, gap, stamp, "차액 입금" if gap > 0 else "초과 입금 회수", ref)
    import_receipts(c)


def report(c, brands, stamp):
    transfers = ledger_rows(c, "payout_transfer")
    receipts = ledger_rows(c, "payout_receipt")
    blocked = conflicted_cycles(c)
    result = {b: dict(next=preview(c, b), cycles=[], outstanding=0, pgOutstanding=0, prior=[]) for b in brands}
    for oid, brand, manual, rate, net in c.execute("""
            SELECT p.oid,p.brand,json_extract(l.value,'$.deposit'),json_extract(o.value,'$.paymentFeeBps'),
              (SELECT SUM(e.amount) FROM payout_entry e WHERE e.oid=p.oid AND side='shop')
            FROM payout_prior p LEFT JOIN records l ON l.kind='ledger' AND l.key=p.oid
            LEFT JOIN records o ON o.kind='order' AND o.key=p.oid ORDER BY p.oid"""):
        result[brand]["prior"].append(dict(order=oid, deposited=manual or 0,
                  outstanding=net-(manual or 0) if rate is not None and net is not None else None))
    for cid, brand, closed, due, shop, pg, carry in c.execute(
            "SELECT id,brand,closed,due,shop,pg,carry FROM payout_cycle ORDER BY id DESC"):
        account = result[brand]
        entries = transfers.get(cid, [])
        pg_cash = sum(row["amount"] for row in entries)
        seen = receipts.get(cid, [])
        cash = sum(r["amount"] for r in seen)
        outstanding = shop - cash
        late_at = datetime.fromisoformat(due) + timedelta(minutes=15)
        conflict = "입금 거래 불일치" if cid in blocked else receipt_state(entries, seen)
        if conflict:
            status = conflict
        elif outstanding == 0:
            status = "입금 완료" if shop else "상계 완료"
            if entries and datetime.fromisoformat(entries[-1]["posted"]) >= late_at:
                status = "지연 입금 완료"
            if len(entries) > 1:
                status = "차액 정산 완료 · 지연" if status == "지연 입금 완료" else "차액 정산 완료"
        elif entries:
            status = "과소 입금" if outstanding > 0 else "초과 입금"
        elif stamp < due:
            status = "입금 예정"
        elif datetime.fromisoformat(stamp) < late_at:
            status = "입금 처리 중"
        elif datetime.fromisoformat(stamp) < datetime.fromisoformat(due) + timedelta(days=1):
            status = "입금 지연"
        else:
            status = "입금 누락 확인"
        account["outstanding"] += outstanding
        account["pgOutstanding"] += pg - pg_cash
        account["cycles"].append(dict(id=cid, closed=closed, due=due, shop=shop, pg=pg, cash=cash,
                                      pgCash=pg_cash, outstanding=outstanding, pgOutstanding=pg-pg_cash,
                                      carry=carry, status=status, transfers=entries, receipts=seen,
                                      revision=transfer_revision(cid, entries)))
    return result
