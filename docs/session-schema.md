# Schema phiên chat (Session Schema)

> Các ID, tên phiên và đường dẫn trong tài liệu này chỉ là ví dụ giả lập.

Tài liệu này mô tả cách lưu trữ và truy vấn phiên chat OpenCode, để plugin có thể liệt kê, xuất, và nạp từng phiên riêng lẻ.

---

## 1. Cấu trúc opencode.db (SQLite)

`opencode.db` nằm tại `~/.local/share/opencode/opencode.db`. Đây là database chính của OpenCode, chứa toàn bộ lịch sử chat.

### Bảng `session_v2` (OpenCode 2.x — bảng thật)

```sql
CREATE TABLE session_v2 (
  id            TEXT PRIMARY KEY,         -- "ses_example_0001"
  project_id    TEXT,
  workspace_id  TEXT,
  parent_id     TEXT,
  fork_session_id TEXT,
  slug          TEXT,
  directory     TEXT,
  path          TEXT,
  title         TEXT,
  version       TEXT,
  summary_additions INTEGER,
  summary_deletions INTEGER,
  summary_files INTEGER,
  summary_diffs INTEGER,
  metadata      TEXT,
  cost          REAL,
  tokens_input  INTEGER,
  tokens_output INTEGER,
  model         TEXT,
  agent         TEXT,
  time_created  INTEGER NOT NULL,         -- timestamp Unix milliseconds
  time_updated  INTEGER NOT NULL,
  time_busy     INTEGER,
  time_idle     INTEGER,
  time_viewed   INTEGER,
  time_archived INTEGER,
  time_suspended INTEGER
);
```

> Lưu ý: OpenCode 1.x dùng bảng `session` (`created_at`, `model_id`); OpenCode 2.x dùng `session_v2` (`time_created`, `model`). Plugin đọc theo schema 2.x, fallback sang 1.x nếu có bảng `session`.

### Bảng `session_message` (thay cho `message`)

```sql
CREATE TABLE session_message (
  id           TEXT PRIMARY KEY,
  session_id   TEXT NOT NULL,
  type         TEXT NOT NULL,            -- "user", "assistant"
  seq          INTEGER,
  time_created INTEGER NOT NULL,
  time_updated INTEGER NOT NULL,
  data         TEXT                      -- JSON nội dung tin nhắn
);

CREATE INDEX idx_session_message_session ON session_message(session_id);
```

### Bảng `session_part` (thay cho `part`)

```sql
CREATE TABLE session_part (
  message_id   TEXT NOT NULL,
  session_id   TEXT NOT NULL,
  ordinal      INTEGER,
  type         TEXT NOT NULL,            -- "text", "reasoning", "tool-call", "tool-result", ...
  call_id      TEXT,
  time_created INTEGER NOT NULL,
  time_updated INTEGER NOT NULL,
  data         TEXT                      -- JSON nội dung part
);

CREATE INDEX idx_session_part_session ON session_part(session_id);
```

### Các bảng khác (không liên quan trực tiếp đến phiên)

- `session_attachment`: file đính kèm.
- `session_memory`: ghi chú bộ nhớ.
- `credential`: thông tin đăng nhập provider.
- `storage.session`, `storage.message`, `storage.part`: blob storage (không dùng trong plugin).

---

## 2. Định dạng xuất phiên (Export Format)

Khi xuất một phiên riêng lẻ, plugin tạo file SQLite nhỏ chỉ chứa dữ liệu của phiên đó.

### File: `exports/<session_id>.sqlite`

**Schema**: giống `opencode.db` nhưng chỉ chứa 4 bảng trên, và chỉ dòng liên quan đến `session_id`.

**Cách tạo**:
```sql
-- Mở opencode.db (read-only)
ATTACH 'exports/<session_id>.sqlite' AS export_db;

-- Copy session
INSERT INTO export_db.session
SELECT * FROM session WHERE id = '<session_id>';

-- Copy messages
INSERT INTO export_db.message
SELECT * FROM message WHERE session_id = '<session_id>';

-- Copy parts
INSERT INTO export_db.part
SELECT * FROM part WHERE message_id IN (
  SELECT id FROM message WHERE session_id = '<session_id>'
);

-- Copy diffs
INSERT INTO export_db.session_diff
SELECT * FROM session_diff WHERE session_id = '<session_id>';
```

**Kích thước**: thường 10KB–5MB mỗi phiên (tùy độ dài).

### File metadata: `exports/<session_id>.meta.json`

