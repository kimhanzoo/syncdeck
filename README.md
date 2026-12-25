# SyncDeck

**Đồng bộ OpenCode Desktop qua GitHub và USB** — một panel duy nhất cho cấu hình, kỹ năng, bộ nhớ, lịch sử chat, dự án và dữ liệu nặng giữa nhiều máy Windows.

Tác giả: **kimhanzoo** (<https://github.com/kimhanzoo>) · Giấy phép **MIT** · Nguồn cảm hứng/cấu trúc: [iHildy/opencode-synced](https://github.com/iHildy/opencode-synced) (MIT, xem [NOTICE.md](NOTICE.md)).

> **Nền tảng:** hiện hỗ trợ **Windows 10/11** + **OpenCode Desktop 2.x** (Psychoscript contract ≥ 1.22). Các script dùng PowerShell/Tkinter/đường dẫn Windows; Linux/macOS chưa được hỗ trợ chính thức.

## Tính năng

- **Một panel, bốn nút chính** (`Ctrl+Shift+Y` hoặc nút **Sync** trên titlebar):
  - **Đẩy lên GitHub**: gộp cấu hình + kỹ năng + bộ nhớ + lịch sử chat + danh mục dự án; tùy chọn kèm **code dự án** (`pushCode`, mặc định bật) và **data/thư viện** (`pushData`, mặc định tắt).
  - **Kéo về**: clone/pull repo GitHub → áp dụng cấu hình/skill/plugin/memory → gộp `opencode.db` an toàn WAL → nhắc khởi động lại OpenCode.
  - **Xuất ra USB / Nhập từ USB**: sao lưu/khôi phục **toàn bộ** config, `opencode.db` và từng dự án (kèm `.git`, data, thư viện) qua `trang_thai.json` — không cần git/Internet.
  - Nút **↻ Làm mới**, **⚙ Cài đặt**, thanh tiến độ `%` + nút **Dừng** cho mọi tác vụ nền.
- **Kết nối GitHub ngay trong panel**: cài `gh` (winget), đăng nhập device flow (mã hiện + tự copy clipboard + tự mở trình duyệt), tạo repo private `my-opencode-config`. Nếu repo chưa có, chỉ cần bấm **Đẩy lên GitHub** hoặc **Kéo về** — plugin tự tạo repo private `<login>/my-opencode-config` (khi `gh` đã đăng nhập), hoặc bấm nút **Tạo repo & đẩy lên**. Không hardcode tài khoản; đổi repo trong Settings → **KHO GITHUB**.
- **Tự động khi có thay đổi**: phát hiện config/memory/skill/plugin/`opencode.db`/dự án có thay đổi → đẩy GitHub và/hoặc xuất USB (chế độ tức thì có debounce ~10 giây, tối thiểu 5 phút giữa 2 lần đẩy; hoặc định kỳ 5/15/30/60 phút).
- **Lịch sử chat**: đồng bộ `opencode.db` dạng sqlite backup (chunk 40 MiB + manifest sha256 khi lớn); gộp DB an toàn WAL, gộp project trùng worktree và bỏ archived khi mang sang máy mới.
- **Dọn phiên rác**: xóa phiên tự động/test/Temp khỏi `opencode.db` (có backup `.ban-cu`) để nhẹ máy và repo.
- **Quản lý dự án**: `duan_sync.py` commit WIP + push từng repo / clone + cài thư viện trên máy khác theo `du_an.json`.
- **Tự tìm Python 3** trên Windows; không cần cài thêm package pip; plugin không lưu token (dùng `gh auth` của bạn).
- **Cập nhật**: kiểm tra GitHub Releases của repo này, tải `syncdeck-package.zip` và chạy lại installer (giữ `settings.json`/`du_an.json`).

## Thành phần & thư viện

| Thành phần | Vai trò |
|---|---|
| `plugin/` | Plugin Psychoscript: server RPC + panel UI + Settings + module sessions/update |
| `win/` | GUI Tkinter `sync_gui.py` + `duan_sync.py`, `usb_lam_viec.py`, `chat_db.py`, `don_rac.py` |
| `installer/` | `CAI-DAT.ps1` (cài/migrate) + `HUONG-DAN-CAI.md` |
| `scripts/build-zip.py` | Đóng gói `syncdeck-package.zip` (chỉ dùng Python stdlib) |
| `docs/` | [Kiến trúc](docs/architecture.md), [RPC](docs/api-sync.md), [Schema phiên chat](docs/session-schema.md) |

**Thư viện/công cụ:** `@opencode/plugin` 2.4.3 + `@opencode/ui` (API runtime của OpenCode Desktop) · Node.js built-ins · Python 3 stdlib (`tkinter`, `sqlite3`, `zipfile`, `hashlib`, `subprocess`…) · `git` CLI · GitHub CLI `gh` (tùy chọn) · PowerShell. DevDependencies: `solid-js`, `typescript`, `vite`, `vite-plugin-solid`. Không thêm thư viện ngoài khác. Chi tiết giấy phép: [NOTICE.md](NOTICE.md).

## Yêu cầu

- Windows 10/11.
- OpenCode Desktop 2.x (Psychoscript contract ≥ 1.22).
- `git` trong PATH.
- `gh` (GitHub CLI) — panel có nút cài/đăng nhập, hoặc tự chạy `gh auth login` (HTTPS, scope `repo`).
- Python 3 (có Tkinter). Plugin + installer tự tìm theo thứ tự: biến môi trường `SYNCDECK_PYTHON` → `%USERPROFILE%\AppData\Local\Python\bin\python.exe` → `%LOCALAPPDATA%\Programs\Python\Python*\python.exe` → `py -3` → `where python`.

## Cài đặt nhanh

1. Tải **`syncdeck-package.zip`** ở mục **Releases**: <https://github.com/kimhanzoo/syncdeck/releases/latest>
2. Giải nén ra thư mục tạm.
3. Chuột phải **`CAI-DAT.ps1`** → **Run with PowerShell** (không cần Admin).

Installer sẽ:
- Chép `plugin\` (đã kèm `node_modules`) → `%USERPROFILE%\.config\opencode\plugins\syncdeck\`.
- Chép `win\` → `%USERPROFILE%\.config\opencode\syncdeck-win\`; **giữ nguyên** `settings.json` + `du_an.json` của máy này; nếu chưa có thì tạo từ file mẫu.
- Nếu máy từng cài bản cũ: tự chuyển `settings.json`, `du_an.json`, repo local (`...\opencode-synced\repo` → `...\syncdeck\repo`), rồi gỡ thư mục cũ để tránh nạp trùng plugin.
- Kiểm tra `git`, `gh`, Python.

Sau đó:
1. Mở/khởi động lại OpenCode Desktop → bật plugin **SyncDeck** khi được hỏi.
2. `Ctrl+Shift+Y` (hoặc nút **Sync** trên titlebar).
3. Nếu chưa sẵn sàng, khung **KẾT NỐI GITHUB** dẫn từng bước: **Cài GitHub CLI** → **Đăng nhập GitHub** (device flow). Sau khi đăng nhập, nếu chưa có repo: bấm **Tạo repo & đẩy lên** hoặc chỉ cần bấm **Đẩy lên GitHub** (plugin tự tạo repo private `<login>/my-opencode-config`). Nếu bấm **Kéo về** khi repo chưa có, plugin tạo repo trống và báo chưa có dữ liệu để kéo — hãy bấm **Đẩy lên GitHub** ở máy đầu tiên.

Chi tiết cài đặt/migration: [installer/HUONG-DAN-CAI.md](installer/HUONG-DAN-CAI.md).

## Cách dùng

### Panel (`Ctrl+Shift+Y`)

| Vùng | Chức năng |
|---|---|
| Header | Tên repo/branch/commit gần nhất, số file chưa đẩy, trạng thái `ahead/behind`, badge USB |
| Kết nối GitHub | Cài `gh`, đăng nhập device flow (mã tự copy + mở trình duyệt), kiểm tra lại, tạo repo & đẩy lần đầu (hoặc tự tạo khi Đẩy lên / Kéo về) |
| 4 nút chính | **Đẩy lên GitHub** · **Kéo về** · **Xuất ra USB** · **Nhập từ USB** (sáng lên khi có USB); cạnh đó **↻** và **Cài đặt** |
| Tiến độ | Thanh `%` + mô tả phase + nút **Dừng** (kill cả cây tiến trình Python/git, dọn `.sync.lock`) |
| Dự án | Danh sách dự án từ `du_an.json`: branch, file chưa commit, trạng thái; nút đóng gói/mở |
| Kết quả | Log tác vụ gần nhất |

### Settings → Plugins → SyncDeck

- **Tự động**: bật tự đẩy GitHub / tự xuất USB khi phát hiện thay đổi; chọn **Ngay lập tức** hoặc **Định kỳ** (5/15/30/60 phút); tự kéo về khi mở GUI Windows.
- **Kho GitHub**: để trống = tự lấy theo tài khoản `gh` đang đăng nhập (`https://github.com/<login>/my-opencode-config.git`); nhập URL khác để đổi repo.
- **Lịch sử chat**: nút **Dọn phiên rác** (backup trước, không đụng phiên thật).
- **Đẩy lên GitHub**: bật/tắt kèm code dự án (`pushCode`) và data/thư viện (`pushData`).
- **Cập nhật**: tự động kiểm tra bản mới SyncDeck.

### Cấu hình `settings.json`

Nằm tại `%USERPROFILE%\.config\opencode\syncdeck-win\settings.json` (mẫu: [`win/settings.example.json`](win/settings.example.json)):

| Khóa | Mặc định | Ý nghĩa |
|---|---|---|
| `auto_pull_startup` | `true` | Kéo về khi mở GUI Windows |
| `auto_push_startup` | `false` | Tự đẩy lên GitHub khi có thay đổi |
| `auto_interval_min` | `0`/`15` | Chu kỳ kiểm tra/đẩy (phút) ở chế độ định kỳ |
| `autoPushMode` | `interval` | `instant` (debounce ~10s, giãn cách tối thiểu 5 phút) hoặc `interval` |
| `autoPushUsb` | `false` | Tự xuất USB khi có thay đổi và có USB đang cắm |
| `autoCheckUpdate` | `true` | Lưu tùy chọn tự kiểm tra cập nhật |
| `groupBy` | `kind` | Cách nhóm hiển thị |
| `repo_url` | `""` | URL repo GitHub riêng (rỗng = theo `gh`) |
| `pushCode` | `true` | Đẩy kèm commit WIP + push từng repo dự án |
| `pushData` | `false` | Đẩy kèm `node_modules`, `.venv`, dataset, `dist`, `build`… (rất nặng) |
| `sync_sessions`, `sync_projects_registry`, `sync_transcripts` | `true` | Bật đồng bộ từng loại dữ liệu tương ứng |
| `transport`, `exportMode`, `heavyMode` | `both`, `all`, `usb` | Giữ tương thích cấu hình cũ/mặc định |

### `du_an.json`

Danh sách dự án làm việc **riêng từng máy** (`%USERPROFILE%\.config\opencode\syncdeck-win\du_an.json`; mẫu: [`win/du_an.example.json`](win/du_an.example.json)):

```json
{
  "du_an": [
    { "ten": "my-app", "path": "D:\\projects\\my-app", "repo": "https://github.com/you/my-app.git" }
  ]
}
```

## Cấu trúc dữ liệu trên máy

```text
%USERPROFILE%\.config\opencode\
  plugins\syncdeck\           # plugin (kèm node_modules ở bản phát hành)
  syncdeck-win\               # sync_gui.py, duan_sync.py, usb_lam_viec.py, chat_db.py, don_rac.py
  syncdeck-win\settings.json  # cấu hình tự động của máy này
  syncdeck-win\du_an.json     # danh sách dự án của máy này
  syncdeck-win\.sync.lock     # khóa 1 tiến trình đồng bộ (tự xóa nếu PID chết)

%USERPROFILE%\.local\share\opencode\
  opencode.db                 # DB OpenCode gốc (không bị plugin sửa trực tiếp khi đẩy)
  syncdeck\repo\              # clone repo GitHub private của bạn:
    config\                   # opencode.json(c), AGENTS.md, skills, plugins, memory, syncdeck-win...
    projects\                 # projects.json + README registry dự án
    data\sessions\            # opencode.db (hoặc chunk .partNNN + manifest.json sha256)
    data\state\               # prompt-history.jsonl, prompt-stash.jsonl
    data\claude-transcripts\  # bản sao ~/Documents/claude-code-transcripts
```

Repo GitHub mặc định là **private** (`<login>/my-opencode-config`). Mỗi người dùng nên dùng repo riêng; khi đổi `repo_url`, lần đồng bộ sau tự `git remote set-url origin`.

## CLI & vận hành

```powershell
# GUI Tkinter
python "$env:USERPROFILE\.config\opencode\syncdeck-win\sync_gui.py"

# Các lệnh CLI (dùng chung logic với nút panel)
python "$env:USERPROFILE\.config\opencode\syncdeck-win\sync_gui.py" --cli push
python "$env:USERPROFILE\.config\opencode\syncdeck-win\sync_gui.py" --cli pull
python "$env:USERPROFILE\.config\opencode\syncdeck-win\sync_gui.py" --cli track
python "$env:USERPROFILE\.config\opencode\syncdeck-win\sync_gui.py" --cli settings

# Dự án
python "$env:USERPROFILE\.config\opencode\syncdeck-win\duan_sync.py" trangthai
python "$env:USERPROFILE\.config\opencode\syncdeck-win\duan_sync.py" donggoi
python "$env:USERPROFILE\.config\opencode\syncdeck-win\duan_sync.py" mokhac

# USB (không cần git)
python "$env:USERPROFILE\.config\opencode\syncdeck-win\usb_lam_viec.py" luu E:\
python "$env:USERPROFILE\.config\opencode\syncdeck-win\usb_lam_viec.py" mo E:\

# Dọn phiên rác khỏi opencode.db (backup trước)
python "$env:USERPROFILE\.config\opencode\syncdeck-win\don_rac.py"
```

- CLI `push/pull` dùng file khóa `.sync.lock` (kiểm tra PID còn sống bằng `tasklist`; lock cũ của tiến trình chết tự xóa).
- Quá trình `pull` có fallback `git fetch` + `reset --hard origin/main` khi rebase lỗi; tự `_rewrite_home_paths` đổi `C:\Users\<tên cũ>` trong config sang user hiện tại.
- Khi áp dụng config, `sync_gui.py` **giữ** `settings.json` + `du_an.json` của máy đích.

## Build & phát hành

Yêu cầu Node.js/npm (chỉ khi build plugin) + Python 3.

```powershell
git clone https://github.com/kimhanzoo/syncdeck.git
cd syncdeck\plugin
npm ci
npm run build

cd ..
python scripts\build-zip.py --node-modules plugin\node_modules
# -> dist\syncdeck-package.zip (kèm plugin/node_modules, win, CAI-DAT.ps1, LICENSE, NOTICE)
```

Quy trình phát hành:
1. Cập nhật version trong `plugin/package.json`, `plugin/package-lock.json`, `plugin/plugin.toml`, `CHANGELOG.md`.
2. Chạy test + build zip; tạo tag `vX.Y.Z` và GitHub Release đính kèm `syncdeck-package.zip`.
3. Người dùng bấm **Cập nhật** (RPC `checkUpdate`/`applyUpdate`) hoặc tải zip mới chạy `CAI-DAT.ps1`.

## Bảo mật & giới hạn

- Plugin **không lưu token GitHub**; mọi thao tác GitHub đi qua `git`/`gh` đã đăng nhập trên máy. Repo đồng bộ có thể chứa toàn bộ lịch sử chat, memory, đường dẫn máy và **API key trong `opencode.json`** → luôn dùng repo **private**, bật 2FA cho GitHub và kiểm tra `gh auth status`.
- **Chỉ Kéo về/đồng bộ từ repo của chính bạn**: `Kéo về` sẽ ghi `opencode.json`, skill, plugin, memory và DB chat; plugin/script trong repo được nạp khi khởi động lại OpenCode (bề mặt thực thi mã). Không trỏ `repo_url` sang repo lạ hoặc repo public.
- Nếu lỡ để lộ repo config/chat hoặc token: thu hồi/rotate API key và token `gh`, xóa repo/asset công khai, dọn lịch sử git nếu cần. Repo nguồn công khai `kimhanzoo/syncdeck` chỉ chứa mã plugin, installer, tài liệu và `node_modules` chuẩn; **không** chứa `settings.json`, `du_an.json`, `opencode.db`, `auth.json` hay token. Bản zip phát hành cũng loại các file dữ liệu cá nhân này (có kiểm tra tự động khi đóng gói).
- `pushData` mặc định **tắt** vì rất nặng; GitHub giới hạn ~100 MB/file. `opencode.db` lớn được chia chunk 40 MiB + sha256.
- Đồng bộ USB cần USB có đủ dung lượng; không rút USB giữa chừng khi đang chạy.
- Chỉ hỗ trợ Windows; các ổ USB nhận diện qua PowerShell WMI liên kết `Win32_LogicalDisk` ↔ `Win32_DiskDrive` (nhận cả USB HDD/SSD).
- GUI Tkinter dùng để chạy tay/CLI; chức năng chính hằng ngày nằm trong panel OpenCode Desktop.
- Lỗi đóng gói/mở dự án phụ thuộc `git`, toolchain của từng dự án (npm/pip/...) và cấu hình `du_an.json` trên máy đó.
- Bản cũ `opencode-synced` (npm) và `opencode-synced-panel` không còn được nạp; installer dọn giúp; nếu tự cài tay hãy xóa chúng khỏi `plugins/` và `opencode.json`.

## Đóng góp & giấy phép

- Đóng góp: xem [CONTRIBUTING.md](CONTRIBUTING.md).
- Giấy phép MIT: [LICENSE](LICENSE).
- Ghi công upstream `iHildy/opencode-synced` (MIT, Ian Hildebrand) và các thư viện: [NOTICE.md](NOTICE.md).
- Lịch sử thay đổi: [CHANGELOG.md](CHANGELOG.md).
