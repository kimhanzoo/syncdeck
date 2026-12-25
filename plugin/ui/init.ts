/**
 * SyncDeck — Panel UI (Psychoscript contract 1.22), style theo Auto Router.
 * Một màn duy nhất, chia rõ:
 *   1. Lịch sử chat (các phiên trong opencode.db)   4. Dự án (7 thư mục git)
 *   2. Bộ nhớ (MEMORY.md, LESSONS.md…)               5. Dữ liệu nặng (node_modules, dataset → USB)
 *   3. Cấu hình & kỹ năng (opencode.json, skill, plugin)
 * Nút chính gọi RPC thật: push / pull / donggoi / usbSave / usbOpen.
 */
import plugin from '@opencode/plugin'
import ui from '@opencode/ui'
import { createSettingsUi } from './settings.ts'
import { pal, refreshPalette, toneColor, toneVariant, type Tone } from './theme.ts'
import { kids, badge, muted } from './widgets.ts'

const RPC = 'syncdeck'
const PANEL = 'syncdeck'

type SessionItem = {
  id: string
  title: string
  created_at: number
  updated_at?: number | null
  onLocal: boolean
  onGithub: boolean
  onUsb: boolean
  size: number
  directory?: string
}

type UsbDrive = { letter: string; label: string; hasFolder: boolean }
type Preview = {
  github: { hasRepo: boolean; behind: number; ahead: number; last: string; error: string }
  usb: Array<{ letter: string; label: string; date: string; projects: number; full: boolean; hasConfig: boolean; hasDb: boolean; sessions?: number }>
}
type ProjectRow = { ten: string; path: string; branch: string; dirty: number; state: string; note: string }
type TrackRow = { label: string; prefix: string; files: number; sizeMb: string; last: string; state: string; note: string }
type MemoryInfo = { files: number; size: number; names: string[] }
type AuthStatus = {
  installed: boolean
  loggedIn: boolean
  login: string
  repoUrl: string
  repo: string
  repoExists: boolean
  ready: boolean
  loginPending: boolean
  userCode: string
  verifyUrl: string
  loginError: string
}

function parseAuth(a: any, prev: AuthStatus | null): AuthStatus | null {
  if (!a) return prev
  return {
    installed: !!a.installed,
    loggedIn: !!a.loggedIn,
    login: String(a.login || ''),
    repoUrl: String(a.repoUrl || ''),
    repo: String(a.repo || ''),
    repoExists: !!a.repoExists,
    ready: !!a.ready,
    loginPending: !!a.loginPending,
    userCode: String(a.userCode || ''),
    verifyUrl: String(a.verifyUrl || 'https://github.com/login/device'),
    loginError: String(a.loginError || ''),
  }
}

