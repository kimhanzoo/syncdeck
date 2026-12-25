// @ts-nocheck - server chạy trong tiến trình OpenCode (bun/node types có sẵn ở runtime), máy dev không cần @types/node.
/**
 * Server part của panel SyncDeck.
 * Chạy git bằng execFile (argv, không qua shell — tránh lỗi quoting Windows),
 * còn push toàn bộ (config + chat chunk + registry dự án) thì gọi chính
 * sync_gui.py --cli push để dùng chung một logic với GUI Tkinter.
 * Cài đặt tự động nằm ở settings.json dùng chung với GUI Tkinter.
 */
import { execFile, spawn } from 'node:child_process'
import { promises as fs } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { SyncRpc } from './src/rpc'
import { pythonExe } from './src/python'
import { listSessions, pullSessions, pushSessions, exportSessionsToUsb } from './src/sessions'
import { querySqlite } from './src/sessions/sqlite'
import { checkUpdate, applyUpdate } from './src/update'
import { migrateIfNeeded, checkSchemaVersion } from './src/update/migrate'

const execFileAsync = promisify(execFile)
const HOME = homedir()
const REPO = path.join(HOME, '.local', 'share', 'opencode', 'syncdeck', 'repo')
const GUI_DIR = path.join(HOME, '.config', 'opencode', 'syncdeck-win')
const SETTINGS = path.join(GUI_DIR, 'settings.json')
const GUI_PY = path.join(GUI_DIR, 'sync_gui.py')
const DUAN_PY = path.join(GUI_DIR, 'duan_sync.py')
const USB_PY = path.join(GUI_DIR, 'usb_lam_viec.py')
const DONRAC_PY = path.join(GUI_DIR, 'don_rac.py')
const DU_AN = path.join(GUI_DIR, 'du_an.json')
// Không hardcode tài khoản GitHub: repo lấy từ settings.json (repo_url) hoặc theo
// tài khoản `gh` đang đăng nhập (xem sync_gui.py -> repo_url()).

const GROUPS: Array<[string, string, string]> = [
  ['Cấu hình plugin', 'config', 'opencode.json(c), AGENTS.md, configs, skills, ~/.agents, model favorites'],
  ['GUI Windows + panel này', 'config/syncdeck-win', 'GUI Tkinter và plugin panel gắn app'],
  ['Plugin panel', 'config/plugins/syncdeck', 'Mã nguồn panel này (trừ node_modules)'],
  ['Dự án (registry)', 'projects', 'Danh mục dự án: đường dẫn/git/branch/chưa commit — không chứa code'],
  ['Lịch sử chat OpenCode', 'data/sessions', 'opencode.db backup, chia chunk 40MiB + manifest sha256'],
  ['Prompt history/stash', 'data/state', 'prompt-history.jsonl / prompt-stash.jsonl'],
  ['Claude transcripts', 'data/claude-transcripts', '~/Documents/claude-code-transcripts'],
]

async function git(...args: string[]): Promise<string> {
  const r = await execFileAsync('git', ['-C', REPO, ...args], { maxBuffer: 32 * 1024 * 1024, windowsHide: true })
  return String(r.stdout ?? '').trim()
}

async function readSettings() {
  try {
    const s = JSON.parse(await fs.readFile(SETTINGS, 'utf8'))
    return {
      autoPull: s.auto_pull_startup !== false,
      autoPush: s.auto_push_startup === true,
      intervalMin: Number(s.auto_interval_min ?? 0) || 0,
      autoCheckUpdate: s.autoCheckUpdate !== false,
      groupBy: String(s.groupBy ?? 'kind'),
      repoUrl: String(s.repo_url ?? ''),
      pushCode: s.pushCode !== false,
      pushData: s.pushData === true,
      autoPushUsb: s.autoPushUsb === true,
      autoPushMode: String(s.autoPushMode ?? 'interval'),
    }
  } catch {
    return {
      autoPull: true,
      autoPush: false,
      intervalMin: 0,
      autoCheckUpdate: true,
      groupBy: 'kind',
      repoUrl: '',
      pushCode: true,
      pushData: false,
      autoPushUsb: false,
      autoPushMode: 'interval',
    }
  }
}

async function dirSize(dir: string): Promise<number> {
  let total = 0
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => [])
  for (const e of entries) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) total += await dirSize(p)
    else if (e.isFile()) total += (await fs.stat(p).catch(() => null))?.size ?? 0
  }
  return total
}

// ── GitHub: kiểm tra đăng nhập / tạo repo / mở đăng nhập gh ──
async function gh(args: string[], timeout = 15000) {
  try {
    const r = await execFileAsync('gh', args, { windowsHide: true, timeout, maxBuffer: 8 * 1024 * 1024 })
    return { ok: true, out: String(r.stdout ?? '').trim(), err: '' }
  } catch (e: any) {
    return { ok: false, out: String(e?.stdout ?? '').trim(), err: String(e?.stderr ?? e?.message ?? e).trim() }
  }
}

function ghSlug(url: string): string {
  const m = String(url || '').match(/github\.com[/:]([^/]+)\/([^/]+?)(?:\.git)?\/?$/i)
  return m ? `${m[1]}/${m[2]}` : ''
}

// GitHub CLI public OAuth client dùng cho device flow (không cần chờ bấm Enter trong console)
const GH_CLIENT_ID = '178c6fc778ccc68e1d6a'
type GhLoginState = {
  pending: boolean
  userCode: string
  verifyUrl: string
  deviceCode: string
  interval: number
  expiresAt: number
  error: string
}
let ghLogin: GhLoginState = {
  pending: false,
  userCode: '',
  verifyUrl: 'https://github.com/login/device',
  deviceCode: '',
  interval: 5,
  expiresAt: 0,
  error: '',
}
let ghLoginSeq = 0

