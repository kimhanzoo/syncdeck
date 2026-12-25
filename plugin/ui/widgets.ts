/** Thành phần giao diện dùng chung cho panel SyncDeck (cùng kiểu auto-router). */
import ui from '@opencode/ui'
import { pal, toneAlpha, toneColor, type Tone } from './theme.ts'

export function kids(...nodes: any[]): any[] {
  return nodes
    .flat(6)
    .filter((n: any) => n !== null && n !== undefined && n !== false)
}

/** Pill nhỏ: nền tone 14%, viền tone 30%, chữ tone. */
export function badge(text: any, tone: Tone | string = 'muted', small = false) {
  const t = (tone as Tone) || 'muted'
  return ui.box(
    {
      px: small ? 5 : 7,
      py: 1,
      radius: 999,
      fill: toneAlpha(t, 14),
      border: toneAlpha(t, 30),
      borderWidth: 1,
      shrink: false,
    },
    [ui.text(String(text ?? ''), { size: small ? 9 : 10, weight: 'semibold', color: toneColor(t), noWrap: true })],
  )
}

/** Nút nhỏ. opts: active, primary, px, py, size, help, disabled? */
export function btn(text: any, onPress: any, view: any, opts: any = {}) {
  const primary = !!opts.primary && !opts.active
  return ui.box(
    {
      px: opts.px ?? 8,
      py: opts.py ?? 3,
      radius: 7,
      fill: primary ? toneAlpha('info', 20) : opts.active ? pal.tok.raised : pal.tok.surface,
      border: primary ? toneAlpha('info', 45) : opts.active ? pal.tok.border : pal.tok.borderSoft,
      borderWidth: 1,
      hover: 'surface-hover',
      onPress: opts.disabled ? undefined : view.Handler(onPress),
      grow: opts.grow,
      shrink: false,
      opacity: opts.disabled ? 0.45 : undefined,
      help: opts.help,
    },
    [
      ui.text(String(text ?? ''), {
        size: opts.size ?? 10,
        weight: primary || opts.active ? 'semibold' : opts.weight ?? 'medium',
        color: primary ? toneColor('info') : opts.active ? pal.tok.text : opts.color ?? pal.tok.text,
        noWrap: true,
      }),
    ],
  )
}

export function sectionLabel(text: string, color?: any, size = 10) {
  return ui.text(String(text).toUpperCase(), {
    size,
    weight: 'bold',
    color: color ?? pal.headFg,
    tracking: 0.8,
    noWrap: true,
  })
}

/** Card nền gradient nhẹ như auto-router. */
export function card(children: any[], props: any = {}) {
  return ui.col(
    {
      w: 'full',
      gap: 6,
      px: 10,
      py: 8,
      radius: 12,
      gradient: pal.cardBg,
      angle: 180,
      border: pal.tok.borderSoft,
      borderWidth: 1,
      ...props,
    },
    kids(children),
  )
}

/** Card có dải tiêu đề. */
export function headCard(title: any, right: any, body: any[], props: any = {}) {
  return ui.col(
    {
      w: 'full',
      gap: 0,
      radius: 12,
      gradient: pal.cardBg,
      angle: 180,
      border: pal.tok.borderSoft,
      borderWidth: 1,
      clip: 12,
      ...props,
    },
    kids(
      ui.row(
        {
          w: 'full',
          align: 'center',
          justify: 'between',
          gap: 8,
          px: 10,
          py: 6,
          fill: pal.headBg,
          border: pal.tok.borderSoft,
          borderWidth: 0,
          shrink: false,
        },
        kids(
          ui.text(String(title ?? '').toUpperCase(), { size: 10, weight: 'bold', color: pal.headFg, tracking: 0.8, grow: 1, noWrap: true }),
          right !== null && right !== undefined && right !== '' ? right : null,
        ),
      ),
      ui.col({ w: 'full', gap: props.bodyGap ?? 6, px: 10, py: 8 }, kids(body)),
    ),
  )
}

export function muted(text: any, props: any = {}) {
  return ui.text(String(text ?? ''), { size: 10, color: pal.tok.muted, ...props })
}
