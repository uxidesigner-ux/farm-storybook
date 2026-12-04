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


commerce.datetime = TestDateTime
server = serve(0, folder, deliver_pg="--hold-webhooks" not in sys.argv[2:])
print("http://127.0.0.1:" + str(server.server_port), flush=True)
server.serve_forever()