async function getAuthStatus() {
  const ver = await gh(['--version'])
  const installed = ver.ok
  let loggedIn = false
  let login = ''
  if (installed) {
    const st = await gh(['auth', 'status'])
    loggedIn = st.ok
    if (loggedIn) {
      const u = await gh(['api', 'user', '--jq', '.login'])
      if (u.ok) login = (u.out.split(/\r?\n/)[0] || '').trim()
    }
  }
  let repoUrl = String((await readSettings()).repoUrl || '').trim()
  if (!repoUrl && login) repoUrl = `https://github.com/${login}/my-opencode-config.git`
  const repo = ghSlug(repoUrl)
  let repoExists = false
  if (loggedIn && repo) {
    const r = await gh(['repo', 'view', repo, '--json', 'nameWithOwner'])
    repoExists = r.ok
  }
  return {
    installed,
    loggedIn,
    login,
    repoUrl,
    repo,
    repoExists,
    ready: installed && loggedIn && !!repo && repoExists,
    loginPending: ghLogin.pending,
    userCode: ghLogin.pending ? ghLogin.userCode : '',
    verifyUrl: ghLogin.pending ? ghLogin.verifyUrl : '',
    loginError: ghLogin.pending ? '' : ghLogin.error,
  }
}

/** Mở cửa sổ PowerShell chạy lệnh để người dùng thao tác trực tiếp (cài gh / winget). */
function openConsole(command: string) {
  try {
    const child = spawn('powershell', ['-NoExit', '-NoLogo', '-NoProfile', '-Command', command], {
      windowsHide: false,
      detached: true,
      stdio: 'ignore',
    })
    child.unref()
    return true
  } catch {
    return false
  }
}

function openUrl(url: string) {
  try {
    const child = spawn('cmd', ['/c', 'start', '', url], { windowsHide: true, detached: true, stdio: 'ignore' })
    child.unref()
    return true
  } catch {
    return false
  }
}

function copyToClipboard(text: string) {
  try {
    const esc = String(text).replace(/'/g, "''")
    spawn('powershell', ['-NoProfile', '-Command', `Set-Clipboard -Value '${esc}'`], { windowsHide: true, stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

function storeGhToken(token: string): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const child = spawn('gh', ['auth', 'login', '--with-token'], { windowsHide: true })
      child.on('error', () => resolve(false))
      child.on('close', (code) => resolve(code === 0))
      try {
        child.stdin.write(token + '\n')
        child.stdin.end()
      } catch {
        /* ignore */
      }
    } catch {
      resolve(false)
    }
  })
}

async function pollGhDevice(seq: number) {
  while (ghLogin.pending && seq === ghLoginSeq) {
    await new Promise((r) => setTimeout(r, Math.max(2, ghLogin.interval) * 1000))
    if (!ghLogin.pending || seq !== ghLoginSeq) return
    if (Date.now() > ghLogin.expiresAt) {
      ghLogin = { ...ghLogin, pending: false, error: 'Mã xác thực đã hết hạn — bấm Đăng nhập GitHub lại.' }
      return
    }
    try {
      const res = await fetch('https://github.com/login/oauth/access_token', {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: GH_CLIENT_ID,
          device_code: ghLogin.deviceCode,
          grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
        }).toString(),
      })
      const j: any = await res.json()
      if (j?.access_token) {
        const ok = await storeGhToken(String(j.access_token))
        if (ok) {
          await gh(['auth', 'setup-git'], 20000)
          ghLogin = { pending: false, userCode: '', verifyUrl: 'https://github.com/login/device', deviceCode: '', interval: 5, expiresAt: 0, error: '' }
        } else {
          ghLogin = { ...ghLogin, pending: false, error: 'Lưu token vào gh thất bại — thử lại.' }
        }
        return
      }
      const err = String(j?.error || '')
      if (err === 'authorization_pending') continue
      if (err === 'slow_down') {
        ghLogin.interval += 5
        continue
      }
      if (err === 'expired_token') {
        ghLogin = { ...ghLogin, pending: false, error: 'Mã hết hạn — bấm Đăng nhập GitHub lại.' }
        return
      }
      if (err === 'access_denied') {
        ghLogin = { ...ghLogin, pending: false, error: 'Bạn đã từ chối cấp quyền trên GitHub.' }
        return
      }
      if (err) {
        ghLogin = { ...ghLogin, pending: false, error: String(j?.error_description || err) }
        return
      }
    } catch {
      /* mạng chập -> thử lại */
    }
  }
}

/** Bắt đầu device flow: lấy mã + tự copy clipboard + tự mở trình duyệt; poll nền chờ ủy quyền. */
async function githubLogin() {
  const auth = await getAuthStatus()
  if (!auth.installed) {
    return { ok: false, log: 'Chưa có GitHub CLI (gh). Bấm "Cài GitHub CLI" trước.', at: Date.now() }
  }
  if (auth.loggedIn) return { ok: true, log: 'Đã đăng nhập GitHub rồi.', at: Date.now() }
  if (ghLogin.pending && ghLogin.userCode) {
    copyToClipboard(ghLogin.userCode)
    openUrl(ghLogin.verifyUrl)
    return { ok: true, log: `Đang chờ xác thực — mã ${ghLogin.userCode} (đã copy lại + mở trang xác thực).`, at: Date.now() }
  }
  try {
    const res = await fetch('https://github.com/login/device/code', {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: GH_CLIENT_ID, scope: 'repo read:org gist' }).toString(),
    })
    const j: any = await res.json()
    if (!res.ok || !j?.device_code || j?.error) {
      return { ok: false, log: 'Không lấy được mã đăng nhập: ' + String(j?.error_description || j?.error || 'HTTP ' + res.status), at: Date.now() }
    }
    ghLogin = {
      pending: true,
      userCode: String(j.user_code || ''),
      verifyUrl: String(j.verification_uri || 'https://github.com/login/device'),
      deviceCode: String(j.device_code),
      interval: Number(j.interval) || 5,
      expiresAt: Date.now() + (Number(j.expires_in) || 900) * 1000,
      error: '',
    }
    const seq = ++ghLoginSeq
    copyToClipboard(ghLogin.userCode)
    openUrl(ghLogin.verifyUrl)
    void pollGhDevice(seq)
    return { ok: true, log: `Mã xác thực ${ghLogin.userCode} — đã copy vào clipboard và mở ${ghLogin.verifyUrl}. Dán mã rồi bấm ủy quyền.`, at: Date.now() }
  } catch (e: any) {
    return { ok: false, log: 'Lỗi gọi GitHub: ' + String(e?.message ?? e), at: Date.now() }
  }
}

