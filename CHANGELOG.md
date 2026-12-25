# Changelog

## [1.0.1] - 2026-12-25

### Cải thiện

- **Tự tạo repo GitHub private khi chưa có:** bấm **Đẩy lên GitHub** (hoặc **Kéo về**) sau khi đăng nhập `gh` — plugin tự chạy `gh repo create <login>/my-opencode-config --private` và khởi tạo repo local, không bắt buộc bấm nút thiết lập trước.
- **Kéo về trên repo trống:** báo rõ chưa có dữ liệu đồng bộ và hướng dẫn bấm **Đẩy lên GitHub** ở máy đầu tiên (không tạo commit rỗng/lỗi).
- **Đẩy lần đầu:** bỏ `git pull` thừa trên repo GitHub mới tạo (chưa có nhánh `main`).
- Dọn code chết legacy (`ensure_repo(...) if False`) trong `sync_gui.py`.
- Bổ sung kiểm tra `repo_url` dạng `https://github.com/<owner>/<repo>.git` hoặc SSH trước khi tự tạo repo.

## [1.0.0] - 2026-12-25

Bản phát hành công khai đầu tiên của **SyncDeck** (đổi tên từ bản thử nghiệm nội bộ `opencode-synced-panel`).

### Thêm mới

- Panel Psychoscript 1 màn (`Ctrl+Shift+Y`): 4 nút chính **Đẩy lên GitHub / Kéo về / Xuất ra USB / Nhập từ USB**, tiến độ + **Dừng** tác vụ, làm mới, mở Cài đặt.
- Đồng bộ gộp lên GitHub: cấu hình, kỹ năng, bộ nhớ, lịch sử chat (chia chunk 40 MiB + sha256), danh mục dự án; tùy chọn kèm code dự án (`pushCode`, mặc định bật) và kèm data/thư viện (`pushData`, mặc định tắt).
- GUI Windows Tkinter (`sync_gui.py`) + CLI cho pull/push/track/settings; giữ `settings.json`/`du_an.json` riêng của từng máy khi kéo về.
- USB toàn bộ: cấu hình + `opencode.db` + từng dự án (kèm `.git`, data, thư viện) qua `usb_lam_viec.py`, có `trang_thai.json`.
- Quản lý dự án: `duan_sync.py` đóng gói (commit WIP + push) / mở máy khác (clone + cài thư viện) theo `du_an.json`.
- Đăng nhập GitHub ngay trong panel bằng device flow + nút cài `gh` + tạo repo private `my-opencode-config`.
- Tự động đẩy khi có thay đổi (debounce ~10 giây, tối thiểu 5 phút giữa 2 lần đẩy, chế độ tức thì/định kỳ) và tự xuất USB khi cắm.
- Dọn phiên rác khỏi `opencode.db` (có backup `.ban-cu`).
- Gộp DB chat an toàn WAL, gộp project trùng worktree và bỏ trạng thái archived khi đưa về máy mới.
- Tự động tìm Python 3 trên Windows (`SYNCDECK_PYTHON` → vị trí cài phổ biến → `py -3` → PATH).
- Cài đặt/cập nhật qua `CAI-DAT.ps1`; tự động migrate dữ liệu từ bản cũ (`opencode-synced-panel` / `opencode-synced-win` / repo cũ).
- Kiểm tra cập nhật qua GitHub Releases của `kimhanzoo/syncdeck`; đóng gói bằng `scripts/build-zip.py`.
- Tài liệu đầy đủ: README, kiến trúc, RPC, schema phiên chat, giấy phép MIT + ghi công upstream.

### Thay đổi so với bản nội bộ cũ

- Đổi id plugin/RPC/settings thành `syncdeck`; thư mục `plugins/syncdeck`, `syncdeck-win`, repo `~/.local/share/opencode/syncdeck/repo`.
- Bỏ phụ thuộc plugin npm `opencode-synced` và cơ chế vá cache npm cũ.
- Bỏ mã tự cập nhật kiểu vendor upstream; thay bằng tải `syncdeck-package.zip` từ release và chạy installer.
