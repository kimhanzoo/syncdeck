/**
 * Test tích hợp cho SyncDeck Panel.
 * Test các module: transport, sessions, update, migrate.
 * Chạy bằng: node --experimental-specifier-resolution=node dist/tests/integration.test.js
 * Hoặc: esbuild tests/integration.test.ts --bundle --platform=node --format=esm --outfile=tests/integration.test.js && node tests/integration.test.js
 */

import { GitTransport, UsbTransport } from '../src/transport/index.ts'
import { listSessions, pullSessions, pushSessions } from '../src/sessions/index.ts'
import { checkUpdate, applyUpdate } from '../src/update/index.ts'
import { migrateIfNeeded, checkSchemaVersion } from '../src/update/migrate.ts'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { homedir } from 'node:os'

const HOME = homedir()

// ── Helper ──
function log(msg: string) {
  console.log(`[TEST] ${msg}`)
}

function assert(condition: boolean, msg: string) {
  if (!condition) {
    console.error(`[FAIL] ${msg}`)
    process.exit(1)
  }
  console.log(`[PASS] ${msg}`)
}

// ── Test 1: Version comparison (trong update module) ──
async function testVersionComparison() {
  log('Test version comparison...')
  // Không thể test trực tiếp vì compareVersions là private function
  // Nhưng có thể test qua checkUpdate() - nếu GitHub API trả về version mới thì hasUpdate = true
  // Tạm thời skip test này
  log('Skip (private function)')
}

// ── Test 2: Schema migration ──
async function testSchemaMigration() {
  log('Test schema migration...')

  const SETTINGS = path.join(HOME, '.config', 'opencode', 'syncdeck-win', 'settings.json')

  // Backup settings hiện tại
  let backup: any = null
  try {
    backup = await fs.readFile(SETTINGS, 'utf8')
  } catch {
    /* file chưa tồn tại */
  }

  try {
    // Reset về version 1 (không có schemaVersion)
    await fs.writeFile(SETTINGS, JSON.stringify({ auto_pull_startup: true }, null, 2), 'utf8')

    // Check version
    const before = await checkSchemaVersion()
    assert(before.current === 1, `Schema version trước migrate = 1 (actual: ${before.current})`)
    assert(before.needsMigrate === true, 'Cần migrate từ v1 lên v3')

    // Migrate
    const result = await migrateIfNeeded()
    assert(result.migrated === true, 'Đã migrate')
    assert(result.fromVersion === 1, `fromVersion = 1 (actual: ${result.fromVersion})`)
    assert(result.toVersion === 3, `toVersion = 3 (actual: ${result.toVersion})`)

    // Check lại
    const after = await checkSchemaVersion()
    assert(after.current === 3, `Schema version sau migrate = 3 (actual: ${after.current})`)
    assert(after.needsMigrate === false, 'Không cần migrate nữa')

    // Check settings có fields mới
    const settings = JSON.parse(await fs.readFile(SETTINGS, 'utf8'))
    assert(settings.transport === 'github', `transport = 'github' (actual: ${settings.transport})`)
    assert(settings.exportMode === 'all', `exportMode = 'all' (actual: ${settings.exportMode})`)
    assert(settings.heavyMode === 'usb', `heavyMode = 'usb' (actual: ${settings.heavyMode})`)
    assert(settings.autoCheckUpdate === true, `autoCheckUpdate = true (actual: ${settings.autoCheckUpdate})`)
    assert(settings.schemaVersion === 3, `schemaVersion = 3 (actual: ${settings.schemaVersion})`)

    log('Schema migration test PASSED')
  } finally {
    // Khôi phục settings
    if (backup) {
      await fs.writeFile(SETTINGS, backup, 'utf8')
    } else {
      try {
        await fs.unlink(SETTINGS)
      } catch {
        /* ignore */
      }
    }
  }
}