async function githubCopy() {
  if (!ghLogin.pending || !ghLogin.userCode) return { ok: false, log: 'Chưa có mã đăng nhập nào.', at: Date.now() }
  copyToClipboard(ghLogin.userCode)
  return { ok: true, log: `Đã copy mã ${ghLogin.userCode} vào clipboard.`, at: Date.now() }
}

async function githubOpen() {
  const url = ghLogin.verifyUrl || 'https://github.com/login/device'
  openUrl(url)
  return { ok: true, log: `Đã mở ${url} trên trình duyệt.`, at: Date.now() }
}

async function githubInstall() {
  openConsole("Write-Host 'Dang cai GitHub CLI (winget)...' -ForegroundColor Cyan; winget install --id GitHub.cli -e --accept-package-agreements --accept-source-agreements; Write-Host ''; Write-Host 'Cai xong thi dong cua so nay, roi bam Kiem tra lai.' -ForegroundColor Green")
  return { ok: true, log: 'Đã mở cửa sổ cài GitHub CLI (winget). Cài xong đóng cửa sổ rồi bấm "Kiểm tra lại".', at: Date.now() }
}

/**
 * Khởi động lại OpenCode Desktop (sau khi Kéo về / Nhập từ USB đã ghi DB/config mới).
 * Dùng WMI Win32_Process.Create để tiến trình restart tách hẳn job tree của app,
 * nên vẫn sống khi app (và server plugin) bị Stop-Process.
 */
async function restartApp() {
  try {
    const script = [
      "Start-Sleep -Milliseconds 900",
      "$p = Get-Process -Name 'opencode-desktop' -ErrorAction SilentlyContinue | Select-Object -First 1",
      "$exe = if ($p) { $p.Path } else { Join-Path $env:LOCALAPPDATA 'Programs\\ai.opencode.desktop\\opencode-desktop.exe' }",
      "if (-not (Test-Path $exe)) { exit 1 }",
      "Get-Process -Name 'opencode-desktop' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue",
      "Get-Process -Name 'opencode-cli' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue",
      "Start-Sleep -Seconds 3",
      "Start-Process -FilePath $exe",
    ].join('\r\n')
    const file = path.join(tmpdir(), 'syncdeck-restart.ps1')
    await fs.writeFile(file, script, 'utf8')
    const cmd = `Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{CommandLine='powershell.exe -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "${file}"'} | Out-Null`
    await execFileAsync('powershell', ['-NoProfile', '-Command', cmd], { windowsHide: true, timeout: 15000 })
    return { ok: true, log: 'Đang khởi động lại OpenCode…', at: Date.now() }
  } catch (e: any) {
    return { ok: false, log: 'Lỗi khởi động lại: ' + String(e?.message ?? e) + ' — hãy thoát và mở lại OpenCode thủ công.', at: Date.now() }
  }
}

async function githubSetup() {
  const auth = await getAuthStatus()
  if (!auth.installed) return { ok: false, log: 'Chưa có GitHub CLI (gh).', at: Date.now() }
  if (!auth.loggedIn || !auth.login) return { ok: false, log: 'Chưa đăng nhập GitHub.', at: Date.now() }
  const slug = auth.repo || `${auth.login}/my-opencode-config`
  if (!auth.repoExists) {
    const cr = await gh(['repo', 'create', slug, '--private', '--description', 'SyncDeck - config + chat + projects'], 30000)
    if (!cr.ok && !/already exists/i.test(cr.err + cr.out)) {
      return { ok: false, log: 'Tạo repo lỗi: ' + (cr.err || cr.out), at: Date.now() }
    }
  }
  // Lưu repo_url nếu chưa có để script Python dùng cùng repo
  const cur = await readSettings()
  if (!String(cur.repoUrl || '').trim()) {
    try {
      const raw = JSON.parse(await fs.readFile(SETTINGS, 'utf8').catch(() => '{}'))
      raw.repo_url = auth.repoUrl
      await fs.writeFile(SETTINGS, JSON.stringify(raw, null, 2), 'utf8')
    } catch {
      /* ignore */
    }
  }
  return startTask('push')
}

