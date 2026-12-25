# -*- coding: utf-8 -*-
"""Sao luu / khoi phuc TOAN BO qua USB: cau hinh + bo nho + lich su chat + code du an + data + thu vien.

Khong can git, khong can GitHub, khong can mang.

Lenh:
  python usb_lam_viec.py luu <duong_dan_usb>   [--ghi-chu "..."]
  python usb_lam_viec.py mo <duong_dan_usb>

Cau truc tren USB:
  <USB>\\opencode-lam-viec\\
    trang_thai.json        # ngay, may, ghi_chu, full=true, config, sessions, du_an[{ten,path,mo_rong}]
    config\\                # toan bo ~/.config/opencode (opencode.json, skill, agent, memory, plugins, settings...)
    sessions\\opencode.db   # ban backup nhat quan cua opencode.db (sqlite backup API)
    <ten du an>\\           # toan bo thu muc du an (ke ca .git, node_modules, dataset, .venv, dist...)
"""
import json
import os
import shutil
import sqlite3
import subprocess
import sys
from datetime import datetime
from pathlib import Path

HERE = Path(__file__).resolve().parent
DANH_SACH = HERE / "du_an.json"
CFG_DIR = Path.home() / ".config" / "opencode"
_SHARE = Path.home() / ".local" / "share" / "opencode"
DB_SRC = _SHARE / "opencode.db"

# Chi bo qua rac he thong (khong phai du lieu): khong skip node_modules/dataset/.git nua
SKIP_NAMES = {"__pycache__"}


def load_du_an():
    try:
        return json.loads(DANH_SACH.read_text(encoding="utf-8")).get("du_an", [])
    except Exception:
        return []


def _all_files(src: Path):
    out = []
    for root, dirs, names in os.walk(src):
        dirs[:] = [d for d in dirs if d not in SKIP_NAMES]
        for n in names:
            if n.endswith(".pyc"):
                continue
            out.append(Path(root) / n)
    return out


def _find_usb():
    """Tu quet o USB da cam (D..Z): uu tien o da co du lieu, khong thi o dau tien co."""
    cands = [Path(f"{L}:\\") for L in "DEFGHIJKLMNOPQRSTUVWXYZ" if Path(f"{L}:\\").exists()]
    if not cands:
        return None
    for p in cands:
        if (p / "opencode-lam-viec" / "trang_thai.json").exists():
            return p
    for p in cands:
        if (p / "opencode-lam-viec").is_dir():
            return p
    return None


def _dest_path(d):
    """Duong dan dich tren may nay: neu o dia cua may cu khong ton tai thi lay theo du_an.json."""
    p = Path(d.get("path") or "")
    drive = p.drive
    if drive and not Path(drive + "\\").exists():
        for item in load_du_an():
            if item.get("ten") == d.get("ten"):
                alt = Path(item.get("path") or "")
                if alt.drive and Path(str(alt.drive) + "\\").exists():
                    return alt
        return Path.home() / (d.get("ten") or "du_an")
    return p


def _backup_db(target: Path):
    """Backup nhat quan opencode.db ke ca khi OpenCode dang mo (dump qua sqlite backup API)."""
    target.parent.mkdir(parents=True, exist_ok=True)
    if not DB_SRC.exists():
        print("Khong co opencode.db de sao luu", flush=True)
        return
    try:
        src = sqlite3.connect(f"file:{DB_SRC}?mode=ro", uri=True)
        dst = sqlite3.connect(str(target))
        src.backup(dst)
        dst.close()
        src.close()
    except Exception as e:
        print(f"sqlite backup loi ({e}) - copy file", flush=True)
        try:
            if target.exists():
                target.unlink()
            shutil.copy2(DB_SRC, target)
        except Exception as e2:
            print(f"copy opencode.db loi: {e2}", flush=True)


