/**
 * Update module: kiểm tra + tải bản mới SyncDeck từ GitHub Releases.
 * Kênh cập nhật: https://github.com/kimhanzoo/syncdeck/releases
 * Bản phát hành đóng gói sẵn `syncdeck-package.zip` (có CAI-DAT.ps1 + plugin + GUI).
 */
import { execFile } from 'node:child_process'
import { promises as fs } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)
const HOME = homedir()
const PLUGIN_DIR = path.join(HOME, '.config', 'opencode', 'plugins', 'syncdeck')
const PACKAGE_JSON = path.join(PLUGIN_DIR, 'package.json')
const RELEASE_REPO = 'kimhanzoo/syncdeck'
const ASSET_NAME = 'syncdeck-package.zip'

export interface UpdateInfo {
  current: string
  latest: string
  hasUpdate: boolean
  releaseNotes: string
  downloadUrl: string
  publishedAt: string
}

interface GitHubRelease {
  tag_name: string
  name: string
  body: string
  published_at: string
  html_url?: string
  tarball_url: string
  assets?: Array<{ name: string; browser_download_url: string }>
}

async function readCurrentVersion(): Promise<string> {
  try {
    const pkg = JSON.parse(await fs.readFile(PACKAGE_JSON, 'utf8'))
    return String(pkg.version || '0.0.0')
  } catch {
    return '0.0.0'
  }
}

function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map((n) => Number(n) || 0)
  const pb = b.split('.').map((n) => Number(n) || 0)
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) > (pb[i] || 0)) return 1
    if ((pa[i] || 0) < (pb[i] || 0)) return -1
  }
  return 0
}

export async function checkUpdate(): Promise<UpdateInfo> {
  const current = await readCurrentVersion()
  let release: GitHubRelease
  try {
    const res = await fetch(`https://api.github.com/repos/${RELEASE_REPO}/releases/latest`, {
      headers: { 'User-Agent': 'syncdeck', Accept: 'application/vnd.github+json' },
    })
    if (!res.ok) throw new Error(`GitHub API lỗi: ${res.status}`)
    release = (await res.json()) as GitHubRelease
  } catch (e: any) {
    throw new Error('Không thể kiểm tra cập nhật: ' + String(e?.message ?? e))
  }

  const latest = String(release.tag_name || '').replace(/^v/, '')
  const hasUpdate = compareVersions(latest, current) > 0
  const asset = (release.assets || []).find((a) => a.name === ASSET_NAME) || (release.assets || []).find((a) => /\.zip$/i.test(a.name))
  return {
    current,
    latest,
    hasUpdate,
    releaseNotes: release.body || '(không có ghi chú)',
    downloadUrl: asset?.browser_download_url || '',
    publishedAt: release.published_at || '',
  }
}

/**
 * Tải bản phát hành `syncdeck-package.zip` rồi chạy CAI-DAT.ps1 (không cần quyền admin).
 * Cài đặt giữ nguyên settings.json + du_an.json của máy này.
 */
export async function applyUpdate(downloadUrl: string): Promise<{ ok: boolean; log: string }> {
  const log: string[] = []
  if (!downloadUrl) return { ok: false, log: 'Bản phát hành không có file syncdeck-package.zip.' }
  const tmpDir = path.join(tmpdir(), `syncdeck-update-${Date.now()}`)
  const zipFile = path.join(tmpDir, ASSET_NAME)
  try {
    await fs.mkdir(tmpDir, { recursive: true })
    log.push('[...] Đang tải bản mới...')
    const res = await fetch(downloadUrl, { headers: { 'User-Agent': 'syncdeck' } })
    if (!res.ok) throw new Error(`Tải lỗi: ${res.status}`)
    const buffer = Buffer.from(await res.arrayBuffer())
    await fs.writeFile(zipFile, buffer)
    log.push(`[OK] Đã tải ${Math.round(buffer.length / 1024)} KB`)

    const extractDir = path.join(tmpDir, 'extract')
    await fs.mkdir(extractDir, { recursive: true })
    log.push('[...] Đang giải nén...')
    await execFileAsync(
      'powershell',
      ['-NoProfile', '-Command', `Expand-Archive -LiteralPath '${zipFile.replace(/'/g, "''")}' -DestinationPath '${extractDir.replace(/'/g, "''")}' -Force`],
      { windowsHide: true, timeout: 120000 },
    )

    const installer = path.join(extractDir, 'CAI-DAT.ps1')
    await fs.access(installer)
    log.push('[...] Đang cài bản mới (giữ settings/du_an của máy này)...')
    const r = await execFileAsync(
      'powershell',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', installer],
      { windowsHide: true, timeout: 180000, maxBuffer: 8 * 1024 * 1024 },
    )
    const out = String(r.stdout || '').trim()
    if (out) log.push(out.slice(-2000))
    log.push('[OK] Đã cập nhật. Khởi động lại OpenCode để dùng bản mới.')
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => null)
    return { ok: true, log: log.join('\n') }
  } catch (e: any) {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => null)
    log.push(`[LỖI] ${String(e?.message ?? e)}`)
    log.push('Có thể tải thủ công file syncdeck-package.zip từ trang Releases rồi chạy CAI-DAT.ps1.')
    return { ok: false, log: log.join('\n') }
  }
}
