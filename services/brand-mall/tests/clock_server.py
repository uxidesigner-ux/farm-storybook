"""Isolated browser fixture. Only the QA process reads this file-backed clock."""

import sys
from datetime import datetime, date, timedelta, time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import commerce
from server import serve

folder = Path(sys.argv[1])
monday = date.today() - timedelta(days=date.today().weekday())


class TestDateTime(datetime):
    @classmethod
    def now(cls, tz=None):
        day, _, hour = (folder / "time").read_text().strip().rpartition("|")
        clock = time.fromisoformat(hour)
        value = datetime.combine(
            monday + timedelta(days=int(day or 0)), clock, tzinfo=commerce.KST
        )
        return value.astimezone(tz) if tz else value.replace(tzinfo=None)


if "--payout-faults" in sys.argv[2:]:
    import pg_payouts
    post = pg_payouts.transfer

    def simulated_post(c, cycle, amount, stamp, reason, ref):
        mode = (folder / "payout-mode").read_text().strip()
        if reason == "정기 입금":
            if mode in ("delayed", "missing"):
                return
            amount += {"short": -100, "excess": 100, "normal": 0}[mode]
        post(c, cycle, amount, stamp, reason, ref)
    pg_payouts.transfer = simulated_post

commerce.datetime = TestDateTime
server = serve(0, folder, deliver_pg="--hold-webhooks" not in sys.argv[2:])
print("http://127.0.0.1:" + str(server.server_port), flush=True)
server.serve_forever()
