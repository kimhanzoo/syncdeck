# -*- coding: utf-8 -*-
"""Gop lich su chat tu snapshot (opencode.db cua may khac / USB) vao opencode.db dang chay.

WAL-safe: khong chep de file, ma DELETE + INSERT cac phien cua snapshot.
Quan trong: merge luon bang `project` (+ worktree / project_directory) vi sidebar
OpenCode gan phien theo project — thieu project row thi phien khong hien.
Neu duong dan HOME may cu khac may nay (C:/Users/<old> -> C:/Users/<new>) thi remap.
"""
import os
import re
import sqlite3
from pathlib import Path


def _cols(conn, schema, table):
    try:
        return [r[1] for r in conn.execute(f"PRAGMA {schema}.table_info({table})").fetchall()]
    except Exception:
        return []


def _old_home(conn):
    for q in (
        "SELECT directory FROM old.session_v2 WHERE directory LIKE '%:/Users/%' LIMIT 1",
        "SELECT worktree FROM old.project WHERE worktree LIKE '%:/Users/%' LIMIT 1",
    ):
        try:
            row = conn.execute(q).fetchone()
        except Exception:
            row = None
        if row and row[0]:
            m = re.match(r"^([A-Za-z]:/Users/[^/]+)", str(row[0]))
            if m:
                return m.group(1)
    return ""


def _remap_column(conn, table, col, old_home, new_home):
    try:
        rows = conn.execute(f"SELECT rowid, {col} FROM main.{table}").fetchall()
    except Exception:
        return 0
    ups = []
    oh = old_home.lower()
    for rid, val in rows:
        if isinstance(val, str) and val.lower().startswith(oh):
            ups.append((new_home + val[len(old_home):], rid))
    if ups:
        conn.executemany(f"UPDATE main.{table} SET {col}=? WHERE rowid=?", ups)
    return len(ups)