export default plugin.defineWindow((ctx) => {
  const Server = ctx.GetService('Server')
  const Layout = ctx.GetService('Layout')
  const Sessions = ctx.GetService('Sessions')
  const Theme = ctx.GetService('Theme')
  const Dialog = ctx.GetService('Dialog')
  const changed = ctx.CreateSignal()

  try {
    refreshPalette(Theme)
    Theme?.Changed?.Connect(() => {
      refreshPalette(Theme)
      changed.Fire()
    })
  } catch {
    /* ignore */
  }

  let st = {
    branch: '',
    last: '',
    dirty: 0,
    ahead: '',
    sessions: [] as SessionItem[],
    projects: [] as ProjectRow[],
    trackRows: [] as TrackRow[],
    memory: { files: 0, size: 0, names: [] } as MemoryInfo,
    auth: null as AuthStatus | null,
    preview: null as Preview | null,
    usbDrives: [] as UsbDrive[],
    usbSel: '',
    busy: false,
    phase: '',
    pct: null as number | null,
    jobId: 0,
    jobSeen: 0,
    restartAsk: '',
    log: '',
    error: '',
    open: { duan: false } as Record<string, boolean>,
  }

  const opts = () => ({ server: 'local' })

  async function call(method: string, data: any = {}) {
    const res = await Server.RpcAsync(RPC, method, data, opts())
    if (!res || !res.ok) throw new Error(String(res?.error || res?.text || 'HTTP ' + String(res?.status ?? 0)))
    const j = res.json
    if (j && typeof j === 'object' && Object.prototype.hasOwnProperty.call(j, 'output')) return j.output
    return j
  }

  async function refresh() {
    try {
      const [statusRes, trackRes, projRes, sessRes, usbRes, memRes, authRes]: any[] = await Promise.all([
        call('status'),
        call('track'),
        call('projects'),
        call('listSessions'),
        call('usbDrives').catch(() => ({ drives: [] })),
        call('memory').catch(() => ({ files: 0, size: 0, names: [] })),
        call('authStatus').catch(() => null),
      ])
      const list: SessionItem[] = Array.isArray(sessRes?.data) ? sessRes.data : []
      const drives: UsbDrive[] = Array.isArray(usbRes?.drives) ? usbRes.drives : []
      let usbSel = st.usbSel
      if (!drives.some((d) => d.letter === usbSel)) {
        usbSel = (drives.find((d) => d.hasFolder) || drives[0])?.letter || ''
      }
      st = {
        ...st,
        branch: String(statusRes?.branch ?? ''),
        last: String(statusRes?.last ?? ''),
        dirty: Number(statusRes?.dirty ?? 0),
        ahead: String(statusRes?.ahead ?? ''),
        sessions: list,
        projects: Array.isArray(projRes?.rows) ? projRes.rows : [],
        trackRows: Array.isArray(trackRes?.rows) ? trackRes.rows : [],
        memory: {
          files: Number(memRes?.files ?? 0),
          size: Number(memRes?.size ?? 0),
          names: Array.isArray(memRes?.names) ? memRes.names : [],
        },
        auth: parseAuth(authRes, st.auth),
        usbDrives: drives,
        usbSel,
        error: '',
      }
    } catch (e: any) {
      st = { ...st, error: 'Chưa gọi được server OpenCode (' + String(e?.message ?? e) + ') — đang tự thử lại mỗi 2 giây…' }
    }
    changed.Fire()
    // Không chờ preview (git fetch + đọc USB có thể lâu/mạng chậm) — về sau tự cập nhật gợi ý.
    void call('preview')
      .then((p: any) => {
        if (p && p.github && Array.isArray(p.usb)) {
          st = { ...st, preview: p as Preview }
          changed.Fire()
        }
      })
      .catch(() => {
        /* bỏ qua */
      })
  }

  /**
   * Bắt đầu tác vụ nền: RPC `start` trả về ngay (không giữ HTTP request lâu -> tránh bị cắt 499),
   * còn tiến độ/kết quả do vòng theo dõi bên dưới hỏi RPC `progress` mỗi 0,7s.
   */
  async function run(method: string, busyText: string, data: any = {}) {
    if (st.busy) return
    st = { ...st, log: '', phase: busyText, pct: null }
    changed.Fire()
    try {
      const res: any = await call('start', { method, data })
      if (res?.ok === false) {
        st = { ...st, busy: false, phase: '', log: String(res?.log || 'Không chạy được.') }
        changed.Fire()
        return
      }
      st = { ...st, busy: true }
      changed.Fire()
    } catch (e: any) {
      st = { ...st, busy: false, phase: '', log: 'Lỗi: ' + String(e?.message ?? e) }
      changed.Fire()
    }
  }

  /** Dừng tác vụ đang chạy (Đẩy/Kéo/Đóng gói/USB/Dọn rác). */
  async function cancelRun() {
    try {
      const res: any = await call('cancel')
      st = { ...st, busy: false, pct: null, phase: '', log: String(res?.log || 'Đã dừng tác vụ.') }
    } catch (e: any) {
      st = { ...st, log: 'Lỗi dừng: ' + String(e?.message ?? e) }
    }
    changed.Fire()
  }

  // ── Phân loại phiên ──
  function normDir(dir?: string): string {
    const d = String(dir || '').replace(/\\/g, '/').replace(/\/+$/, '')
    return d || '(không rõ thư mục)'
  }

  function isTempDir(d: string): boolean {
    return /(^|\/)temp(\/|$)/i.test(d)
  }

  /** Rác = phiên tự động (memory/cron) hoặc phiên thử nghiệm tạm. Không cần sao lưu. */
  function isTrash(s: SessionItem): boolean {
    const t = String(s.title || '')
    if (/^Ôn bài & tự rút bài học \(memory\)/i.test(t)) return true
    if (/^auto-router test/i.test(t)) return true
    if (/^(route-test|OK request|smoke)/i.test(t)) return true
    return isTempDir(normDir(s.directory))
  }

  function formatKb(bytes: number): string {
    if (!bytes) return '0 KB'
    if (bytes < 1024) return bytes + ' B'
    if (bytes < 1048576) return Math.round(bytes / 1024) + ' KB'
    return (bytes / 1048576).toFixed(1) + ' MB'
  }

  function toggleSection(key: string) {
    st = { ...st, open: { ...st.open, [key]: !st.open[key] } }
    changed.Fire()
  }

  // ── Vẽ giao diện ──
  function statusBadge() {
    if (st.error) return badge('lỗi', 'bad')
    if (st.busy) return badge('đang chạy…', 'info')
    if (st.dirty) return badge(st.dirty + ' file chưa đẩy', 'warn')
    return badge('đã đồng bộ', 'ok')
  }

  /** Gọi RPC không thuộc job (githubLogin/githubInstall/githubSetup), hiện log. */
  async function ask(method: string) {
    try {
      const res: any = await call(method)
      if (method === 'githubSetup') {
        if (res?.ok === false) {
          st = { ...st, log: String(res?.log || 'Lỗi kết nối GitHub.') }
        } else {
          st = { ...st, log: String(res?.log || ''), busy: true, phase: String(res?.log || 'Đang đẩy lên GitHub…') }
        }
      } else {
        st = { ...st, log: String(res?.log || '') }
      }
      changed.Fire()
      if (method === 'githubLogin' || method === 'githubOpen' || method === 'githubCopy') {
        await refresh()
      }
    } catch (e: any) {
      st = { ...st, log: 'Lỗi: ' + String(e?.message ?? e) }
      changed.Fire()
    }
  }

  async function doRestart() {
    st = { ...st, restartAsk: '', log: 'Đang khởi động lại OpenCode…' }
    changed.Fire()
    try {
      const res: any = await call('restartApp')
      if (res?.ok === false) {
        st = { ...st, log: String(res?.log || 'Không khởi động lại được. Hãy thoát và mở lại OpenCode thủ công.') }
        changed.Fire()
      }
    } catch (e: any) {
      st = { ...st, log: 'Không khởi động lại được: ' + String(e?.message ?? e) + '. Hãy thoát và mở lại OpenCode thủ công.' }
      changed.Fire()
    }
  }

  /** Sau Kéo về / Nhập từ USB: hỏi xác nhận rồi tự khởi động lại app để hiển thị đầy đủ. */
  async function askRestart(kind: string) {
    const what = kind === 'pull' ? 'kéo về từ GitHub' : kind === 'usbOpen' ? 'nhập từ USB' : 'dọn phiên rác'
    const body =
      (kind === 'cleanTrash'
        ? 'Đã xoá các phiên rác (memory/cron + test/Temp) khỏi opencode.db (có backup .ban-cu). '
        : 'Đã ' + what + ' dữ liệu mới (cấu hình + bộ nhớ + lịch sử chat' + (kind === 'usbOpen' ? ' + code dự án' : '') + '). ') +
      'Cần khởi động lại OpenCode để hiển thị đầy đủ lịch sử chat' + (kind === 'cleanTrash' ? '.' : ' và áp dụng cấu hình.') + ' Khởi động lại ngay?'
    try {
      if (Dialog?.ConfirmAsync) {
        const yes = await Dialog.ConfirmAsync({
          title: 'Khởi động lại OpenCode?',
          body,
          confirmLabel: 'Khởi động lại ngay',
          cancelLabel: 'Để sau',
        })
        if (yes) {
          await doRestart()
        } else {
          st = { ...st, log: (st.log ? st.log + '\n' : '') + 'Chưa khởi động lại — thoát và mở lại OpenCode khi tiện để thấy đầy đủ.' }
          changed.Fire()
        }
        return
      }
    } catch {
      /* Dialog lỗi -> dùng khung xác nhận ngay trong panel */
    }
    st = { ...st, restartAsk: kind }
    changed.Fire()
  }

  /** Khung xác nhận khởi động lại (fallback nếu Dialog không dùng được). */
  function restartBanner(view: any) {
    if (!st.restartAsk) return null
    const kind = st.restartAsk
    return ui.col(
      { w: 'full', gap: 6, px: 10, py: 8, radius: 12, gradient: pal.cardBg, angle: 180, border: pal.tok.borderSoft, borderWidth: 1, shrink: false },
      [
        ui.text('ĐÃ CẬP NHẬT DỮ LIỆU', { size: 10, weight: 'bold', color: pal.headFg, tracking: 0.8 }),
        muted('Đã ' + (kind === 'pull' ? 'kéo về từ GitHub' : kind === 'usbOpen' ? 'nhập từ USB' : 'dọn phiên rác') + '. Cần khởi động lại OpenCode để hiển thị đầy đủ cấu hình + lịch sử chat.', { size: 10, wrap: true }),
        ui.row({ gap: 6, align: 'center', wrap: true, shrink: false }, kids(
          actionButton(view, 'Khởi động lại ngay', () => { void doRestart() }, { primary: true }),
          actionButton(view, 'Để sau', () => { st = { ...st, restartAsk: '' }; changed.Fire() }, {}),
        )),
      ],
    )
  }

  /** Khung "KẾT NỐI GITHUB" hiện khi chưa sẵn sàng: cài gh -> đăng nhập -> tạo repo & đẩy. */
  function authBanner(view: any) {
    const a = st.auth
    if (a?.ready) return null
    const body: any[] = []
    if (!a) {
      body.push(muted('Đang kiểm tra kết nối GitHub…', { size: 10 }))
    } else if (!a.installed) {
      body.push(muted('Máy chưa có GitHub CLI (gh). Cài để đồng bộ qua GitHub.', { size: 10, wrap: true }))
      body.push(
        ui.row({ gap: 6, align: 'center', shrink: false }, kids(
          actionButton(view, 'Cài GitHub CLI', () => ask('githubInstall'), { primary: true }),
          muted('cửa sổ winget sẽ mở ra', { size: 9, grow: 1, wrap: true }),
        )),
      )
    } else if (!a.loggedIn) {
      if (a.loginPending && a.userCode) {
        body.push(
          muted('Trang xác thực GitHub đã tự mở. Dán mã bên dưới (đã copy sẵn clipboard) rồi bấm ủy quyền:', { size: 10, wrap: true }),
        )
        body.push(
          ui.box(
            { w: 'full', px: 10, py: 8, radius: 10, fill: pal.tok.raised, border: pal.tok.borderSoft, borderWidth: 1, align: 'center' },
            [ui.text(a.userCode, { size: 20, weight: 'bold', mono: true, color: toneColor('info'), selectable: true })],
          ),
        )
        body.push(
          ui.row({ gap: 6, align: 'center', wrap: true, shrink: false }, kids(
            actionButton(view, 'Copy mã', () => ask('githubCopy'), { primary: true }),
            actionButton(view, 'Mở trang xác thực', () => ask('githubOpen'), {}),
            actionButton(view, 'Kiểm tra lại', () => { void refresh() }, {}),
          )),
        )
        body.push(muted('Đang chờ bạn xác nhận trên GitHub — plugin tự kiểm tra lại mỗi ~5 giây.', { size: 9 }))
      } else {
        if (a.loginError) body.push(ui.text(a.loginError, { size: 10, color: toneColor('bad'), wrap: true }))
        else body.push(muted('Chưa đăng nhập GitHub. Bấm nút để lấy mã xác thực — mã hiện ở đây, trình duyệt tự mở.', { size: 10, wrap: true }))
        body.push(
          ui.row({ gap: 6, align: 'center', shrink: false }, kids(
            actionButton(view, a.loginError ? 'Đăng nhập GitHub lại' : 'Đăng nhập GitHub', () => ask('githubLogin'), { primary: true }),
            actionButton(view, 'Kiểm tra lại', () => { void refresh() }, {}),
          )),
        )
      }
    } else if (!a.repoExists) {
      body.push(
        muted('Đã đăng nhập @' + (a.login || '?') + '. Chưa có repo ' + (a.repo || 'my-opencode-config') + ' — bấm tạo repo private & đẩy lên, hoặc chỉ cần bấm Đẩy lên GitHub / Kéo về (plugin tự tạo repo nếu chưa có).', { size: 10, wrap: true }),
      )
      body.push(
        ui.row({ gap: 6, align: 'center', shrink: false }, kids(
          actionButton(view, 'Tạo repo & đẩy lên', () => ask('githubSetup'), { primary: true }),
          actionButton(view, 'Kiểm tra lại', () => { void refresh() }, {}),
        )),
      )
    } else {
      body.push(muted('Chưa sẵn sàng kết nối GitHub.', { size: 10 }))
    }
    return ui.col({ w: 'full', gap: 6, px: 10, py: 8, radius: 12, gradient: pal.cardBg, angle: 180, border: pal.tok.borderSoft, borderWidth: 1 }, [
      ui.row({ w: 'full', gap: 6, align: 'center', shrink: false }, kids(
        ui.text('KẾT NỐI GITHUB', { size: 10, weight: 'bold', color: pal.headFg, tracking: 0.8, grow: 1 }),
        a?.login ? muted('@' + a.login, { size: 9.5 }) : null,
      )),
      ...body,
    ])
  }

  function stateTone(state: string): Tone {
    if (/lỗi|thiếu|chưa có/.test(state)) return 'bad'
    if (/chưa đẩy|thay đổi/.test(state)) return 'warn'
    return 'ok'
  }

  /** Một dòng mô tả loại dữ liệu: tên + chi tiết + trạng thái. */
  function dataRow(title: string, detail: string, state: string, tone: Tone, extra?: any) {
    return ui.row({ w: 'full', gap: 8, align: 'center', shrink: false }, [
      ui.col({ gap: 0, grow: 1, minW: 0 }, [
        ui.row({ gap: 6, align: 'center', shrink: false }, kids(
          ui.text(title, { size: 11, weight: 'semibold', color: pal.tok.text, noWrap: true }),
          extra,
        )),
        muted(detail, { size: 9.5, wrap: true }),
      ]),
      badge(state, tone, true),
    ])
  }

  function previewLine(title: string, detail: string, tag: string, tone: Tone) {
    return ui.row(
      { w: 'full', gap: 6, align: 'center', shrink: false, px: 6, py: 3, radius: 8, fill: pal.tok.raised, border: pal.tok.borderSoft, borderWidth: 1 },
      [
        ui.text(title, { size: 10, weight: 'semibold', color: toneColor(tone), noWrap: true }),
        muted(detail, { size: 9, grow: 1, wrap: true }),
        badge(tag, tone, true),
      ],
    )
  }

  /** Gợi ý cần Kéo về (GitHub có commit mới) / Nhập từ USB (có bản sao lưu) — từ RPC preview. */
  function previewHints(view: any): any[] {
    const out: any[] = []
    const g = st.preview?.github
    if (g && st.auth?.ready) {
      if (!g.hasRepo) {
        out.push(previewLine('GitHub:', 'Máy này chưa có repo local — bấm Kéo về để tải lần đầu (có thể lâu).', 'cần kéo về', 'warn'))
      } else if (g.behind > 0) {
        out.push(previewLine('GitHub:', `${g.behind} commit mới${g.last ? ' (' + g.last + ')' : ''} — bấm Kéo về để cập nhật.`, 'có bản mới', 'warn'))
      } else if (g.ahead > 0) {
        out.push(previewLine('GitHub:', `${g.ahead} commit địa phương chưa đẩy — bấm Đẩy lên GitHub.`, 'chưa đẩy', 'info'))
      }
    }
    for (const u of st.preview?.usb || []) {
      const bits = [
        u.date ? 'lưu ' + u.date : '',
        u.projects ? u.projects + ' dự án' : '',
        u.hasConfig ? 'cấu hình + bộ nhớ' : '',
        u.hasDb ? (u.sessions ? 'lịch sử chat (' + u.sessions + ' phiên)' : 'lịch sử chat') : '',
      ].filter(Boolean)
      out.push(previewLine('USB ' + u.letter + ':', (bits.length ? bits.join(' · ') + ' — ' : '') + 'bấm Nhập từ USB để lấy.', 'có dữ liệu', 'info'))
    }
    return out
  }

  function summaryCard(view: any) {
    const chatRow = st.trackRows.find((r) => r.prefix === 'data/sessions')
    const cfgRow = st.trackRows.find((r) => r.prefix === 'config')
    const trash = st.sessions.filter(isTrash).length
    const work = st.sessions.length - trash
    const dirtyProjects = st.projects.filter((p) => p.dirty > 0).length
    const memoryNames = st.memory.names.slice(0, 3).join(', ')

    return ui.col({ w: 'full', gap: 8, px: 8, py: 6, radius: 12, gradient: pal.cardBg, angle: 180, border: pal.tok.borderSoft, borderWidth: 1, shrink: false }, [
      ui.row({ w: 'full', gap: 6, align: 'center', shrink: false }, [
        ui.text('SẼ ĐỒNG BỘ', { size: 10, weight: 'bold', color: pal.headFg, tracking: 0.8, grow: 1 }),
        muted('qua GitHub', { size: 9 }),
      ]),
      ...previewHints(view),
      dataRow(
        'Lịch sử chat',
        `${st.sessions.length} phiên (${work} cần lưu · ${trash} rác)` + (chatRow?.sizeMb && chatRow.sizeMb !== '-' ? ` · ${chatRow.sizeMb}` : ''),
        chatRow?.state?.includes('thay đổi') ? 'chưa đẩy' : 'đã lưu',
        chatRow?.state?.includes('thay đổi') ? 'warn' : 'ok',
      ),
      dataRow(
        'Bộ nhớ',
        st.memory.files ? `${memoryNames}${st.memory.files > 3 ? '…' : ''} · ${formatKb(st.memory.size)}` : 'chưa có file bộ nhớ',
        st.memory.files ? 'đi kèm cấu hình' : 'trống',
        st.memory.files ? 'info' : 'muted',
      ),
      dataRow(
        'Cấu hình & kỹ năng',
        'opencode.json, skill, agent, plugin' + (cfgRow?.sizeMb && cfgRow.sizeMb !== '-' ? ` · ${cfgRow.sizeMb}` : ''),
        cfgRow?.state?.includes('thay đổi') ? 'chưa đẩy' : 'đã lưu',
        cfgRow?.state?.includes('thay đổi') ? 'warn' : 'ok',
      ),
      dataRow(
        'Dự án',
        st.projects.length + ' dự án' + (dirtyProjects ? ` · ${dirtyProjects} chưa đóng gói` : ' · tất cả đã đẩy'),
        dirtyProjects ? 'cần đóng gói' : 'đã lưu',
        dirtyProjects ? 'warn' : 'ok',
      ),
      dataRow(
        'Dữ liệu nặng',
        'node_modules, dataset, build — tuỳ chọn kèm GitHub · USB luôn đủ',
        st.usbDrives.length ? 'lưu qua USB' : 'chưa cắm USB',
        st.usbDrives.length ? 'info' : 'muted',
      ),
    ])
  }

  function projectsBody(view: any) {
    return ui.col({ gap: 3, w: 'full' }, kids(
      ...st.projects.map((p) =>
        ui.row({ key: 'pj-' + p.ten, gap: 6, align: 'center', shrink: false }, [
          ui.text(p.ten, { size: 10.5, weight: 'medium', color: pal.tok.text, grow: 1, noWrap: true, truncate: true }),
          badge(p.dirty ? p.dirty + ' chưa đẩy' : 'sạch', p.dirty ? 'warn' : 'ok', true),
        ]),
      ),
      st.projects.length === 0 ? muted('Chưa có dự án trong du_an.json.', { size: 10 }) : null,
    ))
  }

  // ── Nút chính ──
  function actionButton(view: any, text: string, onPress: any, opts2: any = {}) {
    const primary = !!opts2.primary
    return ui.box({
      px: 10, py: 5, radius: 8, shrink: false, hover: 'surface-hover',
      borderWidth: 1,
      fill: primary ? toneColor('info') : pal.tok.raised,
      border: primary ? toneColor('info') : pal.tok.borderSoft,
      opacity: opts2.disabled ? 0.45 : undefined,
      onPress: opts2.disabled ? undefined : view.Handler(onPress),
    }, [
      ui.text(text, { size: 10.5, weight: 'semibold', color: primary ? pal.tok.text : pal.tok.text, noWrap: true }),
    ])
  }

  /** Nút chỉ có icon: dùng cho Làm mới (vòng tròn xoay). */
  function iconButton(view: any, icon: string, help: string, onPress: any, opts2: any = {}) {
    return ui.box({
      w: 28, h: 26, align: 'center', justify: 'center', shrink: false, hover: 'surface-hover',
      radius: 8, borderWidth: 1, fill: pal.tok.raised, border: pal.tok.borderSoft,
      opacity: opts2.disabled ? 0.45 : undefined,
      onPress: opts2.disabled ? undefined : view.Handler(onPress),
      help, label: help,
    }, [ui.icon(icon, { size: 14, color: pal.tok.text })])
  }

  function build(view: any) {
    const status = statusBadge()
    const canSync = !!st.auth && st.auth.installed && st.auth.loggedIn
    const notReady = !canSync
    const usbReady = st.usbDrives.length > 0
    const usbSel = st.usbSel || (st.usbDrives.find((d) => d.hasFolder) || st.usbDrives[0])?.letter || ''

    return ui.col({ w: 'full', h: 'full', gap: 8, minH: 0 }, kids(
      // Header
      ui.col({ w: 'full', gap: 0, px: 10, py: 8, gradient: pal.cardBg, angle: 180, border: pal.tok.borderSoft, borderWidth: 1, clip: 12 }, [
        ui.row({ w: 'full', gap: 8, align: 'center', shrink: false }, [
          ui.icon('panel', { size: 16, color: toneColor('info') }),
          ui.text('SyncDeck', { size: 13, weight: 'bold', color: pal.tok.text, grow: 1, noWrap: true }),
          status,
        ]),
        ui.row({ w: 'full', gap: 6, align: 'center', shrink: false }, [
          muted('nhánh ' + (st.branch || '…') + ' · ' + (st.ahead || 'ổn định'), { size: 9.5, grow: 1, noWrap: true, truncate: true }),
        ]),
      ]),

      // Kết nối GitHub (chỉ hiện khi chưa sẵn sàng)
      authBanner(view),

      // Xác nhận khởi động lại (khi Dialog không dùng được)
      restartBanner(view),

      // Nút thao tác chính
      ui.row({ w: 'full', gap: 6, align: 'center', wrap: true, shrink: false, px: 4 }, [
        actionButton(view, st.busy ? 'Đang chạy…' : 'Đẩy lên GitHub', () => run('push', 'Đang đẩy cấu hình + bộ nhớ + lịch sử chat + code dự án…'), { primary: true, disabled: st.busy || notReady }),
        actionButton(view, st.busy ? '…' : 'Kéo về', () => run('pull', 'Đang kéo dữ liệu từ GitHub về máy…'), { disabled: st.busy || notReady }),
        iconButton(view, 'refresh', 'Làm mới — quét lại thay đổi chưa đẩy, GitHub có commit mới, USB có bản sao lưu, đăng nhập GitHub', () => refresh(), { disabled: st.busy }),
        actionButton(view, 'Cài đặt', () => Layout.OpenSettings('syncdeck'), {}),
      ]),

      // Hàng USB: sáng lên khi phát hiện USB; xuất/nhập TOÀN BỘ (cấu hình + bộ nhớ + chat + code + data + thư viện)
      ui.row({ w: 'full', gap: 6, align: 'center', wrap: true, shrink: false, px: 8 }, kids(
        actionButton(view, st.busy ? '…' : 'Xuất ra USB', () => run('usbSave', 'Đang sao lưu toàn bộ ra USB…', { usb: usbSel + ':\\' }), { primary: usbReady, disabled: st.busy || !usbReady }),
        actionButton(view, st.busy ? '…' : 'Nhập từ USB', () => run('usbOpen', 'Đang nhập toàn bộ từ USB về máy…', { usb: usbSel + ':\\' }), { primary: usbReady, disabled: st.busy || !usbReady }),
        ...st.usbDrives.map((d) => {
          const on = d.letter === usbSel
          return ui.box({
            key: 'usb-drv-' + d.letter, px: 7, py: 3, radius: 8, shrink: false, hover: 'surface-hover', borderWidth: 1,
            border: on ? toneColor('ok') : pal.tok.borderSoft,
            fill: on ? pal.tok.raised : pal.tok.surface,
            onPress: view.Handler(() => { st = { ...st, usbSel: d.letter }; changed.Fire() }),
          }, [
            ui.text(d.letter + ':' + (d.label ? ' ' + d.label : ''), { size: 9.5, weight: on ? 'semibold' : 'regular', color: on ? toneColor('ok') : pal.tok.muted, noWrap: true }),
          ])
        }),
        !usbReady ? muted('chưa cắm USB', { size: 9.5 }) : null,
      )),

      // Thanh tiến độ khi đang chạy + nút Dừng
      st.busy
        ? ui.col({ w: 'full', gap: 4, px: 6, shrink: false }, [
            ui.row({ w: 'full', gap: 6, align: 'center', shrink: false }, [
              ui.text(st.phase || 'Đang chạy…', { size: 10, color: pal.tok.muted, grow: 1, noWrap: true, truncate: true }),
              ui.text(st.pct == null ? '…' : st.pct + '%', { size: 10, weight: 'semibold', color: toneColor('info'), mono: true, noWrap: true }),
            ]),
            ui.row({ w: 'full', gap: 6, align: 'center', shrink: false }, [
              ui.box({ grow: 1, minW: 0 }, [
                ui.progressBar({ value: st.pct ?? undefined, max: 100, indeterminate: st.pct == null, label: 'Tiến độ', height: 6 }),
              ]),
              ui.box({
                px: 8, py: 2, radius: 6, shrink: false, hover: 'surface-hover', borderWidth: 1,
                border: toneColor('bad'), fill: pal.tok.surface,
                onPress: view.Handler(() => { void cancelRun() }),
                help: 'Dừng tác vụ đang chạy',
                label: 'Dừng tác vụ đang chạy',
              }, [
                ui.text('Dừng', { size: 9.5, weight: 'semibold', color: toneColor('bad'), noWrap: true }),
              ]),
            ]),
          ])
        : null,

      // Nội dung cuộn
      ui.box({ w: 'full', grow: 1, minH: 0, scrollY: true, pad: 2 }, [
        ui.col({ w: 'full', gap: 8 }, kids(
          st.error ? ui.text(st.error, { size: 10.5, color: toneColor('bad'), wrap: true }) : null,

          // 1) Bảng tổng quan các loại dữ liệu
          summaryCard(view),

          // 3) Dự án
          ui.col({ w: 'full', gap: 0, radius: 12, gradient: pal.cardBg, angle: 180, border: pal.tok.borderSoft, borderWidth: 1, clip: 12 }, kids(
            ui.row({
              w: 'full', gap: 8, align: 'center', px: 10, py: 6, fill: pal.headBg, shrink: false,
              onPress: view.Handler(() => toggleSection('duan')),
            }, [
              ui.text('DỰ ÁN', { size: 10, weight: 'bold', color: pal.headFg, tracking: 0.8, grow: 1 }),
              muted(st.projects.length + ' dự án', { size: 9 }),
              muted(st.open.duan ? 'thu gọn' : 'mở', { size: 9 }),
            ]),
            st.open.duan
              ? ui.col({ w: 'full', gap: 6, px: 8, py: 8 }, [
                  projectsBody(view),
                  muted('Code dự án được đẩy kèm nút "Đẩy lên GitHub" (bật/tắt trong Cài đặt → ĐẨY LÊN GITHUB).', { size: 9, wrap: true }),
                ])
              : null,
          )),

          // 4) Log
          st.log
            ? ui.col({ w: 'full', gap: 0, radius: 12, gradient: pal.cardBg, angle: 180, border: pal.tok.borderSoft, borderWidth: 1, clip: 12, maxH: 160 }, [
                ui.col({ w: 'full', gap: 0, px: 8, py: 6 }, [
                  ui.text('KẾT QUẢ', { size: 10, weight: 'bold', color: pal.headFg, tracking: 0.8 }),
                ]),
                ui.box({ w: 'full', maxH: 120, scrollY: true, px: 8, py: 4 }, [
                  ui.text(st.log, { size: 9.5, mono: true, wrap: true, color: pal.tok.muted, selectable: true }),
                ]),
              ])
            : null,
        )),
      ]),
    ))
  }

  ctx.AddPanel({
    id: PANEL,
    title: 'SyncDeck',
    description: 'Đồng bộ cấu hình, bộ nhớ, lịch sử chat, dự án qua GitHub và USB',
    icon: 'panel',
    width: 400,
    fallback: true,
    mobile: { title: 'SyncDeck', order: 3, kind: 'tab', icon: 'panel' },
    render: (view: any) => view.Memo('panel', String(changed.Version()), () => build(view)),
  })

  // Trang cài đặt (Settings → Plugins → SyncDeck)
  const settingsUi = createSettingsUi(ctx)
  ctx.AddSettingsPage({
    id: 'syncdeck',
    title: 'SyncDeck',
    icon: 'panel',
    description: 'Cấu hình đồng bộ qua GitHub và USB.',
    entries: [
      { id: 'auto', title: 'Tự động', description: 'Kéo/đẩy/lặp khi mở app', keywords: 'auto pull push interval' },
      { id: 'push', title: 'Đẩy lên GitHub', description: 'Kèm code dự án / data + thư viện hay không', keywords: 'push code data thu vien github' },
      { id: 'update', title: 'Cập nhật', description: 'Tự động kiểm tra bản mới', keywords: 'update check' },
    ],
    render: (view: any) => view.Memo('settings', settingsUi.changed.Version(), () => settingsUi.render(view)),
  })

  const toggle = () => {
    let s: any = null
    try { s = Sessions.Routed() } catch { s = null }
    Layout.TogglePanel(PANEL, s ? { sessionId: s.id } : undefined)
  }

  ctx.AddCommand({
    id: 'toggle',
    title: 'Bật/tắt SyncDeck',
    description: 'Đồng bộ cấu hình, bộ nhớ, lịch sử chat, dự án',
    keywords: 'syncdeck dong bo sync opencode',
    section: 'session',
    bind: 'ctrl+shift+y',
    run: toggle,
  })

  ctx.AddTitlebarItem({
    id: 'syncdeck-toggle',
    show: () => {
      let s: any = null
      try { s = Sessions.Routed() } catch { s = null }
      const opened = s ? Layout.PanelState(PANEL, s.id) !== 'closed' : false
      return { label: 'Sync', title: 'SyncDeck (Ctrl+Shift+Y)', icon: 'panel', pressed: opened }
    },
    run: toggle,
  })

  task.spawn(async () => {
    await task.wait(0.5)
    await refresh()
    while (true) {
      // Nếu server chưa sẵn sàng (vừa khởi động lại / plugin đang nạp) thì thử lại mỗi ~2s thay vì chờ 60s
      await task.wait(st.error ? 2 : 60)
      if (!st.busy) await refresh()
    }
  })

  // Theo dõi tác vụ nền: poll progress mỗi 0,7s; xong thì hiện log + làm mới dữ liệu.
  // Đồng thời cứ ~2,1s quét lại USB để cắm vào là hiện ngay, không chờ vòng 60s.
  task.spawn(async () => {
    let ticks = 0
    while (true) {
      await task.wait(0.7)
      ticks += 1
      try {
        const pr: any = await call('progress')
        const id = Number(pr?.id ?? 0)
        const running = !!pr?.running
        const finished = !!pr?.finished
        const pct = typeof pr?.pct === 'number' ? pr.pct : null
        const text = String(pr?.text || '')
        if (running) {
          if (!st.busy || st.pct !== pct || st.phase !== text || st.jobId !== id) {
            st = { ...st, busy: true, jobId: id, pct, phase: text || st.phase || 'Đang chạy…' }
            changed.Fire()
          }
        } else if (id > 0 && finished && st.jobSeen !== id) {
          const ok = pr?.ok !== false
          const kind = String(pr?.kind || '')
          st = {
            ...st,
            busy: false,
            pct: null,
            phase: '',
            jobId: id,
            jobSeen: id,
            log: (ok ? '' : 'LỖI\n') + String(pr?.log || (ok ? 'Xong.' : 'Có lỗi.')),
          }
          changed.Fire()
          await refresh()
          // Kéo về / Nhập từ USB đã ghi DB + config: hỏi xác nhận rồi tự khởi động lại app
          if (ok && (kind === 'pull' || kind === 'usbOpen' || kind === 'cleanTrash')) {
            void askRestart(kind)
          }
        } else if (st.busy) {
          st = { ...st, busy: false, pct: null, phase: '' }
          changed.Fire()
        }
      } catch {
        /* bỏ qua lỗi tạm thời */
      }
      if (ticks % 3 === 0) {
        try {
          const u: any = await call('usbDrives')
          const drives: UsbDrive[] = Array.isArray(u?.drives) ? u.drives : []
          const sig = drives.map((d) => d.letter + ':' + (d.hasFolder ? '1' : '0')).join(',')
          const cur = st.usbDrives.map((d) => d.letter + ':' + (d.hasFolder ? '1' : '0')).join(',')
          if (sig !== cur) {
            let usbSel = st.usbSel
            if (!drives.some((d) => d.letter === usbSel)) {
              usbSel = (drives.find((d) => d.hasFolder) || drives[0])?.letter || ''
            }
            st = { ...st, usbDrives: drives, usbSel }
            changed.Fire()
          }
        } catch {
          /* bỏ qua */
        }
      }
      // Chưa kết nối GitHub xong -> kiểm tra lại mỗi ~3,5s (sau khi user đăng nhập/cài gh)
      if (!st.auth?.ready && ticks % 5 === 0) {
        try {
          const a: any = await call('authStatus')
          const prev = st.auth
          const next = parseAuth(a, prev)
          if (next && (!prev || JSON.stringify(prev) !== JSON.stringify(next))) {
            st = { ...st, auth: next }
            changed.Fire()
            if (next.ready && !prev?.ready) await refresh()
          }
        } catch {
          /* bỏ qua */
        }
      }
    }
  })
})
