# Kiến trúc SyncDeck

SyncDeck gồm 3 lớp chạy trên Windows:

```text
┌──────────────────────────── OpenCode Desktop (Psychoscript 1.22) ───────────────────────────┐
│  Panel UI (ui/init.ts)        Settings UI (ui/settings.ts)                                   │
│         │ Server.RpcAsync('syncdeck', method)                                               │
│  Server part (index.ts) ── RPC schema (src/rpc.ts), sessions (src/sessions/*), update        │
└────────┬───────────────────────────────────────────────────────┬─────────────────────────────┘
         │ spawn/execFile Python (tự tìm)                         │ git CLI / gh CLI / PowerShell
         ▼                                                       ▼
  GUI + script Python (syncdeck-win/)                     Repo GitHub private (config + data)
  sync_gui.py  duan_sync.py  usb_lam_viec.py             └─ clone tại ~/.local/share/opencode/syncdeck/repo
  chat_db.py   don_rac.py
         │
         ├─ sqlite backup/merge opencode.db (WAL-safe)
         ├─ USB E:\opencode-lam-viec (toàn bộ config + DB + dự án)
         └─ dự án git (commit WIP/push hoặc clone/cài thư viện)
```

## Thành phần

| File | Nhiệm vụ chính |
|---|---|
| `plugin/index.ts` | Đăng ký RPC `syncdeck`; quản lý tác vụ nền (`start`, `progress`, `cancel`), phát hiện thay đổi để tự đẩy, device flow GitHub, quét USB, restart OpenCode |
| `plugin/ui/init.ts` | Render panel 1 màn: trạng thái, 4 nút chính, tiến độ, danh sách dự án, log; poll tiến độ 0,7s và USB ~2,1s |
| `plugin/ui/settings.ts` | Trang Settings → Plugins → SyncDeck; lưu vào `syncdeck-win/settings.json`; nút Dọn phiên rác |
| `plugin/src/rpc.ts` | Schema input/output cho toàn bộ RPC (`SyncRpc`) |
| `plugin/src/python.ts` | Tìm Python 3 theo `SYNCDECK_PYTHON` → vị trí user → `py -3` → PATH |
| `plugin/src/sessions/*` | Liệt kê/nạp/xuất phiên chat, truy vấn SQLite read-only bằng Python |
| `plugin/src/update/*` | Check/apply release GitHub (`kimhanzoo/syncdeck`), migrate schema settings v1→v3 |
| `plugin/src/transport/index.ts` | Lớp transport tham chiếu (GitTransport/UsbTransport) dùng trong test |
| `win/sync_gui.py` | Logic đồng bộ thật: coppy config/memory, sqlite backup + chunk 40 MiB, merge chat, apply config, pull/push, CLI, GUI Tkinter |
| `win/chat_db.py` | Gộp snapshot `opencode.db` vào DB hiện tại: giữ project trùng worktree, bỏ `time_archived`, gộp session/message/part |
| `win/duan_sync.py` | Đóng gói dự án (commit WIP + push) / clone + cài thư viện máy khác |
| `win/usb_lam_viec.py` | Xuất/nhập toàn bộ qua USB + `trang_thai.json` |
| `win/don_rac.py` | Xóa phiên rác khỏi `opencode.db` sau khi backup `.ban-cu` |

## Luồng dữ liệu

### Push lên GitHub (`start` → `push` → `sync_gui.py --cli push`)

1. `sync_config`: chép config/skills/plugins/memory/agents + `syncdeck-win` vào `repo/config/`.
2. `sync_chat`: sqlite backup read-only `opencode.db` ra file tạm (ngoài repo) → ghi `data/sessions/opencode.db` hoặc chia chunk `opencode.db.partNNN` (40 MiB) + `manifest.json` (sha256); chép prompt history/stash + Claude transcripts.
3. `sync_projects`: quét `project_roots()` (Documents + thư mục cha các dự án trong `du_an.json`) → `projects/projects.json` + `README.md` (không chứa code dự án).
4. `git_push`: commit + push phần config trước, phần chat sau để tránh pack quá lớn.
5. Nếu `pushCode`: `duan_sync.py donggoi` commit WIP + push từng repo; `pushData` thêm `node_modules/.venv/dataset...`.

### Pull về (`sync_gui.py --cli pull`)

1. `ensure_repo`: chưa có → `git clone` repo_url; nếu repo chưa tồn tại trên GitHub và `gh` đã đăng nhập → tự tạo repo private + init local; đã có → cập nhật origin nếu đổi.
2. Xử lý rebase dở dang, reset thay đổi dở, `git pull --rebase origin main`; lỗi → `fetch` + `reset --hard origin/main`. Repo mới tạo còn trống → báo chưa có dữ liệu để kéo (không tự đẩy).
3. `apply_config`: copy config/skills/agents/plugins/memory/`syncdeck-win` từ repo về `~/.config/opencode` (bỏ qua `settings.json`, `du_an.json`, `.sync.lock`, `__pycache__`).
4. `restore_chat`: kiểm tra sha256 manifest, backup `.ban-cu`, gộp snapshot vào `opencode.db` bằng `chat_db.merge_chat_db` (WAL-safe).
5. `_rewrite_home_paths`: đổi `C:\Users\<tên máy cũ>` → user hiện tại trong các file config văn bản.

### USB (`usb_lam_viec.py`)

- `luu <ổ>`: tạo `<ổ>:\opencode-lam-viec\` gồm `config\`, `sessions\opencode.db`, từng thư mục dự án (kèm `.git`/data/thư viện), `trang_thai.json`.
- `mo <ổ>`: đọc `trang_thai.json`, khôi phục config + DB + dự án về đường dẫn hiện tại (fallback theo `du_an.json`/mặc định nếu ổ đĩa đổi).

### Tự động (`autoTick`)

- Timer server 12 giây; chỉ chạy khi `auto_push_startup` hoặc `autoPushUsb`.
- Chữ ký thay đổi gồm: git dirty repo, kích thước/mtime `opencode.db` + `-wal`, file config/memory/plugins/skills, trạng thái dự án.
- Chế độ `instant`: đợi thay đổi ổn định ~10 giây, giãn cách tối thiểu 5 phút giữa 2 lần đẩy.
- Chế độ `interval`: chỉ chạy mỗi `auto_interval_min` phút.
- USB: nếu có thay đổi mà chưa cắm USB → ghi nhớ `autoPendingUsb`, tự xuất khi cắm vào.

## Lưu ý thiết kế

- **Không nhúng plugin npm upstream**: SyncDeck tự dùng `git`/`gh` qua `execFile` (không qua shell) và Python stdlib; không phụ thuộc `opencode-synced`.
- **Không khóa DB đang chạy**: luôn backup read-only (`file:...?mode=ro`) rồi gộp bằng transaction/timeout.
- **Giữ dữ liệu riêng từng máy**: `settings.json`, `du_an.json` không bị ghi đè khi pull/installer.
- **Migration**: installer chuyển dữ liệu từ thư mục cũ (`opencode-synced-panel`, `opencode-synced-win`, repo cũ) sang tên mới rồi dọn bản cũ.