```json
{
  "id": "ses_example_0002",
  "title": "Thiết kế kiến trúc SyncDeck",
  "created_at": 1735027200000,
  "updated_at": 1735030800000,
  "message_count": 42,
  "size_bytes": 524288,
  "model_id": "opencode/qwen3.7-plus",
  "directory": "C:\\Users\\you\\Documents\\my-project",
  "agent": "default",
  "sha256": "abc123..."
}
```

**Mục đích**: hiển thị nhanh trong UI mà không cần mở file SQLite.

---

## 3. Manifest trên GitHub

### File: `data/sessions/manifest.json`

Liệt kê tất cả phiên đã xuất lên GitHub.

```json
{
  "version": 1,
  "updated_at": "2026-12-24T10:00:00Z",
  "sessions": [
    {
      "id": "ses_example_0002",
      "title": "Thiết kế kiến trúc",
      "created_at": 1735027200000,
      "size_bytes": 524288,
      "file": "exports/ses_example_0002.sqlite",
      "meta": "exports/ses_example_0002.meta.json",
      "sha256": "abc123..."
    },
    {
      "id": "ses_example_0003",
      "title": "Sửa lỗi USB",
      "created_at": 1735030800000,
      "size_bytes": 102400,
      "file": "exports/ses_example_0003.sqlite",
      "meta": "exports/ses_example_0003.meta.json",
      "sha256": "def456..."
    }
  ]
}
```

### Thư mục: `data/sessions/exports/`

Chứa các file `.sqlite` và `.meta.json` cho từng phiên.

---

## 4. Truy vấn từ UI

### Liệt kê phiên (local + GitHub)

```ts
async function listSessions(): Promise<SessionItem[]> {
  // 1. Đọc local sessions từ opencode.db
  const local = db.prepare(`
    SELECT id, title, created_at, updated_at, model_id, directory
    FROM session
    ORDER BY created_at DESC
  `).all() as SessionRow[];

  // 2. Đọc manifest từ GitHub (cached)
  const manifest = await readManifest(); // từ repo hoặc cache

  // 3. Merge: đánh dấu onLocal / onGithub
  const items: SessionItem[] = [];
  const localIds = new Set(local.map(s => s.id));
  const githubIds = new Set(manifest.sessions.map(s => s.id));

  for (const id of new Set([...localIds, ...githubIds])) {
    const localRow = local.find(s => s.id === id);
    const githubRow = manifest.sessions.find(s => s.id === id);

    items.push({
      id,
      title: localRow?.title || githubRow?.title || '(không có tiêu đề)',
      created_at: localRow?.created_at || githubRow?.created_at || 0,
      onLocal: localIds.has(id),
      onGithub: githubIds.has(id),
      size: githubRow?.size_bytes || 0,
    });
  }

  return items.sort((a, b) => b.created_at - a.created_at);
}
```

### Import phiên từ GitHub

```ts
async function importSession(id: string): Promise<void> {
  // 1. Đọc manifest để lấy đường dẫn file
  const manifest = await readManifest();
  const session = manifest.sessions.find(s => s.id === id);
  if (!session) throw new Error(`Không tìm thấy phiên ${id} trên GitHub`);

  // 2. Tải file SQLite từ repo
  const fileContent = await gitShow(`data/sessions/${session.file}`);

  // 3. Ghi vào file tạm
  const tmpPath = path.join(tmpDir(), `${id}.sqlite`);
  fs.writeFileSync(tmpPath, fileContent);

  // 4. Mở opencode.db và import
  const db = new Database(OPENCODE_DB);
  db.exec(`ATTACH '${tmpPath}' AS import_db`);

  // Copy session (nếu chưa có)
  db.exec(`
    INSERT OR IGNORE INTO session
    SELECT * FROM import_db.session
  `);

  // Copy messages
  db.exec(`
    INSERT OR IGNORE INTO message
    SELECT * FROM import_db.message
    WHERE session_id = '${id}'
  `);

  // Copy parts
  db.exec(`
    INSERT OR IGNORE INTO part
    SELECT * FROM import_db.part
    WHERE message_id IN (
      SELECT id FROM import_db.message WHERE session_id = '${id}'
    )
  `);

  // Copy diffs
  db.exec(`
    INSERT OR IGNORE INTO session_diff
    SELECT * FROM import_db.session_diff
    WHERE session_id = '${id}'
  `);

  db.exec('DETACH import_db');
  db.close();

  // 5. Xóa file tạm
  fs.unlinkSync(tmpPath);
}
```

### Export phiên lên GitHub

