# -*- coding: utf-8 -*-
"""Dong goi / mo cac du an lam viec giua 2 may (git + GitHub private).

Ba tac vu:
 - trangthai: moi du an co thay doi gi, da day len GitHub chua
 - donggoi:   git add -A + commit WIP + push TAT CA du an (1 nut)
 - mokhac:    neu thieu thi clone, da co thi pull; roi cai thu vien
              tu lockfile (uv/pip, npm) — het can copy thu muc tay.

Danh sach du an trong du_an.json cung thu muc. File bi mat (env/key)
khong bao gio duoc dong goi: add -A xong bo nhung file nhay cam.
"""
import json
import re
import subprocess
import sys
from datetime import datetime
from pathlib import Path

HERE = Path(__file__).resolve().parent
DANH_SACH = HERE / "du_an.json"
# .env, .env.local, *.pem, id_rsa, credential, secret — khong day len GitHub
BAN = re.compile(r"(^|[/\\])\.env($|\.)|\.pem$|id_rsa|credentials?|secret", re.I)


def _git(args, cwd):
    r = subprocess.run(["git"] + args, cwd=str(cwd), capture_output=True,
                       text=True, encoding="utf-8", errors="replace")
    out = ((r.stdout or "") + (r.stderr or "")).strip()
    return r.returncode, out


def _run(cmd, cwd, log, timeout=3600):
    log("$ " + " ".join(str(c) for c in cmd))
    try:
        r = subprocess.run([str(c) for c in cmd], cwd=str(cwd), capture_output=True,
                           text=True, encoding="utf-8", errors="replace", timeout=timeout)
    except Exception as e:  # khong co tool (npm/uv...) cung khong lam dut chung
        log(f"  [bo qua] {e}")
        return 1, str(e)
    out = ((r.stdout or "") + (r.stderr or "")).strip()
    if out:
        log("\n".join(out.splitlines()[-15:]))
    return r.returncode, out


def load_list():
    return json.loads(DANH_SACH.read_text(encoding="utf-8")).get("du_an", [])


def _check(p, ten, log, need_git=True):
    if not p.exists():
        log(f"[{ten}] THIEU o may nay: {p}")
        return False
    if need_git and not (p / ".git").exists():
        log(f"[{ten}] khong phai repo git — chay lan dau thi chua co gi")
        return False
    return True


def trangthai(log=print):
    """Moi du an: branch, so thay doi chua commit, da day len GitHub chua."""
    log("== Trang thai du an ==")
    for d in load_list():
        p, ten = Path(d["path"]), d["ten"]
        if not _check(p, ten, log, need_git=False):
            continue
        if not (p / ".git").exists():
            log(f"[{ten}] CHUA co git (chay 'dong goi' se khoi tao)")
            continue
        _, br = _git(["rev-parse", "--abbrev-ref", "HEAD"], p)
        _, st = _git(["status", "--porcelain"], p)
        n = len([x for x in st.splitlines() if x.strip()])
        _, sb = _git(["status", "-sb"], p)
        first = sb.splitlines()[0] if sb else ""
        _, rem = _git(["remote", "-v"], p)
        co_remote = "co remote" if rem else "KHONG remote"
        log(f"[{ten}] {br.strip() or '?'} · {co_remote} · "
            + (f"{n} thay doi CHUA commit" if n else "sach") + f" · {first}")
    log("Xong trang thai.")


