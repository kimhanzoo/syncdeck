/**
 * Trang Cài đặt SyncDeck (Settings → Plugins → SyncDeck).
 * Pattern giống auto-router: ctx.AddSettingsPage + render các mục cài đặt.
 * Lưu vào settings.json dùng chung với backend.
 */
import ui from '@opencode/ui'

const RPC = 'syncdeck'

type Settings = {
  autoPull: boolean
  autoPush: boolean
  intervalMin: number
  autoCheckUpdate: boolean
  groupBy: 'kind' | 'directory' | 'month' | 'none'
  repoUrl: string
  pushCode: boolean
  pushData: boolean
  autoPushUsb: boolean
  autoPushMode: 'instant' | 'interval'
}

const DEFAULT_SETTINGS: Settings = {
  autoPull: true,
  autoPush: false,
  intervalMin: 15,
  autoCheckUpdate: true,
  groupBy: 'kind',
  repoUrl: '',
  pushCode: true,
  pushData: false,
  autoPushUsb: false,
  autoPushMode: 'interval',
}

export function createSettingsUi(ctx: any) {
  const Server = ctx.GetService('Server')
  const Dialog = ctx.GetService('Dialog')
  const changed = ctx.CreateSignal()

  let settings: Settings = { ...DEFAULT_SETTINGS }

  // Ô nhập địa chỉ repo GitHub của người dùng (để trống = tự theo `gh` đang đăng nhập)
  const repoEditor = ctx.CreateEditor('')
  repoEditor.Submitted.Connect((text: string) => {
    void saveSettings({ repoUrl: String(text ?? '').trim() })
  })

  const opts = () => ({ server: 'local' })

  async function call(method: string, data: any = {}) {
    const res = await Server.RpcAsync(RPC, method, data, opts())
    if (!res || !res.ok) throw new Error(String(res?.error || res?.text || 'HTTP ' + String(res?.status ?? 0)))
    const j = res.json
    if (j && typeof j === 'object' && Object.prototype.hasOwnProperty.call(j, 'output')) return j.output
    return j
  }

  async function loadSettings() {
    try {
      const res: any = await call('getSettings')
      settings = { ...DEFAULT_SETTINGS, ...res?.data }
    } catch {
      settings = { ...DEFAULT_SETTINGS }
    }
    try {
      const want = String(settings.repoUrl || '')
      if (repoEditor.Text() !== want) repoEditor.SetText(want)
    } catch {
      /* ignore */
    }
    changed.Fire()
  }

  async function saveSettings(patch: Partial<Settings>) {
    settings = { ...settings, ...patch }
    changed.Fire()
    try {
      await call('saveSettings', settings)
    } catch (e: any) {
      console.error('Lỗi lưu cài đặt:', e)
    }
  }

  async function cleanTrash() {
    if (!Dialog?.ConfirmAsync) return
    let yes = false
    try {
      yes = await Dialog.ConfirmAsync({
        title: 'Dọn phiên rác?',
        body:
          'Xoá các phiên rác khỏi opencode.db: phiên tự động (Ôn bài & tự rút bài học (memory), auto-router test) ' +
          'và phiên thử nghiệm (route-test/OK request/smoke, thư mục Temp). Có backup opencode.db.ban-cu trước; ' +
          'không đụng phiên làm việc thật. Xong cần khởi động lại và Đẩy lên GitHub để repo cũng sạch.',
        confirmLabel: 'Dọn phiên rác',
        cancelLabel: 'Huỷ',
      })
    } catch {
      yes = false
    }
    if (!yes) return
    try {
      const res: any = await call('start', { method: 'cleanTrash', data: {} })
      if (res?.ok === false) {
        try {
          await Dialog.AlertAsync({ title: 'Không dọn được', body: String(res?.log || 'Lỗi.') })
        } catch {
          /* ignore */
        }
        return
      }
      try {
        await Dialog.AlertAsync({
          title: 'Đang dọn phiên rác',
          body: 'Tiến độ + kết quả hiện ở panel (Ctrl+Shift+Y). Xong plugin sẽ hỏi khởi động lại OpenCode.',
        })
      } catch {
        /* ignore */
      }
    } catch (e: any) {
      try {
        await Dialog.AlertAsync({ title: 'Lỗi', body: String(e?.message ?? e) })
      } catch {
        /* ignore */
      }
    }
  }

  function render(view: any) {
    return ui.col({ w: 'full', gap: 12, pad: 12 }, [
      // Tu dong day khi co thay doi
      ui.box(
        { w: 'full', px: 10, py: 8, radius: 10, border: 'border-weak', borderWidth: 1, fill: 'surface-1' },
        [
          ui.col({ gap: 8 }, [
            ui.text('TỰ ĐỘNG KHI CÓ THAY ĐỔI', { size: 10, weight: 'semibold', color: 'text-weak', tracking: 0.5 }),
            ui.checkbox({
              text: 'Tự đẩy lên GitHub khi có thay đổi (cấu hình, bộ nhớ, chat, code dự án…)',
              checked: settings.autoPush,
              onChange: view.Handler((ev: any) => saveSettings({ autoPush: !!ev?.checked })),
            }),
            ui.checkbox({
              text: 'Tự xuất ra USB khi có thay đổi (nếu USB đang cắm)',
              checked: settings.autoPushUsb,
              onChange: view.Handler((ev: any) => saveSettings({ autoPushUsb: !!ev?.checked })),
            }),
            ui.row({ gap: 8, align: 'center', wrap: true }, [
              ui.text('Khi phát hiện thay đổi:', { size: 11, color: 'text-weak' }),
              ui.button({
                text: 'Ngay lập tức',
                size: 'small',
                variant: settings.autoPushMode === 'instant' ? 'primary' : undefined,
                onPress: view.Handler(() => saveSettings({ autoPushMode: 'instant' })),
              }),
              ui.button({
                text: 'Định kỳ',
                size: 'small',
                variant: settings.autoPushMode === 'interval' ? 'primary' : undefined,
                onPress: view.Handler(() => saveSettings({ autoPushMode: 'interval', intervalMin: settings.intervalMin > 0 ? settings.intervalMin : 15 })),
              }),
            ]),
            settings.autoPushMode === 'interval'
              ? ui.row({ gap: 6, align: 'center', wrap: true }, [
                  ui.text('Định kỳ mỗi:', { size: 10, color: 'text-weak' }),
                  ...([5, 15, 30, 60] as const).map((m) =>
                    ui.button({
                      text: m + ' phút',
                      size: 'small',
                      variant: (settings.intervalMin || 15) === m ? 'primary' : undefined,
                      onPress: view.Handler(() => saveSettings({ intervalMin: m })),
                    }),
                  ),
                ])
              : ui.text('Kiểm tra mỗi ~12 giây; thấy thay đổi là đẩy ngay (chỉ 1 tác vụ chạy một lúc).', { size: 10, color: 'text-weak', wrap: true }),
            ui.text(
              'Thay đổi được tính: file cấu hình/memory/skill, opencode.db, repo config, hoặc dự án có file/commit chưa đẩy. Đẩy GitHub kèm code dự án nếu “Kèm code dự án” đang bật.',
              { size: 9.5, color: 'text-weak', wrap: true },
            ),
            ui.checkbox({
              text: 'Kéo về khi mở GUI Windows (Tkinter)',
              checked: settings.autoPull,
              onChange: view.Handler((ev: any) => saveSettings({ autoPull: !!ev?.checked })),
            }),
          ]),
        ],
      ),

      // Kho GitHub cua nguoi dung
      ui.box(
        { w: 'full', px: 10, py: 8, radius: 10, border: 'border-weak', borderWidth: 1, fill: 'surface-1' },
        [
          ui.col({ gap: 8 }, [
            ui.text('KHO GITHUB', { size: 10, weight: 'semibold', color: 'text-weak', tracking: 0.5 }),
            ui.row({ w: 'full', gap: 6, align: 'center', shrink: false }, [
              ui.field({
                editor: repoEditor,
                placeholder: 'Để trống = tự theo tài khoản gh đăng nhập',
                clearable: true,
                grow: 1,
                shrink: true,
              }),
              ui.button({
                text: 'Lưu',
                size: 'small',
                onPress: view.Handler(() => {
                  void saveSettings({ repoUrl: String(repoEditor.Text() ?? '').trim() })
                }),
              }),
            ]),
            ui.text(
              'Đang dùng: ' + (settings.repoUrl ? settings.repoUrl : '(tự động theo tài khoản gh đang đăng nhập: https://github.com/<login>/my-opencode-config.git)'),
              { size: 10, color: 'text-weak', wrap: true },
            ),
            ui.text(
              'Là repo GitHub để đồng bộ cấu hình + bộ nhớ + lịch sử chat (+ code dự án nếu bật). Mỗi người dùng repo của họ — để trống thì tự theo tài khoản gh đang đăng nhập; gõ URL khác rồi bấm Lưu hoặc Enter.',
              { size: 10, color: 'text-weak', wrap: true },
            ),
          ]),
        ],
      ),

      // Lich su chat: don phien rac
      ui.box(
        { w: 'full', px: 10, py: 8, radius: 10, border: 'border-weak', borderWidth: 1, fill: 'surface-1' },
        [
          ui.col({ gap: 8 }, [
            ui.text('LỊCH SỬ CHAT', { size: 10, weight: 'semibold', color: 'text-weak', tracking: 0.5 }),
            ui.text(
              'Rác = phiên tự động (Ôn bài & tự rút bài học (memory), auto-router test) + phiên test/Temp. Đồng bộ hiện chép cả rác vì backup nguyên opencode.db — dọn để nhẹ máy + repo. Có backup opencode.db.ban-cu, không đụng phiên làm việc thật.',
              { size: 10, color: 'text-weak', wrap: true },
            ),
            ui.row({ w: 'full', gap: 6, align: 'center', shrink: false }, [
              ui.button({
                text: 'Dọn phiên rác',
                size: 'small',
                onPress: view.Handler(() => {
                  void cleanTrash()
                }),
              }),
              ui.text('backup trước khi xoá', { size: 9.5, color: 'text-weak' }),
            ]),
          ]),
        ],
      ),

      // Nội dung khi bấm Đẩy lên GitHub
      ui.box(
        { w: 'full', px: 10, py: 8, radius: 10, border: 'border-weak', borderWidth: 1, fill: 'surface-1' },
        [
          ui.col({ gap: 8 }, [
            ui.text('ĐẨY LÊN GITHUB (nút Đẩy lên)', { size: 10, weight: 'semibold', color: 'text-weak', tracking: 0.5 }),
            ui.checkbox({
              text: 'Kèm code dự án (commit WIP + push từng repo)',
              checked: settings.pushCode,
              onChange: view.Handler((ev: any) => saveSettings({ pushCode: !!ev?.checked })),
            }),
            ui.checkbox({
              text: 'Kèm toàn bộ data + thư viện (node_modules, .venv, dataset, dist, build…)',
              checked: settings.pushData,
              onChange: view.Handler((ev: any) => saveSettings({ pushData: !!ev?.checked })),
            }),
            ui.text(
              'Luôn có: cấu hình + kỹ năng + bộ nhớ + lịch sử chat. Code dự án mặc định bật; data/thư viện rất nặng — GitHub giới hạn ~100 MB/file nên chỉ bật khi cần.',
              { size: 10, color: 'text-weak', wrap: true },
            ),
          ]),
        ],
      ),

      // Cập nhật
      ui.box(
        { w: 'full', px: 10, py: 8, radius: 10, border: 'border-weak', borderWidth: 1, fill: 'surface-1' },
        [
          ui.col({ gap: 8 }, [
            ui.text('CẬP NHẬT', { size: 10, weight: 'semibold', color: 'text-weak', tracking: 0.5 }),
            ui.checkbox({
              text: 'Tự động kiểm tra bản mới SyncDeck',
              checked: settings.autoCheckUpdate,
              onChange: view.Handler((ev: any) => saveSettings({ autoCheckUpdate: !!ev?.checked })),
            }),
          ]),
        ],
      ),
    ])
  }

  // Load settings khi khởi tạo
  task.spawn(async () => {
    await task.wait(0.3)
    await loadSettings()
  })

  return { render, changed }
}
