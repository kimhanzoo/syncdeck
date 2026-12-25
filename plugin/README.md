# SyncDeck Panel

Plugin Psychoscript (contract 1.22) gắn vào OpenCode Desktop 2.x: đồng bộ cấu hình, kỹ năng, bộ nhớ, lịch sử chat và dự án qua **GitHub** và **USB**.

Tài liệu đầy đủ, hướng dẫn cài đặt, cách dùng, cấu trúc dữ liệu và giấy phép: xem [README gốc](../README.md) của repo.

## Thành phần

| File | Vai trò |
|---|---|
| `index.ts` | Server part: đăng ký RPC `syncdeck`, gọi git/Python, quét ổ USB, quản lý tác vụ nền và tiến độ |
| `ui/init.ts` | Panel `Ctrl+Shift+Y`: trạng thái repo, phiên chat, dự án, USB; nút Đẩy lên / Kéo về / Xuất ra USB / Nhập từ USB |
| `ui/settings.ts` | Trang Settings → Plugins → SyncDeck: tự động, kho GitHub, dọn phiên rác, tùy chọn đẩy |
| `src/rpc.ts` | Định nghĩa schema RPC (input/output) |
| `src/python.ts` | Tự động tìm Python 3 trên Windows |
| `src/sessions/index.ts` | Liệt kê/nạp/xuất phiên chat từ `opencode.db` |
| `src/sessions/sqlite.ts` | Truy vấn SQLite read-only qua Python stdlib |
| `src/update/index.ts` | Kiểm tra/cập nhật từ GitHub Releases của `kimhanzoo/syncdeck` |
| `src/update/migrate.ts` | Chuẩn hóa `settings.json` (schemaVersion 1 → 3) |
| `tests/integration.test.ts` | Test tích hợp (schema, git repo, USB, sessions, update) |

## Chạy thử / test

```powershell
cd plugin
npm ci
npm run build
.\node_modules\.bin\esbuild.cmd tests/integration.test.ts --bundle --platform=node --format=esm `
  --outfile="$env:TEMP\syncdeck-test.mjs" --external:better-sqlite3
node "$env:TEMP\syncdeck-test.mjs"
```

Lưu ý: plugin cần thư mục `node_modules/@opencode/plugin` và `@opencode/ui` do OpenCode Desktop cung cấp/đóng gói kèm bản phát hành. Khi build zip phát hành, dùng `scripts/build-zip.py`.
