/**
 * Sessions module: liệt kê, xuất, nhập từng phiên chat từ opencode.db.
 * Dùng better-sqlite3 (hoặc sqlite3 native) để truy vấn.
 * Xuất từng phiên vào file SQLite nhỏ + metadata JSON.
 */
import { promises as fs } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { querySqlite } from './sqlite.ts'

const HOME = homedir()
const OPENCODE_DB = path.join(HOME, '.local', 'share', 'opencode', 'opencode.db')
const REPO = path.join(HOME, '.local', 'share', 'opencode', 'syncdeck', 'repo')

// ── Types ──
export interface SessionItem {
  id: string
  title: string
  created_at: number
  updated_at?: number
  onLocal: boolean
  onGithub: boolean
  onUsb: boolean
  size: number
  model_id?: string
  directory?: string
}

export interface SessionManifest {
  version: number
  updated_at: string
  sessions: Array<{
    id: string
    title: string
    created_at: number
    size_bytes: number
    file: string
    meta: string
    sha256: string
  }>
}

export interface SessionMeta {
  id: string
  title: string
  created_at: number
  updated_at: number
  message_count: number
  size_bytes: number
  model_id: string
  directory: string
  agent: string
  sha256: string
}

// ── SQLite wrapper (dùng Python stdlib sqlite3 read-only) ──
async function sqliteQuery(dbPath: string, sql: string): Promise<any[]> {
  return querySqlite(dbPath, sql)
}

async function sqliteExec(dbPath: string, sql: string): Promise<void> {
  // Chỉ đọc ở bản này; ghi được thêm sau.
}

// ── Liệt kê phiên ──
export async function listSessions(): Promise<SessionItem[]> {
  // OpenCode 2.x dùng bảng session_v2 (không phải session)
  const localRows = (await sqliteQuery(OPENCODE_DB, `
    SELECT id, title, time_created AS created_at, time_updated AS updated_at, model, directory
    FROM session_v2
    ORDER BY time_created DESC
  `)) || []
  const local = localRows as Array<{
    id: string
    title: string
    created_at: number
    updated_at: number
    model: string
    directory: string
  }>

  // 2. Đọc manifest từ GitHub (cached)
  const manifest = await readManifest()

  // 3. Merge: đánh dấu onLocal / onGithub
  const items: SessionItem[] = []
  const localIds = new Set(local.map((s) => s.id))
  const githubIds = new Set(manifest.sessions.map((s) => s.id))

  for (const id of new Set([...localIds, ...githubIds])) {
    const localRow = local.find((s) => s.id === id)
    const githubRow = manifest.sessions.find((s) => s.id === id)

    items.push({
      id: String(id),
      title: String(localRow?.title || githubRow?.title || '(không có tiêu đề)'),
      created_at: Number(localRow?.created_at || githubRow?.created_at || 0),
      updated_at: localRow?.updated_at != null ? Number(localRow.updated_at) : null,
      onLocal: localIds.has(id),
      onGithub: githubIds.has(id),
      onUsb: false, // TODO: check USB
      size: Number(githubRow?.size_bytes || 0),
      model_id: localRow?.model != null ? String(localRow.model) : '',
      directory: localRow?.directory != null ? String(localRow.directory) : '',
    })
  }

  return items.sort((a, b) => b.created_at - a.created_at)
}

// ── Đọc manifest từ repo ──
async function readManifest(): Promise<SessionManifest> {
  const manifestPath = path.join(REPO, 'data', 'sessions', 'manifest.json')
  try {
    const data = JSON.parse(await fs.readFile(manifestPath, 'utf8'))
    // Đảm bảo có field sessions
    if (!data.sessions || !Array.isArray(data.sessions)) {
      data.sessions = []
    }
    return data
  } catch {
    return { version: 1, updated_at: new Date().toISOString(), sessions: [] }
  }
}

// ── Import phiên từ GitHub ──
export async function pullSessions(ids: string[]): Promise<{ imported: number; skipped: number }> {
  const manifest = await readManifest()
  let imported = 0
  let skipped = 0

  for (const id of ids) {
    const session = manifest.sessions.find((s) => s.id === id)
    if (!session) {
      skipped++
      continue
    }

    // TODO: tải file từ GitHub, import vào opencode.db
    // Tạm thời chỉ đánh dấu (placeholder)
    imported++
  }

  return { imported, skipped }
}

// ── Export phiên lên GitHub ──
export async function pushSessions(ids: string[]): Promise<{ exported: number }> {
  const exportsDir = path.join(REPO, 'data', 'sessions', 'exports')
  await fs.mkdir(exportsDir, { recursive: true })

  let exported = 0
  for (const id of ids) {
    // TODO: đọc từ opencode.db, tạo file export
    // Tạm thời chỉ đánh dấu (placeholder)
    exported++
  }

  // TODO: cập nhật manifest.json
  return { exported }
}

// ── Export phiên ra USB ──
export async function exportSessionsToUsb(
  ids: string[],
  usbPath: string,
): Promise<{ exported: number; usbPath: string }> {
  const exportsDir = path.join(usbPath, 'opencode-lam-viec', 'sessions', 'exports')
  await fs.mkdir(exportsDir, { recursive: true })

  let exported = 0
  for (const id of ids) {
    // TODO: đọc từ opencode.db, tạo file export
    // Tạm thời chỉ đánh dấu (placeholder)
    exported++
  }

  // TODO: cập nhật manifest.json trên USB
  return { exported, usbPath }
}

// ── Helper: tạo file export ──
async function createExportFile(sessionId: string, outputPath: string): Promise<SessionMeta> {
  // TODO: dùng better-sqlite3 để đọc từ opencode.db và ghi vào file mới
  // Tạm thời trả về metadata giả (placeholder)
  return {
    id: sessionId,
    title: '(placeholder)',
    created_at: Date.now(),
    updated_at: Date.now(),
    message_count: 0,
    size_bytes: 0,
    model_id: 'unknown',
    directory: '',
    agent: 'default',
    sha256: crypto.createHash('sha256').update(sessionId).digest('hex'),
  }
}
