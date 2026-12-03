"""Exit 1 when the local order store is unavailable. Emit one alert per transition."""

import argparse
import json
import os
from pathlib import Path
import tempfile
from urllib.error import URLError
from urllib.request import Request, urlopen

from commerce import now


def check(base, state_path):
    try:
        req = Request(
            base.rstrip("/") + "/api/health",
            b"{}",
            {"Content-Type": "application/json"},
        )
        with urlopen(req, timeout=5) as response:
            up = response.status == 200 and json.load(response).get("ready") is True
    except (URLError, TimeoutError, OSError, ValueError):
        up = False
    path = Path(state_path)
    last = json.loads(path.read_text()).get("up") if path.is_file() else None
    if up != last:
        with tempfile.NamedTemporaryFile(mode="w", dir=path.parent, delete=False) as f:
            json.dump({"up": up, "changed": now()}, f)
            temp = f.name
        os.replace(temp, path)
        print("주문 저장소 정상" if up else "주문 저장소 응답 실패", flush=True)
    return up


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("base")
    parser.add_argument("state_file")
    args = parser.parse_args()
    raise SystemExit(0 if check(args.base, args.state_file) else 1)
