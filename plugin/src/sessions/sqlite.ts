/**
 * Truy vấn opencode.db (SQLite) bằng python stdlib sqlite3 (có sẵn, không thêm dependency).
 * Dùng execFile(argv) - không qua shell, an toàn trên Windows.
 */
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { pythonExe } from '../python.ts'

const execFileAsync = promisify(execFile)

export async function querySqlite(dbPath: string, sql: string): Promise<any[]> {
  try {
    // Chỉ SELECT, mở read-only để không khóa DB đang chạy
    const script = [
      'import json,sqlite3,sys',
      'c=sqlite3.connect("file:"+sys.argv[1]+"?mode=ro",uri=True)',
      'c.row_factory=sqlite3.Row',
      'print(json.dumps([dict(r) for r in c.execute(sys.argv[2]).fetchall()],ensure_ascii=False,default=str))',
    ].join('\n')
    const r = await execFileAsync(await pythonExe(), ['-c', script, dbPath, sql], {
      windowsHide: true,
      timeout: 30000,
      maxBuffer: 32 * 1024 * 1024,
    })
    const out = String(r.stdout ?? '').trim()
    return out ? JSON.parse(out) : []
  } catch {
    return []
  }
}

/** Lấy danh sách bảng của DB (để chẩn đoán schema). */
export async function listTables(dbPath: string): Promise<string[]> {
  const rows = await querySqlite(dbPath, "SELECT name FROM sqlite_master WHERE type='table'")
  return rows.map((r) => String(r.name))
}