/** Xem trước: GitHub có commit mới cần kéo về? USB có bản sao lưu gì? (không tự thay đổi dữ liệu) */
async function getPreview() {
  const g: any = { hasRepo: false, behind: 0, ahead: 0, last: '', error: '' }
  const hasGit = await fs.stat(path.join(REPO, '.git')).then(() => true).catch(() => false)
  if (hasGit) {
    g.hasRepo = true
    try {
      await execFileAsync('git', ['-C', REPO, 'fetch', '--quiet', 'origin', 'main'], { windowsHide: true, timeout: 20000 })
    } catch {
      g.error = 'không fetch được (mạng hoặc chưa gh auth)'
    }
    try {
      const r = await execFileAsync('git', ['-C', REPO, 'rev-list', '--left-right', '--count', 'HEAD...origin/main'], { windowsHide: true, timeout: 15000 })
      const parts = String(r.stdout ?? '').trim().split(/\s+/).map(Number)
      g.ahead = parts[0] || 0
      g.behind = parts[1] || 0
      if (g.behind > 0) {
        const l = await execFileAsync('git', ['-C', REPO, 'log', '-1', '--format=%h %ad %s', '--date=format:%d/%m %H:%M', 'origin/main'], { windowsHide: true, timeout: 10000 })
        g.last = String(l.stdout ?? '').trim()
      }
    } catch {
      /* ignore */
    }
  }
  const { drives } = await getUsbDrives()
  const usb: any[] = []
  for (const d of drives) {
    const folder = path.join(d.letter + ':\\', 'opencode-lam-viec')
    const dbFile = path.join(folder, 'sessions', 'opencode.db')
    const countSessions = async (ok: boolean) => {
      if (!ok) return 0
      try {
        const rows = await querySqlite(dbFile, 'SELECT COUNT(*) AS n FROM session_v2')
        return Number(rows?.[0]?.n ?? 0) || 0
      } catch {
        return 0
      }
    }
    let info: any = null
    try {
      const raw = JSON.parse(await fs.readFile(path.join(folder, 'trang_thai.json'), 'utf8'))
      const hasDb = await fs.stat(dbFile).then(() => true).catch(() => false)
      info = {
        letter: d.letter,
        label: d.label,
        date: String(raw.ngay || ''),
        projects: Array.isArray(raw.du_an) ? raw.du_an.length : 0,
        full: raw.full === true,
        hasConfig: await fs.stat(path.join(folder, 'config')).then(() => true).catch(() => false),
        hasDb,
        sessions: await countSessions(hasDb),
      }
    } catch {
      const dirs = await fs.readdir(folder).catch(() => [] as string[])
      const hasConfig = dirs.includes('config')
      const hasDb = await fs.stat(dbFile).then(() => true).catch(() => false)
      const projs = dirs.filter((x) => x !== 'config' && x !== 'sessions').length
      if (projs || hasConfig || hasDb) {
        info = { letter: d.letter, label: d.label, date: '', projects: projs, full: hasConfig && hasDb, hasConfig, hasDb, sessions: await countSessions(hasDb) }
      }
    }
    if (info) usb.push(info)
  }
  return { github: g, usb }
}

// ── Tự động đẩy khi có thay đổi (theo Cài đặt: autoPush / autoPushUsb / autoPushMode / intervalMin) ──
let autoTimer: any = null
let autoBaseline = ''
let autoLastPeriodic = 0
let autoPendingUsb = false
let autoPendingSig = ''
let autoPendingAt = 0
let autoLastJobAt = 0

async function treeSig(target: string): Promise<string> {
  let count = 0
  let max = 0
  let total = 0
  const skipNames = ['node_modules', '.git', '__pycache__', '.venv', 'venv', 'dist', 'build', '.cache']
  const skipFiles = ['cost-router-scores.json', 'auto-router.json', 'auto-router.jsonc']
  const walk = async (p: string) => {
    if (count > 4000) return
    const st = await fs.stat(p).catch(() => null)
    if (!st) return
    if (st.isFile()) {
      const nm = path.basename(p)
      if (skipFiles.includes(nm) || /\.log$|\.bak/i.test(nm)) return
      count++
      total += st.size
      if (st.mtimeMs > max) max = st.mtimeMs
      return
    }
    if (!st.isDirectory()) return
    const entries = await fs.readdir(p, { withFileTypes: true }).catch(() => [] as any[])
    for (const e of entries) {
      if (e.isDirectory()) {
        if (skipNames.includes(e.name)) continue
        await walk(path.join(p, e.name))
      } else if (e.isFile()) {
        await walk(path.join(p, e.name))
      }
    }
  }
  await walk(target)
  return `${count}:${Math.round(max)}:${total}`
}

/** Chữ ký trạng thái để biết có thay đổi mới chưa được đẩy (repo, DB chat, cấu hình/bộ nhớ, dự án). */
async function computeAutoSignature(): Promise<string> {
  const dirty = (await getStatus().catch(() => ({ dirty: 0 }))).dirty || 0
  const dbFile = path.join(HOME, '.local', 'share', 'opencode', 'opencode.db')
  const st = await fs.stat(dbFile).catch(() => null)
  const wal = await fs.stat(dbFile + '-wal').catch(() => null)
  const dbSig = (st ? st.size + ':' + Math.round(st.mtimeMs) : '-') + '/' + (wal ? wal.size + ':' + Math.round(wal.mtimeMs) : '-')
  // Chỉ các đường dẫn thực sự được sync_config chép (tránh file state/log của plugin làm ký hiệu đổi liên tục)
  const cfgDir = path.join(HOME, '.config', 'opencode')
  const cfgParts: string[] = []
  for (const name of ['opencode.json', 'opencode.jsonc', 'AGENTS.md']) {
    const f = path.join(cfgDir, name)
    const fs1 = await fs.stat(f).catch(() => null)
    cfgParts.push(fs1 ? fs1.size + ':' + Math.round(fs1.mtimeMs) : '-')
  }
  for (const dir of ['command', 'commands', 'skills', 'plugins', 'memory', 'agent', 'mode', 'themes', 'syncdeck-win']) {
    cfgParts.push(await treeSig(path.join(cfgDir, dir)).catch(() => '-'))
  }
  cfgParts.push(await treeSig(path.join(HOME, '.agents')).catch(() => '-'))
  let pjSig = '0'
  const pj = await getProjects().catch(() => ({ rows: [] as any[] }))
  let dirtySum = 0
  let aheadN = 0
  for (const r of pj.rows || []) {
    dirtySum += Number(r.dirty) || 0
    if (String(r.state || '').includes('chưa đẩy')) aheadN++
  }
  pjSig = dirtySum + ':' + aheadN
  return `${dirty}|${dbSig}|${cfgParts.join(',')}|${pjSig}`
}

