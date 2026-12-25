#!/usr/bin/env python3
"""Đóng gói SyncDeck phát hành: tạo syncdeck-package.zip (plugin kèm node_modules + win + installer).

Cách dùng:
    python scripts/build-zip.py
    python scripts/build-zip.py --output dist/syncdeck-package.zip --node-modules "C:/.../node_modules"

Yêu cầu:
- Có node_modules của plugin (chứa @opencode/plugin) ở:
  --node-modules, hoặc biến môi trường SYNCDECK_NODE_MODULES, hoặc
  %USERPROFILE%/.config/opencode/plugins/syncdeck/node_modules
- Chỉ dùng thư viện chuẩn Python.
"""
from __future__ import annotations

import argparse
import hashlib
import os
import shutil
import sys
import tempfile
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PLUGIN_SRC = ROOT / "plugin"
WIN_SRC = ROOT / "win"
INSTALLER_DIR = ROOT / "installer"

SKIP_NAMES = {
    "node_modules",
    "dist",
    ".backups",
    ".tmp-update",
    ".sync.lock",
    ".usb.lock",
    ".vendored-version",
    "__pycache__",
    "settings.json",
    "du_an.json",
    "gui-experimental.cjs.bak-legacy",
}
SKIP_SUFFIXES = {".pyc", ".pyo", ".log"}


def copy_tree(src: Path, dst: Path, skip_names=SKIP_NAMES) -> None:
    for p in src.rglob("*"):
        rel = p.relative_to(src)
        if any(part in skip_names for part in rel.parts):
            continue
        if p.is_dir():
            continue
        if p.suffix.lower() in SKIP_SUFFIXES or p.name.endswith((".bak", ".bak-legacy")):
            continue
        out = dst / rel
        out.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(p, out)


def default_node_modules() -> Path:
    env = os.environ.get("SYNCDECK_NODE_MODULES")
    if env:
        return Path(env)
    return Path.home() / ".config" / "opencode" / "plugins" / "syncdeck" / "node_modules"


def build(output: Path, node_modules: Path) -> Path:
    if not (PLUGIN_SRC / "plugin.toml").is_file():
        raise SystemExit(f"Không thấy mã plugin tại {PLUGIN_SRC}")
    if not (node_modules / "@opencode" / "plugin" / "package.json").is_file():
        raise SystemExit(
            f"Không thấy node_modules hợp lệ tại {node_modules}\n"
            "Chạy: cd plugin && npm ci --omit=dev\n"
            "hoặc truyền --node-modules <đường dẫn node_modules có @opencode/plugin>."
        )

    with tempfile.TemporaryDirectory(prefix="syncdeck-pack-") as tmp:
        stage = Path(tmp)
        # 1) Plugin + node_modules
        copy_tree(PLUGIN_SRC, stage / "plugin")
        shutil.copytree(node_modules, stage / "plugin" / "node_modules", symlinks=False)
        # 2) GUI Windows + file mẫu
        copy_tree(WIN_SRC, stage / "win", skip_names=SKIP_NAMES - {"settings.json", "du_an.json"})
        # Win: chỉ giữ file mẫu, không đóng gói dữ liệu cá nhân thật
        for personal in ("settings.json", "du_an.json"):
            p = stage / "win" / personal
            if p.exists():
                p.unlink()
        # 3) Installer + license + hướng dẫn
        for name in ("CAI-DAT.ps1", "HUONG-DAN-CAI.md"):
            src = INSTALLER_DIR / name
            if src.is_file():
                shutil.copy2(src, stage / name)
        for name in ("LICENSE", "NOTICE.md"):
            src = ROOT / name
            if src.is_file():
                shutil.copy2(src, stage / name)

        output.parent.mkdir(parents=True, exist_ok=True)
        if output.exists():
            output.unlink()
        with zipfile.ZipFile(output, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
            for p in sorted(stage.rglob("*")):
                if p.is_file():
                    zf.write(p, p.relative_to(stage).as_posix())

    # Kiểm tra an toàn gói
    with zipfile.ZipFile(output) as zf:
        names = set(zf.namelist())
        required = [
            "CAI-DAT.ps1",
            "HUONG-DAN-CAI.md",
            "plugin/plugin.toml",
            "plugin/index.ts",
            "plugin/ui/init.ts",
            "plugin/node_modules/@opencode/plugin/package.json",
            "win/sync_gui.py",
            "win/du_an.example.json",
            "win/settings.example.json",
        ]
        missing = [n for n in required if n not in names]
        if missing:
            raise SystemExit("Gói thiếu file bắt buộc: " + ", ".join(missing))
        forbidden = [n for n in names if n.endswith(("win/settings.json", "win/du_an.json", ".sync.lock", ".usb.lock"))]
        if forbidden:
            raise SystemExit("Gói chứa file cá nhân bị cấm: " + ", ".join(forbidden[:5]))
        bad = zf.testzip()
        if bad:
            raise SystemExit(f"Gói zip lỗi CRC tại {bad}")
        count = len(names)

    size = output.stat().st_size
    sha = hashlib.sha256(output.read_bytes()).hexdigest()
    print(f"OK {output} | {size / 1048576:.2f} MB | {count} file | sha256={sha}")
    return output


def main() -> int:
    ap = argparse.ArgumentParser(description="Đóng gói SyncDeck phát hành")
    ap.add_argument("--output", "-o", default=str(ROOT / "dist" / "syncdeck-package.zip"))
    ap.add_argument("--node-modules", default=str(default_node_modules()))
    args = ap.parse_args()
    build(Path(args.output), Path(args.node_modules))
    return 0


if __name__ == "__main__":
    sys.exit(main())
