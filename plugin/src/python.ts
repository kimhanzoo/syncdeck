/**
 * Tìm Python 3 trên Windows (không hardcode 1 đường dẫn duy nhất).
 * Ưu tiên biến môi trường SYNCDECK_PYTHON → Python cài theo user → py launcher → PATH.
 */
import { execFile } from 'node:child_process'
import { promises as fs } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)
const HOME = homedir()

let cached: Promise<string> | null = null

async function exists(file: string): Promise<boolean> {
  try {
    await fs.access(file)
    return true
  } catch {
    return false
  }
}

async function findPython(): Promise<string> {
  const env = String(process.env.SYNCDECK_PYTHON || '').trim()
  if (env && (await exists(env))) return env

  // 1) Vị trí phổ biến trên Windows
  const direct = [
    path.join(HOME, 'AppData', 'Local', 'Python', 'bin', 'python.exe'),
    path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Python', 'Python3', 'python.exe'),
    'C:\\Python313\\python.exe',
    'C:\\Python312\\python.exe',
    'C:\\Python311\\python.exe',
  ].filter(Boolean)
  for (const p of direct) {
    if (await exists(p)) return p
  }

  // 2) Quét thư mục cài Python theo user (AppData\Local\Programs\Python\Python3xx)
  for (const base of [path.join(HOME, 'AppData', 'Local', 'Programs', 'Python'), path.join(HOME, 'AppData', 'Local', 'Python')]) {
    try {
      const entries = await fs.readdir(base, { withFileTypes: true })
      for (const e of entries) {
        if (!e.isDirectory()) continue
        for (const rel of [['python.exe'], ['bin', 'python.exe']]) {
          const p = path.join(base, e.name, ...rel)
          if (await exists(p)) return p
        }
      }
    } catch {
      /* thư mục không tồn tại */
    }
  }

  // 3) py launcher (Windows): py -3 -c "import sys; print(sys.executable)"
  try {
    const r = await execFileAsync('py', ['-3', '-c', 'import sys; print(sys.executable)'], {
      windowsHide: true,
      timeout: 5000,
    })
    const p = String(r.stdout || '').trim().split(/\r?\n/)[0]
    if (p && (await exists(p))) return p
  } catch {
    /* không có py launcher */
  }

  // 4) where python (bỏ alias Microsoft Store nếu file không tồn tại)
  try {
    const r = await execFileAsync('where', ['python'], { windowsHide: true, timeout: 5000 })
    for (const line of String(r.stdout || '').split(/\r?\n/)) {
      const p = line.trim()
      if (p && (await exists(p))) return p
    }
  } catch {
    /* không có python trong PATH */
  }

  // 5) Để spawn báo lỗi rõ ràng nếu PATH có python
  return 'python'
}

export function pythonExe(): Promise<string> {
  if (!cached) cached = findPython()
  return cached
}

export function resetPythonExe(): void {
  cached = null
}