async function autoTick() {
  try {
    const s = await readSettings()
    const onGit = !!s.autoPush
    const onUsb = !!s.autoPushUsb
    if (!onGit && !onUsb) {
      autoBaseline = ''
      autoPendingUsb = false
      return
    }
    if (job.running) return
    // Còn nợ xuất USB (lúc có thay đổi chưa cắm USB)
    if (autoPendingUsb && onUsb) {
      const drv = await findUsb('', false)
      if (drv) {
        autoPendingUsb = false
        await startTask('usbSave', { usb: drv })
        return
      }
    }
    const mode = String(s.autoPushMode || 'interval') === 'instant' ? 'instant' : 'interval'
    const minutes = Math.max(1, Number(s.intervalMin) || 15)
    const now = Date.now()
    if (mode === 'interval' && now - autoLastPeriodic < minutes * 60000) return
    const sig = await computeAutoSignature()
    if (mode === 'interval') autoLastPeriodic = now
    if (!autoBaseline) {
      autoBaseline = sig
      return
    }
    if (autoBaseline !== 'FORCE' && sig === autoBaseline) {
      autoPendingSig = ''
      return
    }
    if (mode === 'instant') {
      // Ngay lập tức nhưng có debounce: chờ thay đổi lắng ~10s, tối thiểu 5 phút giữa 2 lần đẩy
      // (opencode.db nặng ~200MB, đẩy liên tục mỗi tin chat sẽ rất nặng mạng + rối repo)
      if (now - autoLastJobAt < 300000) return
      if (autoPendingSig !== sig) {
        autoPendingSig = sig
        autoPendingAt = now
        return
      }
      if (now - autoPendingAt < 10000) return
    }
    autoPendingSig = ''
    autoBaseline = sig
    autoLastJobAt = now
    if (onGit) {
      const r = await startTask('push')
      if (r?.ok !== false && onUsb) autoPendingUsb = true
    } else if (onUsb) {
      const drv = await findUsb('', false)
      if (drv) await startTask('usbSave', { usb: drv })
      else autoPendingUsb = true
    }
  } catch {
    /* bỏ qua lỗi tạm thời */
  }
}

/** Bộ nhớ dài hạn: các file trong ~/.config/opencode/memory (MEMORY.md, LESSONS.md...). */
async function getMemory() {
  const dir = path.join(HOME, '.config', 'opencode', 'memory')
  const names: string[] = []
  let size = 0
  try {
    for (const e of await fs.readdir(dir, { withFileTypes: true })) {
      if (!e.isFile()) continue
      if (!/\.(md|json|txt)$/i.test(e.name)) continue
      if (e.name.includes('.bak')) continue
      const st = await fs.stat(path.join(dir, e.name)).catch(() => null)
      if (!st) continue
      names.push(e.name)
      size += st.size
    }
  } catch {
    /* chưa có thư mục memory */
  }
  return { files: names.length, size, names: names.sort() }
}

async function getStatus() {
  const [branch, last, porcelain] = await Promise.all([
    git('rev-parse', '--abbrev-ref', 'HEAD').catch(() => ''),
    git('log', '-1', '--format=%h %ad %s', '--date=format:%d/%m %H:%M').catch(() => ''),
    git('status', '--porcelain').catch(() => ''),
  ])
  const sb = await git('status', '-sb').catch(() => '')
  const m = sb.match(/\[ahead (\d+)(?:, behind (\d+))?\]|behind (\d+)/)
  const ahead = m ? (m[1] ? `ahead ${m[1]}` : 'sạch với origin') : 'sạch với origin'
  return { branch, last, dirty: porcelain ? porcelain.split('\n').filter(Boolean).length : 0, ahead }
}

async function getTrack() {
  const dirty = await git('status', '--porcelain').catch(() => '')
  const dirtyPaths = dirty.split('\n').filter(Boolean)
  const rows = []
  for (const [label, prefix, note] of GROUPS) {
    const files = (await git('ls-files', '--', prefix).catch(() => '')).split('\n').filter(Boolean)
    const target = path.join(REPO, ...prefix.split('/'))
    const size = await dirSize(target).catch(() => 0)
    const last = (await git('log', '-1', '--format=%h %ad', '--date=format:%d/%m %H:%M', '--', prefix).catch(() => '')) || '-'
    const hasDirty = dirtyPaths.some((l) => l.includes(prefix))
    rows.push({
      label,
      prefix,
      files: files.length,
      sizeMb: size ? `${(size / 1048576).toFixed(1)} MB` : '-',
      last,
      state: hasDirty ? 'có thay đổi chưa đẩy' : files.length ? 'đã lên GitHub' : 'chưa có',
      note,
    })
  }
  const s = await readSettings()
  return { rows, autoPull: s.autoPull, autoPush: s.autoPush, intervalMin: s.intervalMin }
}

async function runGit(args: string[]) {
  try {
    const r = await execFileAsync('git', args, { cwd: REPO, maxBuffer: 32 * 1024 * 1024, windowsHide: true })
    return { ok: true, log: String(r.stdout ?? '').trim().slice(-3000), at: Date.now() }
  } catch (err: any) {
    return { ok: false, log: `${String(err?.stdout ?? '')}\n${String(err?.stderr ?? err?.message ?? err)}`.slice(-3000), at: Date.now() }
  }
}

async function gitIn(dir, ...args) {
  const r = await execFileAsync('git', ['-C', dir, ...args], { maxBuffer: 32 * 1024 * 1024, windowsHide: true })
  return String(r.stdout ?? '').trim()
}

/** Trang thai tung du an lam viec (doc du_an.json + git status). */
async function getProjects() {
  let list = []
  try { list = JSON.parse(await fs.readFile(DU_AN, 'utf8')).du_an ?? [] } catch { list = [] }
  const rows = []
  for (const d of list) {
    const p = String(d.path ?? '')
    const ten = String(d.ten ?? '?')
    const exists = await fs.stat(p).then(() => true).catch(() => false)
    if (!exists) { rows.push({ ten, path: p, branch: '-', dirty: 0, state: 'thiếu ở máy này', note: p }); continue }
    const hasGit = await fs.stat(path.join(p, '.git')).then(() => true).catch(() => false)
    if (!hasGit) { rows.push({ ten, path: p, branch: '-', dirty: 0, state: 'chưa có git', note: p }); continue }
    const [branch, porcelain, sb] = await Promise.all([
      gitIn(p, 'rev-parse', '--abbrev-ref', 'HEAD').catch(() => '-'),
      gitIn(p, 'status', '--porcelain').catch(() => ''),
      gitIn(p, 'status', '-sb').catch(() => ''),
    ])
    const dirty = porcelain ? porcelain.split('\n').filter(Boolean).length : 0
    const aheadM = sb.match(/ahead (\d+)/)
    const behindM = sb.match(/behind (\d+)/)
    let state = 'sạch, đã đẩy'
    if (dirty) state = `${dirty} thay đổi chưa đẩy`
    else if (aheadM) state = `chưa đẩy ${aheadM[1]} commit`
    else if (behindM) state = `trống ${behindM[1]} commit từ GitHub`
    rows.push({ ten, path: p, branch: branch || '-', dirty, state, note: p })
  }
  return { rows }
}