def merge_chat_db(live_path: Path, src_path: Path, new_home: str = "", log=print):
    """Gop snapshot src_path vao live_path. Tra ve so phien da gop (0 neu bo qua)."""
    live_path = Path(live_path)
    src_path = Path(src_path)
    if not src_path.exists():
        return 0
    home = (new_home or Path.home().as_posix()).replace("\\", "/").rstrip("/")
    live = sqlite3.connect(str(live_path), timeout=20)
    live.execute("PRAGMA busy_timeout=20000")
    try:
        live.execute("ATTACH DATABASE ? AS old", (str(src_path),))
        if not _cols(live, "old", "session_v2") or not _cols(live, "main", "session_v2"):
            return 0
        ids = [r[0] for r in live.execute("SELECT id FROM old.session_v2").fetchall()]
        if not ids:
            return 0
        ph = ",".join("?" for _ in ids)
        live.execute("BEGIN")
        for table, key in (("session_part", "session_id"), ("session_message", "session_id"), ("session_v2", "id")):
            old_c = _cols(live, "old", table)
            new_c = _cols(live, "main", table)
            common = [c for c in old_c if c in new_c]
            if not common:
                continue
            collist = ",".join('"' + c + '"' for c in common)
            live.execute(f"DELETE FROM main.{table} WHERE {key} IN ({ph})", ids)
            live.execute(
                f"INSERT INTO main.{table} ({collist}) SELECT {collist} FROM old.{table} WHERE {key} IN ({ph})",
                ids)

        # ── project + worktree: bat buoc de sidebar app hien phien ──
        pids = []
        try:
            pids = [r[0] for r in live.execute(
                "SELECT DISTINCT project_id FROM old.session_v2 WHERE project_id IS NOT NULL").fetchall()]
        except Exception:
            pids = []
        old_home = _old_home(live)
        if pids:
            ph2 = ",".join("?" for _ in pids)
            for table, key, cols_to_copy in (
                ("project", "id", None),
                ("worktree", "project_id", None),
                ("project_directory", "project_id", None),
            ):
                oc = _cols(live, "old", table)
                nc = _cols(live, "main", table)
                common = [c for c in oc if c in nc]
                if not common:
                    continue
                collist = ",".join('"' + c + '"' for c in common)
                live.execute(f"DELETE FROM main.{table} WHERE {key} IN ({ph2})", pids)
                live.execute(
                    f"INSERT INTO main.{table} ({collist}) SELECT {collist} FROM old.{table} WHERE {key} IN ({ph2})",
                    pids)

        live.commit()

        # ── Remap HOME neu may cu / may nay khac ten user Windows ──
        remapped = 0
        if old_home and old_home.lower() != home.lower():
            try:
                live.execute("BEGIN")
                remapped += _remap_column(live, "session_v2", "directory", old_home, home)
                remapped += _remap_column(live, "project", "worktree", old_home, home)
                remapped += _remap_column(live, "project_directory", "directory", old_home, home)
                remapped += _remap_column(live, "worktree", "directory", old_home, home)
                live.commit()
                if remapped:
                    log(f"Da remap {remapped} duong dan HOME ({old_home} -> {home}).", flush=True)
            except Exception as e:
                try:
                    live.rollback()
                except Exception:
                    pass
                log(f"Remap HOME loi (bo qua): {e}", flush=True)

        # ── Gop project nhap tu may khac trung worktree voi project cua may nay ──
        # Project id do OpenCode sinh rieng tung may; sau remap HOME, project cua may cu
        # trung worktree voi project cua may nay -> sidebar loc theo project id cua may nay
        # nen phien se khong hien neu khong gop.
        if pids:
            try:
                def _norm(w):
                    return str(w or "").replace("\\", "/").rstrip("/").lower()
                live.execute("BEGIN")
                ph2 = ",".join("?" for _ in pids)
                rows = live.execute(
                    f"SELECT id, worktree FROM main.project WHERE id IN ({ph2})", pids).fetchall()
                allp = live.execute("SELECT id, worktree FROM main.project").fetchall()
                moved = 0
                for pid, wt in rows:
                    if not wt:
                        continue
                    key = _norm(wt)
                    tgt = next((o[0] for o in allp if o[0] not in pids and _norm(o[1]) == key), None)
                    if not tgt:
                        continue
                    live.execute("UPDATE main.session_v2 SET project_id=? WHERE project_id=?", (tgt, pid))
                    live.execute("UPDATE main.project SET time_archived=NULL WHERE id=?", (tgt,))
                    for t in ("worktree", "project_directory"):
                        try:
                            live.execute(f"UPDATE OR REPLACE main.{t} SET project_id=? WHERE project_id=?", (tgt, pid))
                        except Exception:
                            pass
                    live.execute("DELETE FROM main.project WHERE id=?", (pid,))
                    moved += 1
                live.commit()
                if moved:
                    log(f"Da gop {moved} project trung worktree ve project cua may nay.", flush=True)
            except Exception as e:
                try:
                    live.rollback()
                except Exception:
                    pass
                log(f"Gop project trung loi (bo qua): {e}", flush=True)

        # Tao thu muc project neu o dia con (de mo duoc trong OpenCode Desktop)
        try:
            ph2 = ",".join("?" for _ in pids)
            projs = live.execute(f"SELECT id, worktree FROM main.project WHERE id IN ({ph2})", pids).fetchall() if pids else []
            for _pid, wt in projs:
                if not wt:
                    continue
                if not os.path.exists(str(wt)):
                    drv = os.path.splitdrive(str(wt))[0]
                    if not drv or os.path.exists(drv + os.sep):
                        try:
                            os.makedirs(str(wt), exist_ok=True)
                        except Exception:
                            pass
        except Exception:
            pass

        # Thong ke phien theo thu muc -> nguoi dung biet mo thu muc nao trong OpenCode
        try:
            rows = live.execute(
                f"SELECT directory, COUNT(*) FROM main.session_v2 WHERE id IN ({ph}) GROUP BY directory ORDER BY COUNT(*) DESC",
                ids).fetchall()
            if rows:
                log("Phien da gop theo thu muc (trong OpenCode mo thu muc tuong ung de thay, vd. File > Open Folder):", flush=True)
                for d, n in rows[:8]:
                    log(f"  {n:4d} phien  {d}", flush=True)
        except Exception:
            pass

        try:
            live.execute("PRAGMA wal_checkpoint(TRUNCATE)")
        except Exception:
            pass
        try:
            live.execute("DETACH DATABASE old")
        except Exception:
            pass
        return len(ids)
    finally:
        live.close()
