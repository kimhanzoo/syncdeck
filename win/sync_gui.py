# -*- coding: utf-8 -*-
"""SyncDeck - GUI Windows (stdlib Tkinter) dong bo len GitHub private repo.

Dong bo: config + plugins + memory, lich su chat (opencode.db, sqlite backup,
chunk 40MiB neu >45MB), prompt history, Claude transcripts, danh muc du an.
Goi bang subprocess list-args (khong qua shell) de an toan tren Windows.
"""
import hashlib, json, os, re, shutil, sqlite3, subprocess, sys, tempfile, threading, queue, time
from pathlib import Path
from datetime import datetime

try:  # dong goi / mo may khac cho cac du an lam viec (cung thu muc)
    import duan_sync as duan
except Exception:
    duan = None
try:  # luu / mo tiep qua USB (khong can git, khong tai thu vien)
    import usb_lam_viec as usb_lv
except Exception:
    usb_lv = None

HOME = Path.home()
REPO = HOME / ".local" / "share" / "opencode" / "syncdeck" / "repo"
CFG_SRC = HOME / ".config" / "opencode"
DB_SRC = HOME / ".local" / "share" / "opencode" / "opencode.db"
STATE = HOME / ".local" / "state" / "opencode"
TRANSCRIPTS = HOME / "Documents" / "claude-code-transcripts"
def project_roots():
    """Thu muc goc chua cac du an: HOME/Documents + thu muc cha cac du an trong du_an.json."""
    roots = [HOME / "Documents"]
    try:
        for d in json.loads((Path(__file__).with_name("du_an.json")).read_text(encoding="utf-8")).get("du_an", []):
            p = Path(d.get("path") or "").parent
            if str(p) and p.exists() and p not in roots:
                roots.append(p)
    except Exception:
        pass
    return roots

CHUNK = 40 * 1024 * 1024
SKIP_DIRS = {"node_modules", ".git", "__pycache__", ".venv", "venv", "dist", "build"}


def run(args, cwd=None, log=print):
    log("$ " + " ".join(str(a) for a in args))
    r = subprocess.run([str(a) for a in args], cwd=str(cwd) if cwd else None,
                       capture_output=True, text=True, encoding="utf-8", errors="replace")
    if r.stdout.strip(): log(r.stdout.strip()[:2000])
    if r.returncode != 0 and r.stderr.strip(): log("[stderr] " + r.stderr.strip()[:1000])
    return r


def repo_url():
    """Repo GitHub cua chinh nguoi dung nay (khong hardcode tai khoan nao).

    Uu tien settings.json -> repo_url; neu trong thi lay theo tai khoan gh dang dang nhap:
    https://github.com/<login>/my-opencode-config.git
    """
    try:
        u = str(load_settings().get("repo_url") or "").strip()
        if u:
            return u
    except Exception:
        pass
    try:
        r = subprocess.run(["gh", "api", "user", "--jq", ".login"], capture_output=True, text=True,
                           timeout=15, encoding="utf-8", errors="replace")
        login = (r.stdout or "").strip()
        if r.returncode == 0 and login:
            return f"https://github.com/{login}/my-opencode-config.git"
    except Exception:
        pass
    return ""


def _origin():
    try:
        return subprocess.run(["git", "-C", str(REPO), "remote", "get-url", "origin"],
                              capture_output=True, text=True, encoding="utf-8", errors="replace").stdout.strip()
    except Exception:
        return ""


def _repo_slug(url):
    m = re.search(r"github\.com[/:]([^/]+)/([^/]+?)(?:\.git)?/?$", str(url).strip(), re.I)
    return f"{m.group(1)}/{m.group(2)}" if m else ""


def _gh_repo_exists(slug):
    try:
        r = subprocess.run(["gh", "repo", "view", slug, "--json", "nameWithOwner"],
                           capture_output=True, text=True, timeout=20,
                           encoding="utf-8", errors="replace")
        return r.returncode == 0
    except Exception:
        return False


def _remote_main_state():
    """True: co nhanh main; False: repo trong/chua co main; None: khong kiem tra duoc (mang/quyen)."""
    try:
        r = subprocess.run(["git", "-C", str(REPO), "ls-remote", "--heads", "origin", "main"],
                           capture_output=True, text=True, timeout=30,
                           encoding="utf-8", errors="replace")
        if r.returncode != 0:
            return None
        return bool((r.stdout or "").strip())
    except Exception:
        return None