async function runPy(script, args) {
  try {
    const r = await execFileAsync(await pythonExe(), [script, ...args], { maxBuffer: 64 * 1024 * 1024, windowsHide: true, timeout: 30 * 60 * 1000 })
    return { ok: true, log: String(r.stdout ?? '').trim().slice(-4000), at: Date.now() }
  } catch (err: any) {
    return { ok: false, log: `${String(err?.stdout ?? '')}\n${String(err?.stderr ?? err?.message ?? err)}`.slice(-4000), at: Date.now() }
  }
}

// ── Tác vụ chạy nền ──
// HTTP RPC bị app cắt sau ~10 phút (status 499) -> không được chờ script lâu trong 1 request.
// startJob() trả về ngay; panel hỏi RPC progress mỗi 0.8s (kèm log + ok khi xong).
// Script in "PROG <done> <total>" và "PHASE <text>" để báo tiến độ.
const job = { id: 0, running: false, kind: '', done: 0, total: 0, text: '', log: '', ok: false, finished: true }
let jobChild: any = null
let jobBuf = ''

function feedJob(chunk: string) {
  jobBuf += chunk
  const lines = jobBuf.split(/\r?\n/)
  jobBuf = lines.pop() ?? ''
  for (const line of lines) {
    const s = line.trim()
    if (!s) continue
    const m = s.match(/^PROG\s+(\d+)\s+(\d+)/)
    if (m) { job.done = Number(m[1]); job.total = Number(m[2]); continue }
    const ph = s.match(/^PHASE\s+(.*)$/)
    if (ph) { job.text = ph[1]; continue }
    job.log = (job.log + '\n' + s).slice(-8000)
  }
}

function progressSnapshot() {
  return {
    id: job.id,
    running: job.running,
    kind: job.kind,
    done: job.done,
    total: job.total,
    pct: job.total ? Math.round((job.done / job.total) * 100) : null,
    text: job.text,
    log: job.log,
    ok: job.ok,
    finished: job.finished,
  }
}

/** Dừng tác vụ đang chạy (Đẩy / Kéo / Đóng gói / USB / Dọn rác): kill tiến trình Python + cây con git. */
async function cancelJob() {
  if (!job.running) return { ok: true, log: 'Không có tác vụ nào đang chạy.', at: Date.now() }
  const pid = jobChild?.pid
  const kind = job.kind
  if (pid) {
    try {
      await execFileAsync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, timeout: 10000 })
    } catch {
      try {
        jobChild?.kill()
      } catch {
        /* ignore */
      }
    }
  } else {
    try {
      jobChild?.kill()
    } catch {
      /* ignore */
    }
  }
  try {
    await fs.unlink(path.join(GUI_DIR, '.sync.lock')).catch(() => null)
  } catch {
    /* ignore */
  }
  job.running = false
  job.ok = false
  job.finished = true
  job.text = ''
  job.log = ((job.log || '') + '\nĐã dừng theo yêu cầu người dùng.' + (kind === 'usbSave' || kind === 'usbOpen' ? ' USB có thể đang dở dang — chạy lại để hoàn tất.' : '')).trim().slice(-4000)
  jobChild = null
  autoBaseline = ''
  return { ok: true, log: 'Đã dừng tác vụ (' + kind + ').', at: Date.now() }
}

async function startJob(script: string, args: string[], kind: string, label: string) {
  if (job.running) {
    return { ok: false, log: 'Đang có tác vụ chạy (' + job.kind + '), chờ xong rồi bấm lại.', at: Date.now() }
  }
  job.id += 1; job.running = true; job.kind = kind; job.done = 0; job.total = 0
  job.text = label; job.log = ''; job.ok = false; job.finished = false
  jobBuf = ''
  try {
    const child = spawn(await pythonExe(), [script, ...args], { windowsHide: true })
    jobChild = child
    child.stdout.on('data', (d) => feedJob(String(d)))
    child.stderr.on('data', (d) => feedJob(String(d)))
    child.on('error', (e) => {
      job.log = (job.log + '\n' + String(e)).slice(-8000)
      job.ok = false; job.running = false; job.finished = true; job.text = ''; jobChild = null
      autoBaseline = ''
    })
    child.on('close', (code) => {
      job.ok = code === 0
      job.running = false
      job.finished = true
      job.text = ''
      job.log = job.log.trim().slice(-4000)
      jobChild = null
      autoBaseline = ''
    })
  } catch (e: any) {
    job.log = String(e?.message ?? e)
    job.running = false; job.finished = true; job.ok = false
    return { ok: false, log: job.log, at: Date.now() }
  }
  return { ok: true, log: label, at: Date.now() }
}

/** Chạy 1 tác vụ nền theo tên (dùng cho RPC start). */
/** Xoá .sync.lock cũ nếu PID trong đó không còn chạy (tránh máy mới bị kẹt không pull/push được). */
async function clearDeadLock() {
  const f = path.join(GUI_DIR, '.sync.lock')
  try {
    const txt = await fs.readFile(f, 'utf8').catch(() => '')
    if (!txt) {
      // file rỗng/kẹt -> coi như chết
      await fs.unlink(f).catch(() => {})
      return
    }
    const pid = Number(String(txt).trim().split(/\s+/)[0])
    let alive = false
    if (pid > 0) {
      try {
        process.kill(pid, 0)
        alive = true
      } catch {
        alive = false
      }
    }
    if (!alive) await fs.unlink(f).catch(() => {})
  } catch {
    /* ignore */
  }
}

