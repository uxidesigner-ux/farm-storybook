"""Copy SQLite consistently into a new private directory. Restore is an offline drill."""

import argparse
import os
from pathlib import Path
import sqlite3
import shutil
from contextlib import closing

from commerce import CommerceAdapter, token
from server import dispatch


def copy_store(source, target, restore=False):
    source, target = Path(source).resolve(), Path(target).resolve()
    database = source / "store.sqlite"
    if not database.is_file() or source == target or source in target.parents:
        raise ValueError("기존 저장소와 분리된 새 경로를 지정하세요.")
    target.mkdir(mode=0o700)
    try:
        dest = target / "store.sqlite"
        dest.touch(mode=0o600)
        with closing(
            sqlite3.connect(database.as_uri() + "?mode=ro", uri=True)
        ) as reader, closing(sqlite3.connect(dest)) as writer:
            reader.backup(writer)
            if writer.execute("pragma integrity_check").fetchone() != ("ok",):
                raise ValueError("SQLite 무결성 검사를 통과하지 못했습니다.")
            for kind, key in (("secret", "salt"), ("cfg", "store")):
                if not writer.execute(
                    "select 1 from records where kind=? and key=?", (kind, key)
                ).fetchone():
                    raise ValueError("주문 저장소 필수 기록이 없습니다.")
        if restore:
            store = CommerceAdapter(target)
            with store.tx() as c:
                store.put(c, "secret", "session-epoch", token())
                c.execute(
                    "delete from records where kind in ('staff','session','grant','recovery')"
                )
                # Use an ephemeral local operator only for applying the normal retention policy.
                sid = os.urandom(32).hex()
                store.put(c, "session", sid, {"role": "operator"})
                dispatch(store, c, "admin/purge", {}, sid)
                c.execute("delete from records where kind='session' and key=?", (sid,))
    except BaseException:
        shutil.rmtree(target)
        raise


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("backup", "restore"))
    parser.add_argument("source")
    parser.add_argument("new_directory")
    args = parser.parse_args()
    copy_store(args.source, args.new_directory, args.action == "restore")