def ensure_repo(log=print):
    """May moi: repo chua co -> clone; neu GitHub chua co repo -> tu tao private (khi gh da dang nhap).

    Repo lay tu repo_url() (settings.json hoac tai khoan gh dang nhap), khong cung
    mot tai khoan cho moi nguoi dung. Neu da clone ma doi repo_url thi cap nhat origin.
    """
    if (REPO / ".git").exists():
        want = repo_url()
        cur = _origin()
        if want and cur and cur.rstrip("/") != want.rstrip("/"):
            run(["git", "-C", str(REPO), "remote", "set-url", "origin", want], log=log)
            log(f"Da doi remote origin -> {want}")
        return True
    if REPO.exists() and any(REPO.iterdir()):
        log(f"{REPO} da co file nhung khong phai git - chay tay kiem tra truoc.")
        return False
    url = repo_url()
    if not url:
        log("Chua biet repo GitHub: chay 'gh auth login' (hoac nhap dia chi repo trong Cai dat).")
        return False
    REPO.parent.mkdir(parents=True, exist_ok=True)
    log(f"Chua co repo local -> clone {url}")
    r = run(["git", "clone", url, str(REPO)], log=log)
    if r.returncode == 0:
        log("Da clone repo ve may.")
        return True

    # Clone loi: neu GitHub chua co repo va gh da dang nhap -> tao repo private + init local
    slug = _repo_slug(url)
    if not slug or not shutil.which("gh"):
        log("Clone loi - chay 'gh auth login' (va cai GitHub CLI) roi thu lai.")
        return False
    if _gh_repo_exists(slug):
        log(f"Repo {slug} da ton tai tren GitHub nhung clone loi - kiem tra mang/quyen roi thu lai.")
        return False
    log(f"Repo {slug} chua co tren GitHub -> tao repo private...")
    cr = run(["gh", "repo", "create", slug, "--private", "--description", "SyncDeck - config + chat + projects"], log=log)
    if cr.returncode != 0:
        log("Tao repo GitHub that bai - kiem tra 'gh auth status' / mang.")
        return False
    REPO.mkdir(parents=True, exist_ok=True)
    if run(["git", "init", "-b", "main"], cwd=REPO, log=log).returncode != 0:
        run(["git", "init"], cwd=REPO, log=log)
        run(["git", "checkout", "-b", "main"], cwd=REPO, log=log)
    run(["git", "remote", "add", "origin", url], cwd=REPO, log=log)
    log(f"Da tao repo private {slug} va khoi tao repo local.")
    return True


def copy_path(src: Path, dst: Path, log):
    if not src.exists():
        log(f"  bo qua (khong co): {src}"); return
    if src.is_dir():
        shutil.copytree(src, dst, dirs_exist_ok=True,
                        ignore=shutil.ignore_patterns(*SKIP_DIRS, ".sync.lock", ".usb.lock"))
    else:
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dst)
    log(f"  OK {src.name} -> {dst}")


def sync_config(log):
    log("== Cau hinh OpenCode ==")
    rcfg = REPO / "config"; rcfg.mkdir(parents=True, exist_ok=True)
    for name in ["opencode.json", "opencode.jsonc", "AGENTS.md"]:
        copy_path(CFG_SRC / name, rcfg / name, log)
    for d in ["command", "commands", "skills", "plugins", "memory", "agent", "mode", "themes", "syncdeck-win"]:
        copy_path(CFG_SRC / d, rcfg / d, log)
    copy_path(HOME / ".agents", rcfg / ".agents", log)