async function startTask(method: string, arg: any = {}) {
  if (method === 'push' || method === 'pull') await clearDeadLock()
  if (method === 'push') return startJob(GUI_PY, ['--cli', 'push'], 'push', 'Đang đẩy lên GitHub…')
  if (method === 'pull') return startJob(GUI_PY, ['--cli', 'pull'], 'pull', 'Đang kéo từ GitHub về…')
  if (method === 'donggoi') return startJob(DUAN_PY, ['donggoi'], 'donggoi', 'Đang đóng gói dự án…')
  if (method === 'usbSave') {
    const usb = await findUsb(String(arg?.usb ?? ''), false)
    if (!usb) return { ok: false, log: 'Chưa thấy ổ USB nào đang cắm (E–J). Cắm USB rồi bấm lại.', at: Date.now() }
    return startJob(USB_PY, ['luu', usb], 'usbSave', 'Đang lưu vào USB…')
  }
  if (method === 'usbOpen') {
    const usb = await findUsb(String(arg?.usb ?? ''), true)
    if (!usb) return { ok: false, log: 'Không thấy trang_thai.json trên ổ USB nào. Bấm “Lưu vào USB” ở máy trước đã.', at: Date.now() }
    return startJob(USB_PY, ['mo', usb], 'usbOpen', 'Đang mở từ USB…')
  }
  if (method === 'cleanTrash') return startJob(DONRAC_PY, [], 'cleanTrash', 'Đang dọn phiên rác…')
  return { ok: false, log: 'Không rõ tác vụ: ' + method, at: Date.now() }
}

/** Quet o USB da cam (D..Z): ten o + o do co du lieu sync chua (ho tro ca USB HDD/SSD DriveType=3). */
// ── Quét ổ USB ──
// Quét mọi ổ D..Z. Dùng Win32_LogicalDisk + liên kết Win32_DiskDrive (InterfaceType=USB) để nhận cả USB HDD/SSD.
// Cache thông tin PowerShell: gọi lại khi tap o thay doi hoac qua 30s.
const DRIVE_LETTERS = 'DEFGHIJKLMNOPQRSTUVWXYZ'.split('')
let usbSetKey = ''
let usbCacheAt = 0
let usbBase: Array<{ letter: string; label: string }> = []

async function listDriveLetters(): Promise<string[]> {
  const exist = await Promise.all(DRIVE_LETTERS.map((L) => fs.stat(L + ':\\').then(() => true).catch(() => false)))
  return DRIVE_LETTERS.filter((_, i) => exist[i])
}

async function getUsbDrives() {
  const present = await listDriveLetters()
  const key = present.join('')
  const now = Date.now()
  if (key !== usbSetKey || now - usbCacheAt > 30000) {
    const info: Record<string, { label: string; type: number; iface: string }> = {}
    try {
      const cmd =
        'Get-CimInstance Win32_LogicalDisk | ForEach-Object { $ld=$_; $part=Get-CimAssociatedInstance -InputObject $ld -ResultClassName Win32_DiskPartition -ErrorAction SilentlyContinue | Select-Object -First 1; $disk=if($part){ Get-CimAssociatedInstance -InputObject $part -ResultClassName Win32_DiskDrive -ErrorAction SilentlyContinue | Select-Object -First 1 }; "$($ld.DeviceID)|$($ld.DriveType)|$($ld.VolumeName)|$($disk.InterfaceType)" }'
      const r = await execFileAsync('powershell', ['-NoProfile', '-Command', cmd], { windowsHide: true, timeout: 8000 })
      for (const line of String(r.stdout ?? '').split(/\r?\n/)) {
        const parts = line.trim().split('|')
        if (parts.length < 3) continue
        const L = parts[0].replace(':', '').toUpperCase()
        const iface = parts.length >= 4 ? parts[parts.length - 1].trim() : ''
        const label = parts.slice(2, parts.length >= 4 ? -1 : undefined).join('|').trim()
        info[L] = { type: Number(parts[1]) || 0, label, iface }
      }
    } catch {
      /* PowerShell lỗi thì dùng thông tin trống */
    }
    const base: Array<{ letter: string; label: string }> = []
    for (const L of present) {
      const d = info[L]
      const hasFolder = await fs.stat(path.join(L + ':\\', 'opencode-lam-viec')).then(() => true).catch(() => false)
      if ((d && d.type === 2) || (d && /usb/i.test(d.iface || '')) || (d && /usb/i.test(d.label || '')) || hasFolder) {
        base.push({ letter: L, label: d?.label || '' })
      }
    }
    usbBase = base
    usbSetKey = key
    usbCacheAt = now
  }
  const drives = await Promise.all(
    usbBase.map(async (d) => {
      const root = d.letter + ':\\'
      const folderOk = await fs.stat(path.join(root, 'opencode-lam-viec')).then(() => true).catch(() => false)
      return { letter: d.letter, label: d.label, hasFolder: folderOk }
    }),
  )
  return { drives }
}

/** Chon o USB: dung o dang chon neu con cam; luu uu tien o da co du lieu. */
async function findUsb(want, forOpen) {
  const { drives } = await getUsbDrives()
  const w = String(want || '').toUpperCase().replace(/[\\/:]+$/, '')
  if (forOpen) {
    const hit = drives.find((d) => d.letter === w && d.hasFolder) || drives.find((d) => d.hasFolder)
    return hit ? hit.letter + ':\\' : ''
  }
  const hit = drives.find((d) => d.letter === w) || drives.find((d) => d.hasFolder) || drives[0]
  return hit ? hit.letter + ':\\' : ''
}