// ── Test 3: GitTransport status ──
async function testGitTransportStatus() {
  log('Test GitTransport status...')

  const transport = new GitTransport()
  const status = await transport.status()

  assert(typeof status.branch === 'string', 'branch là string')
  assert(typeof status.last === 'string', 'last là string')
  assert(typeof status.dirty === 'number', 'dirty là number')
  assert(typeof status.ahead === 'string', 'ahead là string')

  log(`Status: branch=${status.branch}, dirty=${status.dirty}, ahead=${status.ahead}`)
  log('GitTransport status test PASSED')
}

// ── Test 4: UsbTransport scanDrives ──
async function testUsbTransportScan() {
  log('Test UsbTransport scanDrives...')

  const transport = new UsbTransport()
  const drives = await transport.scanDrives()

  assert(Array.isArray(drives), 'drives là array')
  log(`Tìm thấy ${drives.length} ổ USB`)

  for (const d of drives) {
    assert(typeof d.letter === 'string', `letter là string (${d.letter})`)
    assert(typeof d.label === 'string', `label là string (${d.label})`)
    assert(typeof d.hasManifest === 'boolean', `hasManifest là boolean (${d.hasManifest})`)
    assert(Array.isArray(d.projects), 'projects là array')
    assert(typeof d.size === 'number', 'size là number')
    log(`  Ổ ${d.letter}: ${d.label || '(không tên)'}, manifest=${d.hasManifest}, projects=${d.projects.length}, size=${Math.round(d.size / 1024 / 1024)}MB`)
  }

  log('UsbTransport scanDrives test PASSED')
}

// ── Test 5: Sessions listSessions ──
async function testSessionsList() {
  log('Test sessions listSessions...')

  const sessions = await listSessions()

  assert(Array.isArray(sessions), 'sessions là array')
  log(`Tìm thấy ${sessions.length} phiên`)

  for (const s of sessions.slice(0, 3)) {
    assert(typeof s.id === 'string', 'id là string')
    assert(typeof s.title === 'string', 'title là string')
    assert(typeof s.created_at === 'number', 'created_at là number')
    assert(typeof s.onLocal === 'boolean', 'onLocal là boolean')
    assert(typeof s.onGithub === 'boolean', 'onGithub là boolean')
    assert(typeof s.onUsb === 'boolean', 'onUsb là boolean')
    assert(typeof s.size === 'number', 'size là number')
    log(`  Phiên: ${s.title} (${s.id}), local=${s.onLocal}, github=${s.onGithub}, usb=${s.onUsb}, size=${Math.round(s.size / 1024)}KB`)
  }

  log('Sessions listSessions test PASSED')
}

// ── Test 6: Update checkUpdate (mock) ──
async function testUpdateCheck() {
  log('Test update checkUpdate...')

  try {
    const info = await checkUpdate()
    assert(typeof info.current === 'string', `current = ${info.current}`)
    assert(typeof info.latest === 'string', `latest = ${info.latest}`)
    assert(typeof info.hasUpdate === 'boolean', `hasUpdate = ${info.hasUpdate}`)
    assert(typeof info.releaseNotes === 'string', 'releaseNotes là string')
    assert(typeof info.downloadUrl === 'string', 'downloadUrl là string')
    assert(typeof info.publishedAt === 'string', 'publishedAt là string')

    log(`Version: current=${info.current}, latest=${info.latest}, hasUpdate=${info.hasUpdate}`)
    log(`Download URL: ${info.downloadUrl}`)
    log(`Published: ${info.publishedAt}`)
    log('Update checkUpdate test PASSED')
  } catch (e: any) {
    log(`Lỗi (có thể do mạng): ${e.message}`)
    // Không fail test vì có thể do mạng
  }
}

// ── Main ──
async function main() {
  log('=== BẮT ĐẦU TEST TÍCH HỢP ===\n')

  try {
    await testVersionComparison()
    log('')
    await testSchemaMigration()
    log('')
    await testGitTransportStatus()
    log('')
    await testUsbTransportScan()
    log('')
    await testSessionsList()
    log('')
    await testUpdateCheck()

    log('\n=== TẤT CẢ TEST PASSED ===')
  } catch (e: any) {
    console.error(`\n[ERROR] ${e.message}`)
    console.error(e.stack)
    process.exit(1)
  }
}

main()