def copy_to_usb(usb: Path, ghi_chu: str = ""):
    """Sao luu TOAN BO (cau hinh + bo nho + chat + code + data + thu vien) ra USB."""
    usb = Path(usb)
    if not usb.exists():
        auto = _find_usb()
        if auto:
            print(f"O {usb} khong co - tu nhan o dang cam: {auto}")
            usb = auto
    if not usb.exists():
        print("Khong tim thay o USB nao (D..Z) - cam USB vao roi chay lai")
        return 1
    dest = usb / "opencode-lam-viec"
    dest.mkdir(parents=True, exist_ok=True)

    trang_thai = {
        "ngay": datetime.now().strftime("%Y-%m-%d %H:%M"),
        "may": "may nay",
        "ghi_chu": ghi_chu,
        "full": True,
        "config": "config",
        "sessions": "sessions/opencode.db",
        "du_an": [],
    }

    # Lap ke hoach truoc de biet tong so file -> tinh % chinh xac
    items = []
    cfg_files = _all_files(CFG_DIR) if CFG_DIR.is_dir() else []
    if cfg_files:
        items.append({"kind": "config", "label": "cau hinh + bo nho + skill + plugins", "src": CFG_DIR, "rel": "config", "files": cfg_files})
    items.append({"kind": "sessions", "label": "lich su chat (opencode.db)", "rel": "sessions", "files": []})
    for d in load_du_an():
        src = Path(d["path"])
        if not src.exists():
            print(f"[{d['ten']}] bo qua (thieu o may nay): {src}")
            continue
        items.append({
            "kind": "project", "label": d["ten"], "name": d["ten"], "src": src,
            "rel": d["ten"], "files": _all_files(src), "path": str(src),
        })
    tong = sum(len(it["files"]) if it["kind"] != "sessions" else 1 for it in items)
    print(f"PROG 0 {tong}", flush=True)

    def ghi_trang_thai():
        try:
            (dest / "trang_thai.json").write_text(
                json.dumps(trang_thai, ensure_ascii=False, indent=2), encoding="utf-8")
        except OSError as e:
            print(f"Khong ghi duoc trang_thai.json: {e}", flush=True)
    ghi_trang_thai()

    done = 0
    for it in items:
        nfile = len(it["files"]) if it["kind"] != "sessions" else 1
        print(f"PHASE {it['label']} ({nfile} file)", flush=True)
        if it["kind"] == "sessions":
            _backup_db(dest / "sessions" / "opencode.db")
            done += 1
            print(f"PROG {done} {tong}", flush=True)
            continue
        dd = dest / it["rel"]
        if dd.exists():
            shutil.rmtree(dd, ignore_errors=True)
        dd.mkdir(parents=True, exist_ok=True)
        src_root = it["src"]
        loi = 0
        for f in it["files"]:
            out = dd / f.relative_to(src_root)
            try:
                out.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(f, out)
            except Exception:
                loi += 1
            done += 1
            if done % 10 == 0 or done == tong:
                print(f"PROG {done} {tong}", flush=True)
        if it["kind"] == "project":
            trang_thai["du_an"].append({"ten": it["name"], "path": it["path"], "mo_rong": "", "ghi_chu": ""})
            ghi_trang_thai()
        print(f"[{it['label']}] OK -> {dd}" + (f" ({loi} file loi)" if loi else ""), flush=True)

    ghi_trang_thai()
    print(f"Da luu TOAN BO vao {dest} ({tong} file). Mat USB sang may khac, chay: python usb_lam_viec.py mo <o_USB>")
    return 0


def _restore_db(src_db: Path):
    """Gop lich su chat tu USB vao opencode.db cua may (WAL-safe + gop project + remap HOME)."""
    src_db = Path(src_db)
    if not src_db.exists():
        return 0
    DB_SRC.parent.mkdir(parents=True, exist_ok=True)
    if not DB_SRC.exists():
        shutil.copy2(src_db, DB_SRC)
        print("Da tao opencode.db tu USB", flush=True)
        return 1
    try:
        from chat_db import merge_chat_db
    except Exception as e:
        print(f"Khong nap duoc chat_db.py: {e}", flush=True)
        return 0
    try:
        bak = DB_SRC.with_suffix(".db.ban-cu")
        lb = sqlite3.connect(str(bak))
        live = sqlite3.connect(str(DB_SRC), timeout=20)
        live.backup(lb)
        live.close()
        lb.close()
        print(f"Da luu ban cu: {bak.name}", flush=True)
    except Exception as e:
        print(f"Backup loi (bo qua): {e}", flush=True)
    n = merge_chat_db(DB_SRC, src_db, log=lambda *a, **k: print(*a, flush=True))
    if n:
        print(f"Da gop {n} phien + project lien quan vao opencode.db", flush=True)
    return n


