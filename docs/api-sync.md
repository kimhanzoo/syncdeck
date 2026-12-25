# RPC API — SyncDeck

Plugin đăng ký RPC id **`syncdeck`**. UI gọi qua `Server.RpcAsync('syncdeck', method, data, { server: 'local' })`.

```ts
const res = await Server.RpcAsync('syncdeck', 'status', {}, { server: 'local' })
// res.json.output (hoặc res.json) chứa kết quả; lỗi HTTP/RPC trả res.ok = false
```

Schema đầy đủ (input/output, required, additionalProperties) nằm tại [`plugin/src/rpc.ts`](../plugin/src/rpc.ts).

## Nhóm method

### Trạng thái & dữ liệu

| Method | Mô tả |
|---|---|
| `status` | Nhánh, commit cuối, số file chưa đẩy, ahead/behind của repo local |
| `track` | Các nhóm dữ liệu trên repo (config, GUI, dự án, chat, state, transcripts) kèm file/size/trạng thái |
| `memory` | Thống kê `MEMORY.md`/`LESSONS.md` |
| `projects` | Danh sách dự án từ `du_an.json` + trạng thái git |
| `preview` | Xem trước repo GitHub (behind/ahead) và các ổ USB có bản sao lưu |
| `getSettings` / `saveSettings` | Đọc/lưu `syncdeck-win/settings.json` (giữ các khóa schema cũ) |

### GitHub auth & khởi động lại

| Method | Mô tả |
|---|---|
| `authStatus` | Kiểm tra `gh` cài/đăng nhập/repo tồn tại; trạng thái device flow |
| `githubLogin` | Bắt đầu device flow; trả mã xác thực (đã copy clipboard + mở trình duyệt) |
| `githubCopy` / `githubOpen` | Copy mã / mở lại trang xác thực |
| `githubInstall` | Mở cửa sổ PowerShell cài GitHub CLI bằng winget |
| `githubSetup` | Tạo repo private nếu chưa có rồi bắt đầu `push` (xem thêm: push/pull cũng tự tạo repo qua `sync_gui.py`) |
| `restartApp` | Khởi động lại OpenCode Desktop (WMI tách tiến trình) |

### Tác vụ nền

| Method | Mô tả |
|---|---|
| `start` | `{ method, data }`: chạy nền `push`, `pull`, `donggoi`, `usbSave`, `usbOpen`, `cleanTrash`; trả ngay `{ ok, log, at }` |
| `pull`, `push`, `donggoi`, `usbSave`, `usbOpen` | Shortcut tương ứng |
| `progress` | Snapshot tiến độ `{ id, running, kind, done, total, pct, text, log, ok, finished }` |
| `cancel` | Dừng tác vụ hiện tại (kill cây tiến trình, xóa `.sync.lock`) |
| `usbDrives` | Danh sách ổ USB D–Z kèm tên ổ và `hasFolder` (`opencode-lam-viec`) |

### Phiên chat

| Method | Mô tả |
|---|---|
| `listSessions` | Danh sách phiên trong `opencode.db` + cờ `onLocal/onGithub/onUsb` |
| `pullSessions` | Nạp các phiên theo `ids` từ repo/USB (trả `imported`, `skipped`) |
| `pushSessions` | Xuất các phiên theo `ids` lên repo (trả `exported`) |
| `exportSessionsToUsb` | Xuất các phiên theo `ids` vào `usbPath` |

### Cập nhật & schema

| Method | Mô tả |
|---|---|
| `checkUpdate` | So version hiện tại với release mới nhất của `kimhanzoo/syncdeck` |
| `applyUpdate` | Tải `syncdeck-package.zip` mới, chạy `CAI-DAT.ps1` (giữ dữ liệu máy này) |
| `checkSchemaVersion` | Đọc `schemaVersion` trong settings và cho biết có cần migrate |
| `migrateSchema` | Chuẩn hóa settings lên schema mới nhất (hiện v3) |

## Ví dụ

```ts
await Server.RpcAsync('syncdeck', 'start', { method: 'push', data: {} }, { server: 'local' })
const pr = await Server.RpcAsync('syncdeck', 'progress', {}, { server: 'local' })
const res = await Server.RpcAsync('syncdeck', 'cancel', {}, { server: 'local' })
```