def sync_chat(log):
    log("== Lich su chat (opencode.db) ==")
    outdir = REPO / "data" / "sessions"; outdir.mkdir(parents=True, exist_ok=True)
    # Xoa chunk cu de tranh rac
    for old in list(outdir.glob("opencode.db.part*")) + list(outdir.glob("manifest.json")):
        old.unlink()
    # File tam de backup DB: de ngoai repo (neu dat trong repo, push chen ngang se commit nham ~200MB -> GitHub tu choi)
    tmp = Path(tempfile.gettempdir()) / f"syncdeck_backup_{os.getpid()}.db"
    for suf in ("", "-journal", "-wal", "-shm"):
        try:
            Path(str(tmp) + suf).unlink()
        except OSError:
            pass
    if DB_SRC.exists():
        src = sqlite3.connect(f"file:{DB_SRC}?mode=ro", uri=True)
        dst = sqlite3.connect(str(tmp))
        src.backup(dst); dst.close(); src.close()
        data = tmp.read_bytes()
        try:
            tmp.unlink()
        except OSError:
            pass
        sha = hashlib.sha256(data).hexdigest()
        parts = []
        if len(data) <= 45 * 1024 * 1024:
            (outdir / "opencode.db").write_bytes(data)
            log(f"  opencode.db {round(len(data)/1048576,1)} MB (nguyen ban)")
        else:
            for i in range(0, len(data), CHUNK):
                name = f"opencode.db.part{i//CHUNK:03d}"
                (outdir / name).write_bytes(data[i:i + CHUNK]); parts.append(name)
            log(f"  opencode.db {round(len(data)/1048576,1)} MB -> {len(parts)} chunk 40MiB")
            plain = outdir / "opencode.db"
            if plain.exists(): plain.unlink()
        manifest = {"created": datetime.now().isoformat(), "size": len(data), "sha256": sha,
                    "parts": parts if parts else ["opencode.db"], "note": "Ghep cac part theo thu tu de khoi phuc opencode.db"}
        (outdir / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    else:
        log(f"  khong co DB: {DB_SRC}")
    # Du lieu kem: storage, prompt history/stash, Claude transcripts
    copy_path(STATE / "prompt-history.jsonl", REPO / "data" / "state" / "prompt-history.jsonl", log)
    copy_path(STATE / "prompt-stash.jsonl", REPO / "data" / "state" / "prompt-stash.jsonl", log)
    copy_path(TRANSCRIPTS, REPO / "data" / "claude-transcripts", log)


def git_info(p: Path):
    info = {"name": p.name, "path": str(p), "is_git": (p / ".git").exists()}
    if info["is_git"]:
        for key, args in [("remote", ["remote", "get-url", "origin"]),
                          ("branch", ["rev-parse", "--abbrev-ref", "HEAD"]),
                          ("last_commit", ["log", "-1", "--format=%h %ad %s", "--date=short"])]:
            r = subprocess.run(["git", "-C", str(p)] + args, capture_output=True, text=True,
                               encoding="utf-8", errors="replace")
            info[key] = r.stdout.strip() if r.returncode == 0 else ""
        r = subprocess.run(["git", "-C", str(p), "status", "--porcelain"],
                           capture_output=True, text=True, encoding="utf-8", errors="replace")
        info["uncommitted"] = len([l for l in r.stdout.splitlines() if l.strip()])
    return info


def sync_projects(log):
    log("== Danh muc du an ==")
    projects = []
    for root in project_roots():
        if not root.exists(): continue
        for d in sorted(x for x in root.iterdir() if x.is_dir()):
            if d.name in SKIP_DIRS or d.name.startswith("."): continue
            projects.append(git_info(d))
            log(f"  {d.name}: git={projects[-1]['is_git']} branch={projects[-1].get('branch','-')} uncommitted={projects[-1].get('uncommitted','-')}")
    pdir = REPO / "projects"; pdir.mkdir(parents=True, exist_ok=True)
    (pdir / "projects.json").write_text(json.dumps(
        {"synced_at": datetime.now().isoformat(), "projects": projects}, ensure_ascii=False, indent=2), encoding="utf-8")
    lines = ["# Du an OpenCode (registry)", "", f"Cap nhat: {datetime.now():%d/%m/%Y %H:%M}", "",
             "Code du an nam o may rieng; day la danh muc de dong bo giua cac may.",
             "May moi: clone tung repo theo `remote`, hoac tao thu muc theo `path`.", "",
             "| Du an | Duong dan | Git | Nhanh | Chua commit | Commit cuoi |", "|---|---|---|---|---|---|"]
    for pr in projects:
        lines.append(f"| {pr['name']} | `{pr['path']}` | {'co' if pr['is_git'] else 'chua'} | {pr.get('branch','')} | {pr.get('uncommitted','')} | {pr.get('last_commit','')} |")
    (pdir / "README.md").write_text("\n".join(lines), encoding="utf-8")


def _changed(log):
    return subprocess.run(["git", "status", "--porcelain"], cwd=str(REPO),
                          capture_output=True, text=True).stdout.strip()


def git_push(log):
    # Tach push: config/projects truoc, lich su chat (sessions) sau.
    # Pack qua lon de gay HTTP 408 tren duong truyen cham.
    if not ensure_repo(log):
        log("Khong the chuan bi repo -> dung push.")
        return
    has_head = subprocess.run(["git", "-C", str(REPO), "rev-parse", "--verify", "HEAD"],
                              capture_output=True).returncode == 0
    remote = _remote_main_state()
    if not has_head:
        # Repo moi tao (empty) chua co commit/branch -> tao nhanh main truoc khi commit
        run(["git", "checkout", "-b", "main"], cwd=REPO, log=log)
    elif remote is True:
        run(["git", "pull", "--rebase", "origin", "main"], cwd=REPO, log=log)
    elif remote is False:
        log("Repo GitHub con trong (chua co nhanh main) -> bo qua pull, day lan dau.")
    else:
        run(["git", "pull", "--rebase", "origin", "main"], cwd=REPO, log=log)
    run(["git", "add", "-A"], cwd=REPO, log=log)
    run(["git", "reset", "-q", "--", "data/sessions"], cwd=REPO, log=log)
    if _changed(log):
        stamp = datetime.now().strftime("%Y-%m-%d %H:%M")
        if run(["git", "commit", "-m", f"sync: config+du an {stamp}"], cwd=REPO, log=log).returncode == 0:
            run(["git", "push", "origin", "main"], cwd=REPO, log=log)
        else:
            log("Commit loi - xem log tren.")
    else:
        log("Khong co thay doi config.")
    run(["git", "add", "-A", "--", "data/sessions"], cwd=REPO, log=log)
    if _changed(log):
        stamp = datetime.now().strftime("%Y-%m-%d %H:%M")
        if run(["git", "commit", "-m", f"sync: lich su chat {stamp}"], cwd=REPO, log=log).returncode == 0:
            run(["git", "push", "origin", "main"], cwd=REPO, log=log)
    else:
        log("Khong co thay doi lich su chat.")


def restore_chat(log=print):
    """Nap lich su chat tu repo vao opencode.db cua may (WAL-safe, gop ca project de sidebar hien phien)."""
    try:
        from chat_db import merge_chat_db
    except Exception as e:
        log(f"Khong nap duoc chat_db.py: {e}")
        return
    outdir = REPO / "data" / "sessions"
    man = outdir / "manifest.json"
    if not man.exists():
        log("Khong co manifest lich su chat tren repo -> bo qua.")
        return
    try:
        m = json.loads(man.read_text(encoding="utf-8"))
    except Exception as e:
        log(f"Doc manifest loi: {e}")
        return
    parts = [outdir / p for p in m.get("parts", [])]
    if not parts or not all(p.exists() for p in parts):
        log("Thieu chunk lich su chat tren repo -> bo qua.")
        return
    data = b"".join(p.read_bytes() for p in parts)
    if hashlib.sha256(data).hexdigest() != m.get("sha256"):
        log("Lich su chat loi checksum -> khong nap vao may.")
        return
    tmp = outdir / "_restore_snapshot.db"
    tmp.write_bytes(data)
    try:
        if not DB_SRC.exists():
            DB_SRC.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(tmp, DB_SRC)
            log(f"Da tao opencode.db ({round(len(data)/1048576,1)} MB) tu repo.")
            log("Khoi dong lai OpenCode de thay lich su chat.")
            return
        try:
            bak = DB_SRC.with_suffix(".db.ban-cu")
            lb = sqlite3.connect(str(bak))
            live = sqlite3.connect(str(DB_SRC), timeout=20)
            live.backup(lb)
            live.close()
            lb.close()
            log(f"Da luu ban cu: {bak.name}")
        except Exception as e:
            log(f"Backup loi (bo qua): {e}")
        n = merge_chat_db(DB_SRC, tmp, log=log)
        if n:
            log(f"Da gop {n} phien + project lien quan vao opencode.db.")
            log("Khoi dong lai OpenCode de thay day du lich su chat.")
        else:
            log("Khong gop duoc phien nao (snapshot rong hoac thieu bang).")
    finally:
        try:
            tmp.unlink()
        except OSError:
            pass


def _rewrite_home_paths(log=print):
    """Config trong repo thuong chua duong dan C:/Users/<user may khac>. Doi sang user may nay."""
    cur = Path.home().name
    pat = re.compile(r'(?i)([A-Za-z]:[\\/]+Users[\\/]+)([^\\/\s"\'\],]+)')
    exts = {'.json', '.jsonc', '.md', '.txt', '.yml', '.yaml', '.toml'}
    targets = []
    for name in ["opencode.json", "opencode.jsonc", "AGENTS.md"]:
        p = CFG_SRC / name
        if p.is_file():
            targets.append(p)
    for d in ["command", "commands", "skills", "memory", "agent", "mode", "themes", "syncdeck-win"]:
        root = CFG_SRC / d
        if not root.is_dir():
            continue
        try:
            for p in root.rglob("*"):
                if p.is_file() and p.suffix.lower() in exts:
                    targets.append(p)
        except Exception:
            pass
    changed = 0
    for p in targets:
        try:
            txt = p.read_text(encoding="utf-8")
        except Exception:
            continue
        new, n = pat.subn(lambda m: m.group(1) + cur, txt)
        if n:
            try:
                p.write_text(new, encoding="utf-8")
                changed += 1
            except Exception:
                pass
    if changed:
        log(f"Da doi duong dan Users/<ten> trong {changed} file cau hinh -> Users/{cur}")


def apply_config(log=print):
    """Ap dung config tu repo (sau git pull) vao may: opencode.json, skill, agent, memory, plugins, ~/.agents."""
    rcfg = REPO / "config"
    if not rcfg.is_dir():
        log("Repo chua co config/ -> bo qua ap dung cau hinh.")
        return
    log("== Ap dung cau hinh tu repo ==")
    CFG_SRC.mkdir(parents=True, exist_ok=True)
    for name in ["opencode.json", "opencode.jsonc", "AGENTS.md"]:
        s = rcfg / name
        if s.exists():
            try:
                shutil.copy2(s, CFG_SRC / name)
                log(f"  OK {name}")
            except Exception as e:
                log(f"  loi {name}: {e}")
    for d in ["command", "commands", "skills", "plugins", "memory", "agent", "mode", "themes"]:
        s = rcfg / d
        if s.is_dir():
            try:
                shutil.copytree(s, CFG_SRC / d, dirs_exist_ok=True,
                                ignore=shutil.ignore_patterns("__pycache__"))
                log(f"  OK {d}/")
            except Exception as e:
                log(f"  loi {d}/: {e}")
    # Thu muc GUI/scripts: giu settings.json cua may nay (tranh ghi de repo_url/pushCode cuc bo)
    sw = rcfg / "syncdeck-win"
    if sw.is_dir():
        try:
            shutil.copytree(sw, CFG_SRC / "syncdeck-win", dirs_exist_ok=True,
                            ignore=shutil.ignore_patterns("__pycache__", "settings.json", "du_an.json", ".sync.lock"))
            log("  OK syncdeck-win/ (giu settings.json may nay)")
        except Exception as e:
            log(f"  loi syncdeck-win/: {e}")
    ag = rcfg / ".agents"
    if ag.is_dir():
        try:
            shutil.copytree(ag, HOME / ".agents", dirs_exist_ok=True)
            log("  OK ~/.agents/")
        except Exception as e:
            log(f"  loi ~/.agents/: {e}")
    try:
        _rewrite_home_paths(log)
    except Exception as e:
        log(f"  doi duong dan HOME loi (bo qua): {e}")
    log("Da ap dung cau hinh (khoi dong lai OpenCode de co hieu luc).")


def git_pull_only(log):
    print("PROG 0 4", flush=True)
    print("PHASE Kiem tra repo local (clone neu chua co - co the lau)", flush=True)
    if not ensure_repo(log):
        print("PHASE Khong co repo -> dung keo ve.", flush=True)
        print("PROG 4 4", flush=True)
        return
    remote = _remote_main_state()
    if remote is False:
        log("Repo GitHub con trong (chua co du lieu dong bo).")
        log("Neu day la may dau tien: bam 'Day len GitHub' de tao du lieu dong bo lan dau.")
        print("PROG 4 4", flush=True)
        return
    print("PROG 1 4", flush=True)
    print("PHASE git pull --rebase origin main", flush=True)
    # Neu lan truoc bi dung giua chung: abort rebase / reset thay doi do dang trong repo
    for d in (REPO / ".git" / "rebase-merge", REPO / ".git" / "rebase-apply"):
        if d.exists():
            run(["git", "rebase", "--abort"], cwd=REPO, log=log)
            break
    stt = subprocess.run(["git", "-C", str(REPO), "status", "--porcelain"], capture_output=True, text=True,
                         encoding="utf-8", errors="replace").stdout.strip()
    if stt:
        log("Repo co thay doi chua commit (co the do lan truoc bi dung) -> reset ve HEAD truoc khi keo.")
        run(["git", "reset", "--hard", "HEAD"], cwd=REPO, log=log)
    rc = run(["git", "pull", "--rebase", "origin", "main"], cwd=REPO, log=log)
    if rc is not None and rc.returncode != 0:
        log("git pull --rebase loi -> fetch + reset --hard origin/main...")
        run(["git", "fetch", "origin", "main"], cwd=REPO, log=log)
        r2 = run(["git", "reset", "--hard", "origin/main"], cwd=REPO, log=log)
        if r2 is not None and r2.returncode == 0:
            log("Da đat repo ve dung origin/main (ban moi nhat tren GitHub).")
    print("PROG 2 4", flush=True)
    print("PHASE Ap dung cau hinh (opencode.json, skill, agent, bo nho, plugins)", flush=True)
    apply_config(log)
    print("PROG 3 4", flush=True)
    print("PHASE Ghep lich su chat (opencode.db)", flush=True)
    restore_chat(log)
    print("PROG 4 4", flush=True)
    log("Da keo ve. Khoi dong lai OpenCode de ap dung config/lich su (ghep chunk neu can).")


def status_text():
    if not REPO.exists(): return "Chua co repo local."
    branch = subprocess.run(["git", "-C", str(REPO), "rev-parse", "--abbrev-ref", "HEAD"],
                            capture_output=True, text=True).stdout.strip()
    last = subprocess.run(["git", "-C", str(REPO), "log", "-1", "--format=%h %ad %s", "--date=format:%d/%m %H:%M"],
                          capture_output=True, text=True, encoding="utf-8", errors="replace").stdout.strip()
    dirty = subprocess.run(["git", "-C", str(REPO), "status", "--porcelain"],
                           capture_output=True, text=True).stdout.strip()
    return f"Repo: {REPO}\nNhanh: {branch}\nCommit cuoi: {last or '(chua co)'}\nTrang thai: {'co thay doi chua day' if dirty else 'sach'}"


def do_push(log):
    """1 nut Đẩy lên GitHub: config + bộ nhớ + chat + registry; kèm code dự án nếu pushCode;
    kèm data/thư viện (git add -f) nếu pushData (cài trong settings.json)."""
    s = load_settings()
    push_code = bool(s.get("pushCode", True))
    push_data = bool(s.get("pushData", False))
    total = 5 if push_code else 4
    step = 0
    print(f"PROG {step} {total}", flush=True)
    print("PHASE Chep cau hinh + ky nang + bo nho", flush=True)
    sync_config(log); step += 1; print(f"PROG {step} {total}", flush=True)
    print("PHASE Sao luu lich su chat (opencode.db)", flush=True)
    sync_chat(log); step += 1; print(f"PROG {step} {total}", flush=True)
    print("PHASE Quet danh muc du an", flush=True)
    sync_projects(log); step += 1; print(f"PROG {step} {total}", flush=True)
    print("PHASE Commit + push config/chat len GitHub (co the lau)", flush=True)
    git_push(log); step += 1; print(f"PROG {step} {total}", flush=True)
    if push_code:
        print("PHASE Dong goi code du an" + (" + data/thu vien" if push_data else "") + "…", flush=True)
        if duan:
            try:
                duan.donggoi(log, include_data=push_data, emit_progress=False)
            except Exception as e:
                log(f"Loi dong goi du an: {e}")
        else:
            log("Khong nap duoc duan_sync.py -> bo qua code du an")
        step += 1
        print(f"PROG {step} {total}", flush=True)
    log("XONG dong bo len.")


# ---------------- Cai dat tu dong + theo doi dong bo ----------------
SETTINGS_FILE = Path(__file__).with_name("settings.json")
DEFAULT_SETTINGS = {"auto_pull_startup": True, "auto_push_startup": False,
                    "auto_interval_min": 0, "sync_sessions": True,
                    "sync_projects_registry": True, "sync_transcripts": True,
                    "repo_url": "", "pushCode": True, "pushData": False}


def load_settings():
    try:
        return {**DEFAULT_SETTINGS, **json.loads(SETTINGS_FILE.read_text(encoding="utf-8"))}
    except Exception:
        return dict(DEFAULT_SETTINGS)


def save_settings(s):
    SETTINGS_FILE.write_text(json.dumps(s, ensure_ascii=False, indent=2), encoding="utf-8")


TRACK_GROUPS = [
    ("Cau hinh plugin", "config", "Plugin: opencode.json(c), AGENTS.md, command(s)/agent/mode/tool/themes/plugin(s) + skills + ~/.agents + model favorites"),
    ("GUI Windows", "config/syncdeck-win", "Ban GUI nay (tu dong co mat o may khac)"),
    ("Du an (registry)", "projects", "GUI: projects.json + README (duong dan/git/branch/chua-commit) - khong chua code du an"),
    ("Lich su chat OpenCode", "data/sessions", "GUI: opencode.db sqlite-backup, chunk 40MiB neu >45MB + manifest sha256 (plugin chi lam khi bat includeSessions)"),
    ("Prompt history/stash", "data/state", "prompt-history.jsonl / prompt-stash.jsonl neu co"),
    ("Claude transcripts", "data/claude-transcripts", "Thu muc ~/Documents/claude-code-transcripts"),
    ("Secrets (plugin)", "data/auth.json", "auth.json/mcp-auth.json - CHI khi includeSecrets=true (hien dang tat)"),
]


def _git(*args):
    r = subprocess.run(["git", "-C", str(REPO), *args], capture_output=True, text=True,
                       encoding="utf-8", errors="replace")
    return r.stdout.strip() if r.returncode == 0 else ""


def tracking_rows():
    """Cot: [Nhom, Muc tren repo, So file, Dung luong, Commit cuoi, Trang thai]"""
    dirty = _git("status", "--porcelain")
    rows = []
    for label, prefix, note in TRACK_GROUPS:
        target = REPO / prefix
        files = [f for f in _git("ls-files", "--", prefix).splitlines() if f]
        size = 0
        if target.is_dir():
            for f in target.rglob("*"):
                if f.is_file():
                    try: size += f.stat().st_size
                    except OSError: pass
        elif target.is_file():
            size = target.stat().st_size
        last = _git("log", "-1", "--format=%h %ad", "--date=format:%d/%m %H:%M", "--", prefix) or "-"
        state = "co thay doi chua day" if any(prefix in l or l.startswith("?? " + prefix) for l in dirty.splitlines()) else ("da len GitHub" if files else "chua co")
        if label.startswith("Secrets"):
            state = "tat (khong dong bo)"
        rows.append([label, prefix, str(len(files)), f"{size/1048576:.1f} MB" if size else "-",
                     last, state, note])
    return rows


def print_tracking():
    print(f"{'Nhom':26} {'Muc':28} {'File':>7} {'Size':>10}  {'Commit cuoi':16} Trang thai")
    for r in tracking_rows():
        print(f"{r[0]:26} {r[1]:28} {r[2]:>7} {r[3]:>10}  {r[4]:16} {r[5]}")


# ---------------- GUI ----------------
def main_gui():
    import tkinter as tk
    from tkinter import ttk
    s = load_settings()
    root = tk.Tk(); root.title("SyncDeck - Dong bo Windows"); root.geometry("900x640")
    q = queue.Queue()
    tk.Label(root, text="SyncDeck (Windows)", font=("Segoe UI", 15, "bold")).pack(anchor="w", padx=12, pady=(10, 2))
    tk.Label(root, text="Repo: " + (repo_url() or "(tu dong theo tai khoan gh dang dang nhap)")
             + " - config + du an + lich su chat").pack(anchor="w", padx=12)
    st = tk.Label(root, text=status_text(), justify="left", font=("Consolas", 9)); st.pack(anchor="w", padx=12, pady=6)

    # --- Cai dat tu dong (luu settings.json) ---
    auto = tk.Frame(root); auto.pack(fill="x", padx=12, pady=2)
    tk.Label(auto, text="Tu dong:", font=("Segoe UI", 10, "bold")).pack(side="left")
    v_pull = tk.BooleanVar(value=s["auto_pull_startup"]); v_push = tk.BooleanVar(value=s["auto_push_startup"])
    v_min = tk.IntVar(value=s.get("auto_interval_min", 0))
    tk.Checkbutton(auto, text="Keo ve khi mo GUI", variable=v_pull).pack(side="left", padx=6)
    tk.Checkbutton(auto, text="Day len khi mo GUI", variable=v_push).pack(side="left", padx=6)
    tk.Label(auto, text="Lap lai moi (phut, 0=tat):").pack(side="left", padx=(10, 2))
    tk.Spinbox(auto, from_=0, to=1440, width=5, textvariable=v_min).pack(side="left")

    btns = tk.Frame(root); btns.pack(fill="x", padx=12, pady=4)
    logbox = tk.Text(root, height=13, font=("Consolas", 9)); logbox.pack(fill="both", expand=True, padx=12, pady=4)

    # --- Bang theo doi: nhung gi da dong bo ---
    tk.Label(root, text="Theo doi dong bo (tren repo o may nay):", font=("Segoe UI", 10, "bold")).pack(anchor="w", padx=12)
    cols = ("nhom", "muc", "file", "size", "commit", "trangthai")
    tree = ttk.Treeview(root, columns=cols, show="headings", height=7)
    for c, w in zip(cols, (150, 190, 60, 80, 130, 170)):
        tree.heading(c, text=c); tree.column(c, width=w)
    tree.pack(fill="x", padx=12, pady=4)
    note = tk.Label(root, text="", justify="left", font=("Consolas", 8)); note.pack(anchor="w", padx=12)

    def refresh_tracking():
        for i in tree.get_children(): tree.delete(i)
        for r in tracking_rows(): tree.insert("", "end", values=r[:6])
        st.config(text=status_text())

    def log(m): q.put(m)
    def pump():
        try:
            while True:
                m = q.get_nowait()
                if m == "__REFRESH__": refresh_tracking()
                else: logbox.insert("end", m + "\n"); logbox.see("end")
        except queue.Empty: pass
        root.after(120, pump)
    def worker(fn, after=None):
        logbox.insert("end", f"--- {getattr(fn, '__name__', 'tac vu')} ---\n")
        def run_it():
            try: fn(log)
            finally:
                q.put("__REFRESH__")
                if after: after()
        threading.Thread(target=run_it, daemon=True).start()
    def persist():
        save_settings({"auto_pull_startup": v_pull.get(), "auto_push_startup": v_push.get(),
                       "auto_interval_min": v_min.get() or 0,
                       "sync_sessions": s.get("sync_sessions", True),
                       "sync_projects_registry": s.get("sync_projects_registry", True),
                       "sync_transcripts": s.get("sync_transcripts", True)})
        log("Da luu cai dat tu dong.")
    for label, fn in [("Dong bo len (tat ca)", do_push), ("Keo ve (thu cong)", git_pull_only),
                      ("Chi cau hinh", lambda l: (sync_config(l), git_push(l))),
                      ("Chi lich su chat", lambda l: (sync_chat(l), git_push(l)))]:
        tk.Button(btns, text=label, command=lambda f=fn: worker(f)).pack(side="left", padx=3)
    tk.Button(btns, text="Luu cai dat tu dong", command=persist).pack(side="left", padx=3)
    tk.Button(btns, text="Lam moi theo doi", command=refresh_tracking).pack(side="left", padx=3)
    tk.Button(btns, text="Mo thu muc repo", command=lambda: __import__("os").startfile(str(REPO))).pack(side="left", padx=3)

    # --- Hang dong: cac du an lam viec (git rieng, rieng voi repo sync) ---
    if duan:
        btns2 = tk.Frame(root); btns2.pack(fill="x", padx=12, pady=2)
        tk.Label(btns2, text="Du an lam viec:", font=("Segoe UI", 10, "bold")).pack(side="left")
        for label, fn in [("Trang thai du an", duan.trangthai),
                          ("Dong goi (commit + push)", duan.donggoi),
                          ("Mo may khac (clone + cai thu vien)", duan.mokhac)]:
            tk.Button(btns2, text=label, command=lambda f=fn: worker(f)).pack(side="left", padx=3)

    # --- Dong bo qua USB (khong can git, khong tai thu vien) ---
    if usb_lv:
        btns3 = tk.Frame(root); btns3.pack(fill="x", padx=12, pady=2)
        tk.Label(btns3, text="USB (cong ty <-> nha):", font=("Segoe UI", 10, "bold")).pack(side="left")
        tk.Button(btns3, text="Luu vao USB", command=lambda: worker(lambda l: usb_lv.copy_to_usb(Path(usb_entry.get()), ""))).pack(side="left", padx=3)
        tk.Button(btns3, text="Mo tiep tu USB", command=lambda: worker(lambda l: usb_lv.mo_tiep(Path(usb_entry.get())))).pack(side="left", padx=3)
        tk.Label(btns3, text="  (duong dan USB nhap o o ben duoi)", font=("Segoe UI", 8)).pack(side="left", padx=(8,0))
        usb_entry = tk.Entry(btns3, width=12); usb_entry.pack(side="left", padx=3)
        usb_entry.insert(0, "E:\\")

    def on_select(_e=None):
        sel = tree.selection()
        if sel: note.config(text=tracking_rows()[tree.index(sel[0])][6])
    tree.bind("<<TreeviewSelect>>", on_select)
    refresh_tracking()

    # Tu dong khi mo GUI + lap lai theo phut (chi khi GUI dang mo)
    def auto_loop():
        mins = v_min.get() or 0
        if mins > 0:
            log(f"[tu dong] Lap lai dong bo sau {mins} phut")
            worker(do_push)
            root.after(mins * 60000, auto_loop)
    if v_pull.get():
        log("[tu dong] Keo ve khi mo GUI"); worker(git_pull_only)
    if v_push.get():
        root.after(15000, lambda: worker(do_push))
    if (v_min.get() or 0) > 0:
        root.after((v_min.get() or 0) * 60000, auto_loop)
    pump(); root.mainloop()


SYNC_LOCK = Path(__file__).with_name(".sync.lock")


def _acquire_lock():
    """Khoa 1 tien trinh dong bo. Lock cu (PID da chet / file copy tu repo cu) thi tu xoa."""
    try:
        fd = os.open(str(SYNC_LOCK), os.O_CREAT | os.O_EXCL | os.O_WRONLY)
        os.write(fd, str(os.getpid()).encode())
        os.close(fd)
        return True
    except FileExistsError:
        try:
            txt = SYNC_LOCK.read_text(errors="ignore").strip().split()
            pid = int(txt[0]) if txt and txt[0].isdigit() else 0
            alive = False
            if pid:
                r = subprocess.run(["tasklist", "/FI", f"PID eq {pid}", "/NH"], capture_output=True,
                                   text=True, encoding="utf-8", errors="replace", timeout=10)
                alive = str(pid) in (r.stdout or "")
            if (not alive) or (time.time() - SYNC_LOCK.stat().st_mtime > 1800):
                SYNC_LOCK.unlink()
                return _acquire_lock()
        except Exception:
            pass
        return False


def _release_lock():
    try:
        SYNC_LOCK.unlink()
    except Exception:
        pass


if __name__ == "__main__":
    if len(sys.argv) > 1 and sys.argv[1] == "--cli":
        cmd = sys.argv[2] if len(sys.argv) > 2 else "push"
        print(status_text())
        if cmd == "push":
            if not _acquire_lock():
                print("Dang co tien trinh dong bo khac chay - bo qua lan nay", flush=True)
            else:
                try:
                    do_push(print)
                finally:
                    _release_lock()
        elif cmd == "pull":
            if not _acquire_lock():
                print("Dang co tien trinh dong bo khac chay - bo qua lan nay", flush=True)
            else:
                try:
                    git_pull_only(print)
                finally:
                    _release_lock()
        elif cmd == "track": print_tracking()
        elif cmd == "settings": print(json.dumps(load_settings(), indent=2))
        elif cmd in ("trangthai", "donggoi", "mokhac"):
            if duan: getattr(duan, cmd)(print)
            else: print("khong nap duoc duan_sync.py")
        print(status_text())
    else:
        main_gui()