def donggoi(log=print, include_data=False, emit_progress=True):
    """1 nut: voi moi du an = add -A + commit WIP + push. Khong co thay doi thi bo qua.

    include_data=True: `git add -A -f` de kem ca file bi .gitignore (node_modules,
    .venv, dataset, dist...) — nang, GitHub gioi han ~100MB/file.
    emit_progress=False: khi goi long trong do_push (da co PROG cua sync_gui).
    """
    log("== Dong goi viec dang lam (commit WIP + push) ==")
    ds = load_list()
    n = len(ds)
    for i, d in enumerate(ds, 1):
        if emit_progress:
            print(f"PROG {i - 1} {n}", flush=True)
        p, ten = Path(d["path"]), d["ten"]
        print(f"PHASE [{ten}] dang dong goi{' + data/thu vien' if include_data else ''}…", flush=True)
        if not _check(p, ten, log):
            continue
        _, st = _git(["status", "--porcelain"], p)
        if not st.strip():
            log(f"[{ten}] sach — khong co gi de dong goi")
            if emit_progress:
                print(f"PROG {i} {n}", flush=True)
            continue
        _git(["add", "-A", "-f"] if include_data else ["add", "-A"], p)
        _, staged = _git(["diff", "--cached", "--name-only"], p)
        files = [x for x in staged.splitlines() if x.strip()]
        bad = [f for f in files if BAN.search(f)]
        if bad:
            for f in bad:
                _git(["restore", "--staged", f], p)
            log(f"[{ten}] KHONG dong goi file nhay cam (sua .gitignore): "
                + ", ".join(bad[:5]) + ("..." if len(bad) > 5 else ""))
        _, staged = _git(["diff", "--cached", "--name-only"], p)
        if not staged.strip():
            log(f"[{ten}] chi con file nhay cam — bo qua")
            if emit_progress:
                print(f"PROG {i} {n}", flush=True)
            continue
        msg = "wip: " + datetime.now().strftime("%Y-%m-%d %H:%M")
        rc, out = _git(["-c", "core.safecrlf=false", "commit", "-q", "-m", msg], p)
        if rc != 0:
            log(f"[{ten}] loi commit: {out[:300]}")
            if emit_progress:
                print(f"PROG {i} {n}", flush=True)
            continue
        _, rem = _git(["remote", "get-url", "origin"], p)
        if not rem:
            log(f"[{ten}] da commit local (chua co remote GitHub)")
            if emit_progress:
                print(f"PROG {i} {n}", flush=True)
            continue
        rc, out = _git(["push"], p)
        if rc == 0:
            so = len([x for x in staged.splitlines() if x.strip()])
            log(f"[{ten}] OK — day {so} file len GitHub ({msg})")
        else:
            log(f"[{ten}] loi push (xem lai): {out[-400:]}")
        if emit_progress:
            print(f"PROG {i} {n}", flush=True)
    if emit_progress:
        print(f"PROG {n} {n}", flush=True)
    log("Xong dong goi.")


def _cai_thu_vien(p, ten, log):
    """Cai dependency tu lockfile — may nao cung giong nhau."""
    if (p / "uv.lock").exists() or (p / "pyproject.toml").exists():
        if _run(["uv", "sync"], p, log)[0] == 0:
            log(f"[{ten}] uv sync xong")
            return
    if (p / "requirements.txt").exists():
        _run([sys.executable, "-m", "pip", "install", "-r", "requirements.txt"], p, log, timeout=1800)
    if (p / "package.json").exists():
        cmd = ["npm", "ci"] if (p / "package-lock.json").exists() else ["npm", "install"]
        _run(cmd, p, log, timeout=1800)


def mokhac(log=print):
    """May moi (hoac sau khi xoa thu muc): clone du thieu, pull da co, cai thu vien."""
    log("== Mo may khac: clone/pull + cai thu vien ==")
    ds = load_list()
    n = len(ds)
    for i, d in enumerate(ds, 1):
        print(f"PROG {i - 1} {n}", flush=True)
        p, ten = Path(d["path"]), d["ten"]
        print(f"PHASE [{ten}] dang mo…", flush=True)
        if not p.exists() or not (p / ".git").exists():
            p.parent.mkdir(parents=True, exist_ok=True)
            log(f"[{ten}] thieu — clone ve {p}")
            rc, out = _run(["git", "clone", d["repo"], str(p)], p.parent, log, timeout=1800)
            if rc != 0:
                log(f"[{ten}] loi clone: {out[-300:]}")
                continue
        else:
            log(f"[{ten}] da co — pull ve phien moi nhat")
            rc, out = _git(["pull", "--rebase"], p)
            log(("  OK" if rc == 0 else f"  loi pull (rebase dang do? chay tay): {out[-300:]}"))
        _cai_thu_vien(p, ten, log)
        print(f"PROG {i} {n}", flush=True)
    print(f"PROG {n} {n}", flush=True)
    log("Xong mo may khac. Mo lai OpenCode tai thu muc du an de tiep tuc phien cu.")


if __name__ == "__main__":
    fn = {"trangthai": trangthai, "donggoi": donggoi, "mokhac": mokhac}.get(
        sys.argv[1] if len(sys.argv) > 1 else "trangthai", trangthai)
    fn(print)
