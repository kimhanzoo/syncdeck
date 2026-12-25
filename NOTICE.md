# Ghi công & giấy phép bên thứ ba

## Tác giả SyncDeck

- **kimhanzoo** — <https://github.com/kimhanzoo>
- Mã nguồn SyncDeck (plugin, GUI Windows, installer, script đóng gói, tài liệu) phát hành theo giấy phép MIT trong `LICENSE`.

## Nguồn cảm hứng / tham khảo cấu trúc

- **iHildy/opencode-synced** — <https://github.com/iHildy/opencode-synced>  
  Tác giả: Ian Hildebrand (hildy.io). Giấy phép MIT.  
  SyncDeck tham khảo ý tưởng và cấu trúc tổ chức đồng bộ cấu hình OpenCode qua GitHub của dự án này; phần panel Psychoscript 1 màn, GUI Windows Tkinter, đồng bộ USB toàn bộ, quản lý dự án, chọn lọc/tách DB chat và quy trình đóng gói được viết lại/điều chỉnh cho SyncDeck.

Nguyên văn giấy phép MIT của iHildy/opencode-synced:

```
MIT License

Copyright (c) 2025 Ian Hildebrand (hildy.io)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Thư viện / công cụ sử dụng

| Thành phần | Giấy phép / vai trò |
|---|---|
| `@opencode/plugin` 2.4.3 | MIT — API plugin Psychoscript của OpenCode Desktop; là dependency runtime, không chỉnh sửa mã nguồn thư viện |
| `@opencode/ui` | API giao diện do OpenCode Desktop cung cấp ở runtime |
| Node.js built-ins (`node:child_process`, `node:fs`, `node:os`, `node:path`, `node:util`) | Dựng sẵn trong runtime Node/Bun của OpenCode |
| Python 3 stdlib (`tkinter`, `sqlite3`, `zipfile`, `hashlib`, `subprocess`, `json`, `pathlib`…) | PSF License — GUI/script Windows, không cần pip install |
| Git | GPLv2 — công cụ ngoài, gọi qua CLI |
| GitHub CLI (`gh`) | MIT — công cụ ngoài, gọi qua CLI (tùy chọn, panel có thể cài/đăng nhập) |
| PowerShell | Có sẵn trên Windows — installer, quét ổ USB, device flow/restart |
| `solid-js`, `typescript`, `vite`, `vite-plugin-solid` | DevDependencies phục vụ build/test plugin |