```ts
async function exportSession(id: string): Promise<void> {
  // 1. Tạo file SQLite xuất
  const exportPath = path.join(repoDir, 'data', 'sessions', 'exports', `${id}.sqlite`);
  const metaPath = path.join(repoDir, 'data', 'sessions', 'exports', `${id}.meta.json`);

  const db = new Database(OPENCODE_DB);
  db.exec(`ATTACH '${exportPath}' AS export_db`);

  // Tạo bảng
  db.exec(`
    CREATE TABLE export_db.session AS SELECT * FROM session WHERE id = '${id}';
    CREATE TABLE export_db.message AS SELECT * FROM message WHERE session_id = '${id}';
    CREATE TABLE export_db.part AS SELECT * FROM part WHERE message_id IN (
      SELECT id FROM message WHERE session_id = '${id}'
    );
    CREATE TABLE export_db.session_diff AS SELECT * FROM session_diff WHERE session_id = '${id}';
  `);

  db.exec('DETACH export_db');

  // 2. Tạo file metadata
  const row = db.prepare(`
    SELECT *, (SELECT COUNT(*) FROM message WHERE session_id = '${id}') AS message_count
    FROM session WHERE id = '${id}'
  `).get() as SessionRow & { message_count: number };

  const size = fs.statSync(exportPath).size;
  const sha256 = crypto.createHash('sha256').update(fs.readFileSync(exportPath)).digest('hex');

  const meta = {
    id: row.id,
    title: row.title,
    created_at: row.created_at,
    updated_at: row.updated_at,
    message_count: row.message_count,
    size_bytes: size,
    model_id: row.model_id,
    directory: row.directory,
    agent: row.agent,
    sha256,
  };

  fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2));

  // 3. Cập nhật manifest
  await updateManifest(id, meta);

  // 4. Commit + push
  await gitAdd(['data/sessions/exports']);
  await gitCommit(`sync: export session ${id}`);
  await gitPush();
}
```

---

## 5. USB export format

Khi xuất phiên ra USB, plugin tạo cấu trúc tương tự repo GitHub.

### Thư mục: `<USB>/opencode-lam-viec/sessions/`

```
sessions/
├── manifest.json
└── exports/
    ├── ses_example_0002.sqlite
    ├── ses_example_0002.meta.json
    ├── ses_example_0003.sqlite
    └── ses_example_0003.meta.json
```

### Manifest USB: `<USB>/opencode-lam-viec/sessions/manifest.json`

Giống manifest GitHub, thêm trường `usb_path`:

```json
{
  "version": 1,
  "updated_at": "2026-12-24T10:00:00Z",
  "usb_path": "E:\\opencode-lam-viec",
  "sessions": [...]
}
```

---

## 6. An toàn & backup

### Trước khi ghi opencode.db

- Tạo backup: `opencode.db.bak-<timestamp>`.
- Mở database ở chế độ WAL (Write-Ahead Logging) để tránh lock.
- Dùng transaction để đảm bảo atomicity.

### Khi import phiên

- Kiểm tra session_id đã tồn tại chưa → nếu có, bỏ qua (không ghi đè).
- Kiểm tra checksum của file export → nếu sai, từ chối import.
- Sau khi import, vacuum database để giải phóng không gian.

### Khi xuất phiên

- Xuất ra file tạm trước, rồi copy vào repo.
- Nếu lỗi giữa chừng, file tạm bị xóa, repo không bị ảnh hưởng.

---

## 7. Kích thước & hiệu năng

### Kích thước ước tính

- 1 phiên trung bình: 10KB–5MB (tùy độ dài).
- 100 phiên: 1–500MB.
- Manifest: 10KB (1000 phiên).

### Hiệu năng

- Liệt kê 1000 phiên: <100ms (đọc từ manifest cache).
- Import 1 phiên (5MB): <1s.
- Export 1 phiên (5MB): <1s.

### Giới hạn

- Không xuất phiên >100MB (quá nặng, nên dùng chunk).
- Không import quá 10 phiên cùng lúc (tránh lock database).

---

## 8. Tương thích

### OpenCode v1 vs v2

- Schema `opencode.db` giống nhau giữa v1 và v2.
- Plugin chỉ cần đọc 4 bảng: `session`, `message`, `part`, `session_diff`.
- Không phụ thuộc vào version OpenCode.

Nếu schema thay đổi trong tương lai:
- Plugin kiểm tra version của `opencode.db` (nếu có).
- Nếu version mới, chạy migration script.
- Nếu không tương thích, cảnh báo user.

---

## Kết luận

Schema phiên chat dựa trên `opencode.db` (SQLite), xuất từng phiên vào file SQLite nhỏ, lưu lên GitHub và USB. UI liệt kê, chọn lọc, import/export từng phiên dễ dàng. An toàn với backup + checksum + transaction.

Tài liệu liên quan:
- `architecture.md`: kiến trúc tổng thể.
- `api-sync.md`: API RPC của plugin.
