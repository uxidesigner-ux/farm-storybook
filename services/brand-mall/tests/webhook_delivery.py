"""Control only a marked, disposable browser fixture's outgoing PG notifications."""
import sqlite3
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import json
import pg_notifications as pg

folder, base, oid, *actions = sys.argv[1:]
root = Path(folder).resolve(strict=True)
if not root.name.startswith("brand-pg-") or (root / "webhook-qa").read_text() != base:
    sys.exit("검수 서버 식별 정보 불일치")
port = int(base.removeprefix("http://127.0.0.1:"))
with sqlite3.connect((root / "store.sqlite").as_uri() + "?mode=rw", uri=True) as c:
    secret = json.loads(c.execute("SELECT value FROM records WHERE kind='secret' AND key='pg-webhook'").fetchone()[0])
    for sequence in actions:
        if sequence == "drop":
            c.execute("DELETE FROM pg_outbox WHERE event IN (SELECT event FROM pg_statement WHERE oid=?)", (oid,))
        else:
            event, payment = c.execute("SELECT event,payment FROM pg_statement WHERE oid=? AND seq=?", (oid, int(sequence))).fetchone()
            if not pg.send(port, secret, dict(orderId=oid, paymentKey=payment, transactionKey=event)):
                sys.exit("웹훅 전송 실패")
