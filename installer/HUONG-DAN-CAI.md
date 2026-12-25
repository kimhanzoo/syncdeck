# Hướng dẫn cài SyncDeck

## 1. Yêu cầu

- Windows 10/11
- OpenCode Desktop 2.x (Psychoscript, contract >= 1.22)
- `git` trong PATH
- GitHub CLI `gh` (khuyến nghị; panel có nút cài/đăng nhập, hoặc tự chạy `gh auth login`)
- Python 3 (có Tkinter). Plugin + installer tự tìm Python; nếu cài ở vị trí lạ, đặt biến môi trường `SYNCDECK_PYTHON` trỏ tới `python.exe`.

## 2. Giải nén và cài

1. Tải `syncdeck-package.zip` từ trang **Releases** của repo `kimhanzoo/syncdeck`.
2. Giải nén ra một thư mục tạm (không chạy trực tiếp trong file zip).
3. Chuột phải `CAI-DAT.ps1` → **Run with PowerShell**.

Script sẽ:
- Chép `plugin\` (kèm `node_modules`) → `%USERPROFILE%\.config\opencode\plugins\syncdeck\`
- Chép `win\` → `%USERPROFILE%\.config\opencode\syncdeck-win\` (giữ nguyên `settings.json`, `du_an.json` của máy này)
- Nếu máy từng dùng bản cũ `opencode-synced` / `opencode-synced-panel`: chuyển `settings.json`, `du_an.json`, repo local (`~\.local\share\opencode\opencode-synced\repo` → `...\syncdeck\repo`) rồi gỡ thư mục cũ để tránh nạp trùng plugin.
- Kiểm tra `git`, `gh`, Python và in cảnh báo nếu còn thiếu.

## 3. Mở lần đầu

1. Mở/khởi động lại OpenCode Desktop, bật plugin **SyncDeck** khi được hỏi.
2. `Ctrl+Shift+Y` (hoặc nút **Sync** trên titlebar) để mở panel.
3. Nếu chưa có `gh` → bấm **Cài GitHub CLI**; chưa đăng nhập → bấm **Đăng nhập GitHub** (device flow, mã hiện và tự copy);
   chưa có repo → bấm **Tạo repo & đẩy lên** (tạo repo private `<tài khoản>/my-opencode-config`), hoặc chỉ cần bấm **Đẩy lên GitHub** — plugin tự tạo repo private nếu chưa có.
4. Các lần sau dùng 4 nút: **Đẩy lên GitHub**, **Kéo về**, **Xuất ra USB**, **Nhập từ USB**.

## 4. Tùy chỉnh

- `%USERPROFILE%\.config\opencode\syncdeck-win\settings.json`: cấu hình tự động/đẩy (xem README chính).
- `%USERPROFILE%\.config\opencode\syncdeck-win\du_an.json`: danh sách dự án làm việc của riêng bạn (copy từ `du_an.example.json` rồi sửa).
- Repo GitHub: Settings → Plugins → SyncDeck → **KHO GITHUB** (để trống = tự theo tài khoản `gh` đang đăng nhập).

Chi tiết đầy đủ: xem `README.md` trên https://github.com/kimhanzoo/syncdeck
