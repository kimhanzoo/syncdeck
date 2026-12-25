# Đóng góp cho SyncDeck

Cảm ơn bạn muốn đóng góp! Mọi PR/issue đều được chào đón (bằng tiếng Việt hoặc tiếng Anh).

## Quy ước chung

- Code, comment, chữ trên UI: **tiếng Việt**; tên hàm/biến: **tiếng Anh**.
- Ưu tiên module nhỏ, một trách nhiệm. Không thêm dependency nếu thư viện chuẩn hoặc thư viện đã có làm được.
- Không commit dữ liệu cá nhân: `settings.json`, `du_an.json`, `opencode.db`, token, `.sync.lock`, `node_modules`.
- Giữ tương thích Windows (đường dẫn có dấu cách/tiếng Việt, PowerShell, `git`/`gh` CLI). Dự án hiện chỉ hỗ trợ Windows 10/11 + OpenCode Desktop 2.x.

## Cấu trúc repo

| Thư mục | Nội dung |
|---|---|
| `plugin/` | Plugin Psychoscript (`index.ts`, `ui/`, `src/`, `tests/`) |
| `win/` | GUI Tkinter + script Python (không kèm dữ liệu cá nhân; có file `.example.json`) |
| `installer/` | `CAI-DAT.ps1` + hướng dẫn cài |
| `scripts/` | `build-zip.py` tạo gói phát hành |
| `docs/` | Kiến trúc, RPC, schema phiên chat |

## Quy trình phát triển

```powershell
git clone https://github.com/kimhanzoo/syncdeck.git
cd syncdeck\plugin
npm ci
npm run build
```

Chạy test tích hợp (trên Windows, cần Python + git):

```powershell
cd plugin
.\node_modules\.bin\esbuild.cmd tests/integration.test.ts --bundle --platform=node --format=esm `
  --outfile="$env:TEMP\syncdeck-test.mjs" --external:better-sqlite3
node "$env:TEMP\syncdeck-test.mjs"
```

Đóng gói thử (cần `node_modules` có `@opencode/plugin`):

```powershell
python scripts/build-zip.py --node-modules plugin\node_modules
```

## Trước khi gửi PR

1. Chạy `python -m py_compile win\*.py installer\...` (với Python) và esbuild/vite build plugin không lỗi.
2. Chạy test tích hợp; nêu rõ kết quả trong mô tả PR.
3. Chỉ sửa đúng phạm vi vấn đề; cập nhật `CHANGELOG.md` nếu thay đổi hành vi/API.
4. Không đưa dữ liệu cá nhân/máy thật vào ảnh, log hay file cấu hình mẫu.

## Báo lỗi

Mở issue kèm: phiên bản Windows + OpenCode Desktop + SyncDeck, bước tái hiện, log liên quan (che token/đường dẫn cá nhân nếu cần). Lỗi đồng bộ mạng nên gửi kèm output `python %USERPROFILE%\.config\opencode\syncdeck-win\sync_gui.py --cli track` (nếu có).