def mo_tiep(usb: Path):
    """Nhap TOAN BO tu USB ve may: cau hinh + bo nho + lich su chat + code + data + thu vien."""
    usb = Path(usb)
    folder = usb / "opencode-lam-viec"
    if not folder.is_dir():
        auto = _find_usb()
        if auto:
            print(f"Khong thay tren {usb} - doc tu o dang cam: {auto}")
            usb = auto
            folder = usb / "opencode-lam-viec"
    if not folder.is_dir():
        print("Khong tim thay thu muc opencode-lam-viec tren USB nao - chua luu vao USB nao?")
        return 1

    tt = {}
    f = folder / "trang_thai.json"
    if f.exists():
        try:
            tt = json.loads(f.read_text(encoding="utf-8"))
        except Exception as e:
            print(f"trang_thai.json loi ({e}) - quet thu muc thay the", flush=True)
    print("== Nhap toan bo tu USB ==", flush=True)
    if tt:
        print(f"Ngay luu: {tt.get('ngay')} | May: {tt.get('may')} | Ghi chu: {tt.get('ghi_chu','')}", flush=True)

    cfg_src = folder / "config"
    sess_src = folder / "sessions" / "opencode.db"
    ds = tt.get("du_an", [])
    if not ds:
        # USB cu/thieu trang_thai: lay ten thu muc co tren USB + du_an.json
        ds = [dict(d, mo_rong="", ghi_chu="") for d in load_du_an() if (folder / d["ten"]).is_dir()]
    proj_items = [(d, folder / d["ten"]) for d in ds if (folder / d["ten"]).is_dir()]
    has_cfg = cfg_src.is_dir()
    has_db = sess_src.exists()
    if not has_cfg and not has_db and not proj_items:
        print("USB khong co du lieu nao de nhap.", flush=True)
        return 1

    cfg_files = _all_files(cfg_src) if has_cfg else []
    proj_files = [(d, src, _all_files(src)) for d, src in proj_items]
    tong = len(cfg_files) + (1 if has_db else 0) + sum(len(fl) for _, _, fl in proj_files)
    print(f"PROG 0 {tong}", flush=True)
    done = 0

    if has_cfg:
        print(f"PHASE Cau hinh + bo nho + skill + plugins ({len(cfg_files)} file)", flush=True)
        loi = 0
        for x in cfg_files:
            out = CFG_DIR / x.relative_to(cfg_src)
            try:
                out.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(x, out)
            except Exception:
                loi += 1
            done += 1
            if done % 10 == 0 or done == tong:
                print(f"PROG {done} {tong}", flush=True)
        print(f"[cau hinh] OK" + (f" ({loi} file bi khoa/loi - dong OpenCode roi chay lai)" if loi else ""), flush=True)

    if has_db:
        print("PHASE Lich su chat (opencode.db)", flush=True)
        try:
            _restore_db(sess_src)
        except Exception as e:
            print(f"Loi nap opencode.db: {e}", flush=True)
        done += 1
        print(f"PROG {done} {tong}", flush=True)

    for d, src, files in proj_files:
        ten = d["ten"]
        p = _dest_path(d)
        print(f"PHASE {ten} ({len(files)} file) -> {p}", flush=True)
        loi = 0
        for x in files:
            out = p / x.relative_to(src)
            try:
                out.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(x, out)
            except Exception:
                loi += 1
            done += 1
            if done % 10 == 0 or done == tong:
                print(f"PROG {done} {tong}", flush=True)
        print(f"[{ten}] OK -> {p}" + (f" ({loi} file loi)" if loi else ""), flush=True)

    print("\nDa nhap TOAN BO tu USB ve may. Khoi dong lai OpenCode de ap dung cau hinh + lich su chat.", flush=True)
    return 0


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print("Cach dung: python usb_lam_viec.py luu <o_USB> [--ghi-chu '...']")
        print("           python usb_lam_viec.py mo <o_USB>")
        sys.exit(1)
    cmd = sys.argv[1]
    usb = sys.argv[2] if len(sys.argv) > 2 else ""
    if cmd == "luu":
        ghi_chu = ""
        if "--ghi-chu" in sys.argv:
            i = sys.argv.index("--ghi-chu")
            ghi_chu = sys.argv[i + 1] if i + 1 < len(sys.argv) else ""
        sys.exit(copy_to_usb(Path(usb), ghi_chu))
    elif cmd == "mo":
        sys.exit(mo_tiep(Path(usb)))
    else:
        print(f"Lenh khong biet: {cmd}")
        sys.exit(1)
