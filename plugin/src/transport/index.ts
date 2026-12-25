/**
 * Transport abstraction: GitHub + USB.
 * GitTransport: bọc sync_gui.py --cli push/pull.
 * UsbTransport: scan ổ USB, đọc manifest, copy file.
 */
import { execFile } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { promises as fs } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { pythonExe } from '../python.ts'

const execFileAsync = promisify(execFile)
const HOME = homedir()
const GUI_DIR = path.join(HOME, '.config', 'opencode', 'syncdeck-win')
const GUI_PY = path.join(GUI_DIR, 'sync_gui.py')

// ── Interface ──
export interface Transport {
  push(): Promise<{ ok: boolean; log: string }>
  pull(): Promise<{ ok: boolean; log: string }>
  status(): Promise<{ branch: string; last: string; dirty: number; ahead: string }>
}

export interface TransportItem {
  id: string
  name: string
  type: 'config' | 'session' | 'project' | 'heavy'
  size: number
  onRemote: boolean
  onLocal: boolean
  onUsb?: boolean
}

// ── GitTransport ──
export class GitTransport implements Transport {
  async push(): Promise<{ ok: boolean; log: string }> {
    try {
      const r = await execFileAsync(await pythonExe(), [GUI_PY, '--cli', 'push'], {
        maxBuffer: 64 * 1024 * 1024,
        windowsHide: true,
        timeout: 20 * 60 * 1000,
      })
      return { ok: true, log: String(r.stdout ?? '').trim().slice(-4000) }
    } catch (err: any) {
      return {
        ok: false,
        log: `${String(err?.stdout ?? '')}\n${String(err?.stderr ?? err?.message ?? err)}`.slice(-4000),
      }
    }
  }

  async pull(): Promise<{ ok: boolean; log: string }> {
    try {
      const r = await execFileAsync(await pythonExe(), [GUI_PY, '--cli', 'pull'], {
        maxBuffer: 64 * 1024 * 1024,
        windowsHide: true,
        timeout: 20 * 60 * 1000,
      })
      return { ok: true, log: String(r.stdout ?? '').trim().slice(-4000) }
    } catch (err: any) {
      return {
        ok: false,
        log: `${String(err?.stdout ?? '')}\n${String(err?.stderr ?? err?.message ?? err)}`.slice(-4000),
      }
    }
  }

  async status(): Promise<{ branch: string; last: string; dirty: number; ahead: string }> {
    const REPO = path.join(HOME, '.local', 'share', 'opencode', 'syncdeck', 'repo')
    const git = async (args: string[]) => {
      try {
        const r = await execFileAsync('git', ['-C', REPO, ...args], {
          maxBuffer: 32 * 1024 * 1024,
          windowsHide: true,
        })
        return String(r.stdout ?? '').trim()
      } catch {
        return ''
      }
    }
    const [branch, last, porcelain] = await Promise.all([
      git(['rev-parse', '--abbrev-ref', 'HEAD']),
      git(['log', '-1', '--format=%h %ad %s', '--date=format:%d/%m %H:%M']),
      git(['status', '--porcelain']),
    ])
    const sb = await git(['status', '-sb'])
    const m = sb.match(/\[ahead (\d+)(?:, behind (\d+))?\]|behind (\d+)/)
    const ahead = m ? (m[1] ? `ahead ${m[1]}` : 'sạch với origin') : 'sạch với origin'
    return {
      branch,
      last,
      dirty: porcelain ? porcelain.split('\n').filter(Boolean).length : 0,
      ahead,
    }
  }
}

// ── UsbTransport ──
export interface UsbDrive {
  letter: string
  label: string
  hasManifest: boolean
  projects: string[]
  size: number
}

export interface UsbManifest {
  version: number
  updated_at: string
  usb_path: string
  projects?: Array<{ ten: string; path: string }>
  sessions?: Array<{ id: string; title: string; file: string }>
}

export class UsbTransport {
  async scanDrives(): Promise<UsbDrive[]> {
    const letters = ['E', 'F', 'G', 'H', 'I', 'J']
    const exist = await Promise.all(
      letters.map((L) => fs.stat(L + ':\\').then(() => true).catch(() => false)),
    )
    const found = letters.filter((_, i) => exist[i])
    const drives = await Promise.all(
      found.map(async (L) => {
        const root = L + ':\\'
        const [label, manifestPath] = await Promise.all([
          execFileAsync(
            'powershell',
            ['-NoProfile', '-Command', `(Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='${L}:'").VolumeName`],
            { windowsHide: true, timeout: 5000 },
          )
            .then((r: any) => String(r.stdout ?? '').trim())
            .catch(() => ''),
          fs
            .stat(path.join(root, 'opencode-lam-viec', 'manifest.json'))
            .then(() => path.join(root, 'opencode-lam-viec', 'manifest.json'))
            .catch(() => ''),
        ])

        let projects: string[] = []
        let size = 0
        if (manifestPath) {
          try {
            const manifest: UsbManifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'))
            projects = (manifest.projects || []).map((p) => p.ten)
            // Tính tổng kích thước
            for (const p of manifest.projects || []) {
              const projDir = path.join(root, 'opencode-lam-viec', p.ten)
              size += await this.dirSize(projDir).catch(() => 0)
            }
          } catch {
            /* manifest lỗi, bỏ qua */
          }
        }

        return { letter: L, label, hasManifest: !!manifestPath, projects, size }
      }),
    )
    return drives
  }