export default {
  id: 'syncdeck',
  async setup(ctx: any) {
    await ctx.rpc.register(SyncRpc, {
      status: async () => getStatus(),
      track: async () => getTrack(),
      memory: async () => getMemory(),
      authStatus: async () => getAuthStatus(),
      githubLogin: async () => githubLogin(),
      githubCopy: async () => githubCopy(),
      githubOpen: async () => githubOpen(),
      githubInstall: async () => githubInstall(),
      githubSetup: async () => githubSetup(),
      restartApp: async () => restartApp(),
      preview: async () => getPreview(),
      // Tác vụ nền: start trả về ngay, không giữ HTTP request (app cắt sau 10 phút).
      start: async (input: any) => {
        const method = String(input?.method ?? '')
        const arg = input?.data ?? {}
        try {
          return await startTask(method, arg)
        } catch (e: any) {
          return { ok: false, log: 'Lỗi: ' + String(e?.message ?? e), at: Date.now() }
        }
      },
      pull: async () => startTask('pull'),
      push: async () => startTask('push'),
      projects: async () => getProjects(),
      donggoi: async () => startTask('donggoi'),
      usbSave: async (input: any) => startTask('usbSave', input),
      usbOpen: async (input: any) => startTask('usbOpen', input),
      progress: async () => progressSnapshot(),
      cancel: async () => cancelJob(),
      usbDrives: async () => getUsbDrives(),
      // Sessions module (bước 3)
      listSessions: async () => ({ data: await listSessions() }),
      pullSessions: async (input: any) => {
        const ids = Array.isArray(input?.ids) ? input.ids : []
        const result = await pullSessions(ids)
        return { ok: true, log: `Đã nạp ${result.imported} phiên, bỏ qua ${result.skipped}.`, data: result }
      },
      pushSessions: async (input: any) => {
        const ids = Array.isArray(input?.ids) ? input.ids : []
        const result = await pushSessions(ids)
        return { ok: true, log: `Đã xuất ${result.exported} phiên lên GitHub.`, data: result }
      },
      exportSessionsToUsb: async (input: any) => {
        const ids = Array.isArray(input?.ids) ? input.ids : []
        const usbPath = String(input?.usbPath ?? '')
        if (!usbPath) return { ok: false, log: 'Thiếu đường dẫn USB.' }
        const result = await exportSessionsToUsb(ids, usbPath)
        return { ok: true, log: `Đã xuất ${result.exported} phiên vào USB.`, data: result }
      },
      // Update module (bước 5)
      checkUpdate: async () => {
        try {
          const info = await checkUpdate()
          return { ok: true, log: info.hasUpdate ? `Có bản mới ${info.latest}` : 'Đã là bản mới nhất.', data: info }
        } catch (e: any) {
          return { ok: false, log: String(e?.message ?? e) }
        }
      },
      applyUpdate: async () => {
        try {
          const info = await checkUpdate()
          if (!info.hasUpdate) return { ok: true, log: 'Đã là bản mới nhất, không cần cập nhật.' }
          const result = await applyUpdate(info.downloadUrl)
          return result
        } catch (e: any) {
          return { ok: false, log: String(e?.message ?? e) }
        }
      },
      checkSchemaVersion: async () => {
        const info = await checkSchemaVersion()
        return { ok: true, log: info.needsMigrate ? `Schema cần migrate từ ${info.current} lên ${info.latest}` : `Schema đã ở version ${info.current}`, data: info }
      },
      migrateSchema: async () => {
        const result = await migrateIfNeeded()
        return { ok: true, log: result.log.join('\n'), data: result }
      },
      getSettings: async () => ({ ok: true, log: 'Đọc settings.json', data: await readSettings(), at: Date.now() }),
      saveSettings: async (input: any) => {
        try {
          const cur = JSON.parse(await fs.readFile(SETTINGS, 'utf8').catch(() => '{}'))
          const next = {
            ...cur,
            auto_pull_startup: input?.autoPull !== false,
            auto_push_startup: input?.autoPush === true,
            auto_interval_min: Number(input?.intervalMin ?? 0) || 0,
            autoCheckUpdate: input?.autoCheckUpdate !== false,
            groupBy: String(input?.groupBy ?? cur.groupBy ?? 'kind'),
            repo_url: String(input?.repoUrl ?? cur.repo_url ?? ''),
            pushCode: input?.pushCode !== undefined ? !!input.pushCode : cur.pushCode !== false,
            pushData: input?.pushData !== undefined ? !!input.pushData : cur.pushData === true,
            autoPushUsb: input?.autoPushUsb !== undefined ? !!input.autoPushUsb : cur.autoPushUsb === true,
            autoPushMode: String(input?.autoPushMode ?? cur.autoPushMode ?? 'interval'),
          }
          await fs.writeFile(SETTINGS, JSON.stringify(next, null, 2), 'utf8')
          // Vừa bật tự động lần đầu -> cho autoTick kiểm tra & đẩy ngay (kể cả thay đổi đang có sẵn)
          const wasOn = cur.auto_push_startup === true || cur.autoPushUsb === true
          const nowOn = next.auto_push_startup === true || next.autoPushUsb === true
          if (!wasOn && nowOn) {
            autoBaseline = 'FORCE'
            autoLastPeriodic = 0
          }
          return { ok: true, log: 'Đã lưu settings.json', at: Date.now() }
        } catch (err: any) {
          return { ok: false, log: String(err?.message ?? err), at: Date.now() }
        }
      },
    })
    // Vòng tự động kiểm tra thay đổi mỗi ~12 giây (chế độ Ngay lập tức / Định kỳ xử lý trong autoTick)
    autoTimer = setInterval(() => { void autoTick() }, 12000)
    try { autoTimer?.unref?.() } catch { /* ignore */ }
    return () => {
      try {
        if (autoTimer) clearInterval(autoTimer)
      } catch {
        /* ignore */
      }
      // Plugin bi go/reload: dung script dang chay (neu co) de khong de tien trinh mo coi.
      try {
        if (jobChild && !jobChild.killed) jobChild.kill()
      } catch {
        /* ignore */
      }
    }
  },
}
