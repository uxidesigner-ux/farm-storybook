#!/usr/bin/env python3
"""Open this copy's local store and optionally redeem a one-use staff entrance."""
import argparse, hashlib, json, secrets, subprocess, sys, time, webbrowser
from pathlib import Path
from urllib.request import Request, urlopen
from commerce import CommerceAdapter, StorageUnavailable, digest, token


def active(base, instance):
    try:
        rq = Request(
            base + "/api/instance",
            data=b"{}",
            headers={"Content-Type": "application/json"},
        )
        with urlopen(rq, timeout=0.7) as res:
            return json.load(res)["instance"] == instance
    except (OSError, ValueError, KeyError):
        return False


def launch(role):
    root = Path(__file__).resolve().parent
    folder = root / ".local"
    store = CommerceAdapter(folder)
    tag = digest(store.adminpass)[:20]
    port_file = folder / "port"
    port = int(port_file.read_text()) if port_file.exists() else 4387
    base = "http://127.0.0.1:" + str(port)
    if not active(base, tag):
        log = (folder / "server.log").open("a")
        p = subprocess.Popen(
            [
                sys.executable,
                "-u",
                str(root / "server.py"),
                "--port",
                str(port),
                "--data",
                str(folder),
            ],
            cwd=root,
            stdout=log,
            stderr=log,
            start_new_session=True,
        )
        for _ in range(35):
            if active(base, tag):
                break
            if p.poll() is not None:
                break
            time.sleep(0.1)
        if not active(base, tag):
            p = subprocess.Popen(
                [
                    sys.executable,
                    "-u",
                    str(root / "server.py"),
                    "--port",
                    "0",
                    "--data",
                    str(folder),
                ],
                cwd=root,
                stdout=log,
                stderr=log,
                start_new_session=True,
            )
            for _ in range(35):
                time.sleep(0.1)
                if port_file.exists():
                    base = "http://127.0.0.1:" + port_file.read_text().strip()
                    if active(base, tag):
                        break
            if not active(base, tag):
                raise SystemExit(
                    "서버를 시작할 수 없습니다. .local/server.log를 확인해 주세요."
                )
        log.close()
    target = base + ("/" if role else "/stores/")
    if role:
        grant = token()
        with store.tx() as c:
            store.put(
                c, "grant", digest(grant), dict(role=role, until=time.time() + 90)
            )
        target += "#access/" + role + "/" + grant
    webbrowser.open(target)
    print("상점이 열렸습니다.", base)


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("role", choices=["operator", "farm"], nargs="?")
    try:
        launch(p.parse_args().role)
    except StorageUnavailable as error:
        p.exit(1, f"{error}\n저장 폴더 {Path(__file__).resolve().parent / '.local'}\n")