  async readManifest(usbPath: string): Promise<UsbManifest | null> {
    const manifestPath = path.join(usbPath, 'opencode-lam-viec', 'manifest.json')
    try {
      return JSON.parse(await fs.readFile(manifestPath, 'utf8'))
    } catch {
      return null
    }
  }

  async exportToUsb(
    usbPath: string,
    options: { projects: string[]; sessions: string[]; heavy: boolean },
  ): Promise<{ ok: boolean; log: string }> {
    const log: string[] = []
    const dest = path.join(usbPath, 'opencode-lam-viec')
    await fs.mkdir(dest, { recursive: true })

    // Export projects
    for (const ten of options.projects) {
      const src = this.findProjectPath(ten)
      if (!src) {
        log.push(`[SKIP] ${ten}: không tìm thấy đường dẫn`)
        continue
      }
      const projDest = path.join(dest, ten)
      await this.copyDir(src, projDest, options.heavy ? [] : ['node_modules', '.venv', 'dist', 'build'])
      log.push(`[OK] ${ten} -> ${projDest}`)
    }

    // Export sessions
    if (options.sessions.length > 0) {
      const sessionsDir = path.join(dest, 'sessions', 'exports')
      await fs.mkdir(sessionsDir, { recursive: true })
      // TODO: gọi sessions module để export từng phiên
      log.push(`[TODO] Export ${options.sessions.length} phiên vào USB`)
    }

    // Ghi manifest
    const manifest: UsbManifest = {
      version: 1,
      updated_at: new Date().toISOString(),
      usb_path: usbPath,
      projects: options.projects.map((ten) => ({ ten, path: this.findProjectPath(ten) || '' })),
    }
    await fs.writeFile(
      path.join(dest, 'manifest.json'),
      JSON.stringify(manifest, null, 2),
      'utf8',
    )
    log.push(`[OK] Ghi manifest.json`)

    return { ok: true, log: log.join('\n') }
  }

  async importFromUsb(
    usbPath: string,
    options: { projects: string[]; sessions: string[] },
  ): Promise<{ ok: boolean; log: string }> {
    const log: string[] = []
    const src = path.join(usbPath, 'opencode-lam-viec')

    // Import projects
    for (const ten of options.projects) {
      const projSrc = path.join(src, ten)
      const projDest = this.findProjectPath(ten)
      if (!projDest) {
        log.push(`[SKIP] ${ten}: không tìm thấy đường dẫn đích`)
        continue
      }
      await this.copyDir(projSrc, projDest, [])
      log.push(`[OK] ${ten}: ${projSrc} -> ${projDest}`)
    }

    // Import sessions
    if (options.sessions.length > 0) {
      // TODO: gọi sessions module để import từng phiên
      log.push(`[TODO] Import ${options.sessions.length} phiên từ USB`)
    }

    return { ok: true, log: log.join('\n') }
  }

  private findProjectPath(ten: string): string | null {
    // Đọc từ du_an.json
    const DU_AN = path.join(GUI_DIR, 'du_an.json')
    try {
      const list = JSON.parse(readFileSync(DU_AN, 'utf8')).du_an || []
      const proj = list.find((p: any) => p.ten === ten)
      return proj?.path || null
    } catch {
      return null
    }
  }

  private async dirSize(dir: string): Promise<number> {
    let total = 0
    const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => [])
    for (const e of entries) {
      const p = path.join(dir, e.name)
      if (e.isDirectory()) total += await this.dirSize(p)
      else if (e.isFile()) total += (await fs.stat(p).catch(() => null))?.size ?? 0
    }
    return total
  }

  private async copyDir(src: string, dest: string, skip: string[]): Promise<void> {
    await fs.mkdir(dest, { recursive: true })
    const entries = await fs.readdir(src, { withFileTypes: true })
    for (const e of entries) {
      if (skip.includes(e.name)) continue
      const s = path.join(src, e.name)
      const d = path.join(dest, e.name)
      if (e.isDirectory()) {
        await this.copyDir(s, d, skip)
      } else {
        await fs.copyFile(s, d)
      }
    }
  }
}
