/**
 * Migrate module: kiểm tra schema version và migrate dữ liệu khi cần.
 * Schema version lưu trong settings.json hoặc manifest files.
 * Cơ chế: đọc version → so sánh → chạy migrate functions → cập nhật version.
 */
import { promises as fs } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'

const HOME = homedir()
const SETTINGS = path.join(HOME, '.config', 'opencode', 'syncdeck-win', 'settings.json')

// ── Schema versions ──
// 1.0: version đầu tiên (không có field schemaVersion)
// 1.1: thêm transport, exportMode, heavyMode
// 1.2: thêm autoCheckUpdate
const CURRENT_SCHEMA_VERSION = 3

export interface MigrateResult {
  fromVersion: number
  toVersion: number
  migrated: boolean
  log: string[]
}

// ── Kiểm tra và migrate nếu cần ──
export async function migrateIfNeeded(): Promise<MigrateResult> {
  const log: string[] = []
  const currentVersion = await readSchemaVersion()
  const fromVersion = currentVersion

  if (currentVersion >= CURRENT_SCHEMA_VERSION) {
    log.push(`Schema đã ở version ${currentVersion}, không cần migrate.`)
    return { fromVersion, toVersion: currentVersion, migrated: false, log }
  }

  log.push(`Schema version hiện tại: ${currentVersion}, cần lên ${CURRENT_SCHEMA_VERSION}`)

  // Chạy migrate functions theo thứ tự
  if (currentVersion < 2) {
    log.push('[...] Migrate 1.0 → 1.1: thêm transport, exportMode, heavyMode')
    await migrateToV2()
  }

  if (currentVersion < 3) {
    log.push('[...] Migrate 1.1 → 1.2: thêm autoCheckUpdate')
    await migrateToV3()
  }

  // Cập nhật version
  await writeSchemaVersion(CURRENT_SCHEMA_VERSION)
  log.push(`[OK] Đã migrate lên version ${CURRENT_SCHEMA_VERSION}`)

  return { fromVersion, toVersion: CURRENT_SCHEMA_VERSION, migrated: true, log }
}

// ── Đọc schema version từ settings.json ──
async function readSchemaVersion(): Promise<number> {
  try {
    const settings = JSON.parse(await fs.readFile(SETTINGS, 'utf8'))
    return settings.schemaVersion || 1
  } catch {
    return 1 // default version đầu tiên
  }
}

// ── Ghi schema version vào settings.json ──
async function writeSchemaVersion(version: number): Promise<void> {
  let settings: any = {}
  try {
    settings = JSON.parse(await fs.readFile(SETTINGS, 'utf8'))
  } catch {
    /* file chưa tồn tại, tạo mới */
  }
  settings.schemaVersion = version
  await fs.writeFile(SETTINGS, JSON.stringify(settings, null, 2), 'utf8')
}

// ── Migrate 1.0 → 1.1: thêm transport, exportMode, heavyMode ──
async function migrateToV2(): Promise<void> {
  let settings: any = {}
  try {
    settings = JSON.parse(await fs.readFile(SETTINGS, 'utf8'))
  } catch {
    /* tạo mới */
  }

  // Thêm fields mới với giá trị mặc định
  if (settings.transport === undefined) settings.transport = 'github'
  if (settings.exportMode === undefined) settings.exportMode = 'all'
  if (settings.heavyMode === undefined) settings.heavyMode = 'usb'

  await fs.writeFile(SETTINGS, JSON.stringify(settings, null, 2), 'utf8')
}

// ── Migrate 1.1 → 1.2: thêm autoCheckUpdate ──
async function migrateToV3(): Promise<void> {
  let settings: any = {}
  try {
    settings = JSON.parse(await fs.readFile(SETTINGS, 'utf8'))
  } catch {
    /* tạo mới */
  }

  if (settings.autoCheckUpdate === undefined) settings.autoCheckUpdate = true

  await fs.writeFile(SETTINGS, JSON.stringify(settings, null, 2), 'utf8')
}

// ── Kiểm tra version mà không migrate ──
export async function checkSchemaVersion(): Promise<{ current: number; latest: number; needsMigrate: boolean }> {
  const current = await readSchemaVersion()
  return {
    current,
    latest: CURRENT_SCHEMA_VERSION,
    needsMigrate: current < CURRENT_SCHEMA_VERSION,
  }
}
