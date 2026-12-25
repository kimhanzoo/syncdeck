# -*- coding: utf-8 -*-
"""Don phien rac trong opencode.db: phien tu dong (memory/cron) + thu nghiem (test/Temp).

- Rác = tieu de bat dau: "On bai & tu rut bai hoc (memory)", "auto-router test",
  "route-test", "OK request", "smoke"  HOAC directory nam trong thu muc Temp.
- Backup opencode.db -> opencode.db.ban-cu truoc khi xoa.
- Xoa o tat ca bang co cot session_id (tru automation/job) + session_v2.
- Thu VACUUM de giam kich thuoc file (neu app dang mo co the khong lock duoc -> bo qua).
"""
import os
import re
import shutil
import sqlite3
import sys
from pathlib import Path

HOME = Path.home()
DB = HOME / ".local" / "share" / "opencode" / "opencode.db"
SKIP_TABLES = {"automation", "job"}


def is_trash(title, directory):
    t = str(title or "")
    d = str(directory or "").replace("\\", "/")
    if re.match(r"^Ôn bài & tự rút bài học \(memory\)", t, re.I):
        return True
    if re.match(r"^auto-router test", t, re.I):
        return True
    if re.match(r"^(route-test|OK request|smoke)", t, re.I):
        return True
    return bool(re.search(r"(^|/)temp(/|$)", d, re.I))


def _tables(conn):
    return [r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()]


def _cols(conn, table):
    try:
        return [r[1] for r in conn.execute(f"PRAGMA table_info({table})").fetchall()]
    except Exception:
        return []


def main():
    if not DB.exists():
        print("Khong co opencode.db", flush=True)
        return 1
    dry = "--dry-run" in sys.argv
    size0 = DB.stat().st_size
    print("PROG 0 4", flush=True)
    print("PHASE Dem phien rac...", flush=True)
    ro = sqlite3.connect(f"file:{DB}?mode=ro", uri=True)
    rows = ro.execute("SELECT id, title, directory, parent_id FROM session_v2").fetchall()
    ro.close()
    trash = [r for r in rows if is_trash(r[1], r[2])]
    keep = [r for r in rows if not is_trash(r[1], r[2])]
    ids = [r[0] for r in trash]
    print(f"Tong {len(rows)} phien: rac {len(ids)}, giu {len(keep)}", flush=True)
    if dry or not ids:
        print("Khong xoa (dry-run hoac khong co rac).", flush=True)
        print("PROG 4 4", flush=True)
        return 0

    print("PROG 1 4", flush=True)
    print(f"PHASE Backup opencode.db ({round(size0/1048576,1)} MB)...", flush=True)
    bak = DB.with_suffix(".db.ban-cu")
    try:
        src = sqlite3.connect(str(DB), timeout=20)
        dst = sqlite3.connect(str(bak))
        src.backup(dst)
        dst.close()
        src.close()
        print(f"Da backup: {bak.name}", flush=True)
    except Exception as e:
        print(f"Backup loi: {e}", flush=True)
        return 1

    print("PROG 2 4", flush=True)
    print(f"PHASE Xoa {len(ids)} phien rac + message/part...", flush=True)
    live = sqlite3.connect(str(DB), timeout=20)
    live.execute("PRAGMA busy_timeout=20000")
    deleted = {}
    try:
        ph = ",".join("?" for _ in ids)
        live.execute("BEGIN")
        for t in _tables(live):
            if t in SKIP_TABLES:
                continue
            cols = _cols(live, t)
            if t == "session_v2":
                n = live.execute(f"DELETE FROM session_v2 WHERE id IN ({ph})", ids).rowcount
                deleted[t] = n
            elif "session_id" in cols:
                n = live.execute(f"DELETE FROM {t} WHERE session_id IN ({ph})", ids).rowcount
                if n:
                    deleted[t] = n
        # phien con lai co parent la rac -> go parent_id
        live.execute(f"UPDATE session_v2 SET parent_id = NULL WHERE parent_id IN ({ph})", ids)
        live.commit()
    except Exception as e:
        try:
            live.rollback()
        except Exception:
            pass
        print(f"Loi xoa: {e}", flush=True)
        live.close()
        return 1
    try:
        live.execute("PRAGMA wal_checkpoint(TRUNCATE)")
    except Exception:
        pass

    print("PROG 3 4", flush=True)
    print("PHASE Don file / thu nho (VACUUM)...", flush=True)
    try:
        live.isolation_level = None
        live.execute("VACUUM")
    except Exception as e:
        print(f"VACUUM bo qua ({e})", flush=True)
    finally:
        live.close()
    try:
        wal = Path(str(DB) + "-wal")
        if wal.exists():
            os.remove(wal)
    except Exception:
        pass
    size1 = DB.stat().st_size
    for t, n in sorted(deleted.items(), key=lambda x: -x[1]):
        if n:
            print(f"  {t}: -{n}", flush=True)
    print(f"Da xoa {len(ids)} phien rac. DB: {round(size0/1048576,1)} MB -> {round(size1/1048576,1)} MB", flush=True)
    print("Khoi dong lai OpenCode de ap dung. Ban cu: opencode.db.ban-cu", flush=True)
    print("PROG 4 4", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
