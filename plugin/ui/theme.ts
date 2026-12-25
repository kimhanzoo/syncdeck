/** Bảng màu theo theme của app (cùng cách tính như auto-router) để panel trông đồng bộ. */
import ui from '@opencode/ui'

export type Tone = 'ok' | 'warn' | 'bad' | 'muted' | 'info' | 'violet'

type RGBA = { r: number; g: number; b: number; a: number }
const T: RGBA = { r: 0, g: 0, b: 0, a: 0 }
const hex2 = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0')

function parseColor(input: any, fallback = '#9aa4b2'): RGBA {
  let s = String(input ?? '').trim()
  if (!s) s = fallback
  if (s.startsWith('#')) {
    const h = s.slice(1)
    if (h.length === 3 || h.length === 4) {
      const p = h.split('').map((c) => parseInt(c + c, 16))
      return { r: p[0], g: p[1], b: p[2], a: (p.length === 4 ? p[3] : 255) / 255 }
    }
    if (h.length === 6 || h.length === 8) {
      const n = (i: number) => parseInt(h.slice(i, i + 2), 16)
      return { r: n(0), g: n(2), b: n(4), a: (h.length === 8 ? n(6) : 255) / 255 }
    }
  }
  const m = s.match(/rgba?\(([^)]+)\)/i)
  if (m) {
    const p = m[1].split(',').map((x) => Number(x.trim()))
    return { r: p[0] || 0, g: p[1] || 0, b: p[2] || 0, a: p[3] === undefined ? 1 : p[3] }
  }
  return parseColor(fallback, '#9aa4b2')
}

function mix(a: RGBA, p: number, b: RGBA): RGBA {
  const wA = Math.max(0, Math.min(1, p))
  const wB = 1 - wA
  const aAlpha = wA * a.a + wB * b.a
  if (aAlpha <= 0.00001) return T
  const ch = (ca: number, cb: number) => (wA * a.a * ca + wB * b.a * cb) / aAlpha
  return { r: ch(a.r, b.r), g: ch(a.g, b.g), b: ch(a.b, b.b), a: aAlpha }
}

function toHex(c: RGBA): string {
  const a = Math.max(0, Math.min(255, Math.round(c.a * 255)))
  return '#' + hex2(c.r) + hex2(c.g) + hex2(c.b) + hex2(a)
}
const H = (c: RGBA) => ui.hex(toHex(c))

export interface Palette {
  tok: Record<'border' | 'borderSoft' | 'surface' | 'raised' | 'text' | 'muted' | 'track' | 'error' | 'warning' | 'success' | 'info' | 'primary' | 'accent' | 'violet' | 'headBg' | 'headFg', any>
  cardBg: [any, any]
  headBg: any
  headFg: any
  raw: { ink: RGBA; accent: RGBA; success: RGBA; warning: RGBA; error: RGBA; info: RGBA; violet: RGBA; muted: RGBA; gray: RGBA }
}

function buildPalette(inkColor: string, accentColor = '#38bdf8'): Palette {
  const ink = parseColor(inkColor)
  ink.a = 1
  const gray = parseColor('#8a8f98')
  const accent = parseColor(accentColor)
  const violet = parseColor('#a78bfa')
  const successBase = parseColor('#10b981')
  const warningBase = parseColor('#f59e0b')
  const errorBase = parseColor('#ef4444')
  const infoBase = parseColor('#0284c7')
  const success = mix(successBase, 0.8, ink)
  const warning = mix(warningBase, 0.8, ink)
  const error = mix(errorBase, 0.8, ink)
  const info = mix(infoBase, 0.88, ink)
  const muted = mix(ink, 0.74, gray)
  const border = mix(accent, 0.26, mix(ink, 0.18, T))
  const borderSoft = mix(accent, 0.14, mix(ink, 0.1, T))
  const surface = mix(accent, 0.09, mix(ink, 0.04, T))
  const raised = mix(accent, 0.16, mix(ink, 0.06, T))
  const track = mix(ink, 0.17, T)
  const card1 = mix(accent, 0.13, mix(ink, 0.05, T))
  const card2 = mix(accent, 0.05, mix(ink, 0.03, T))
  const headBg = mix(accent, 0.2, mix(ink, 0.04, T))
  const headFg = mix(parseColor('#0284c7'), 0.72, ink)
  const O = (c: RGBA) => ({ ...c, a: 1 })
  const accentOpaque = O(accent)
  return {
    tok: {
      border: H(border),
      borderSoft: H(borderSoft),
      surface: H(surface),
      raised: H(raised),
      text: H(ink),
      muted: H(O(muted)),
      track: H(track),
      error: H(O(error)),
      warning: H(O(warning)),
      success: H(O(success)),
      info: H(O(info)),
      primary: H(accentOpaque),
      accent: H(accentOpaque),
      violet: H(O(violet)),
      headBg: H(headBg),
      headFg: H(headFg),
    },
    cardBg: [H(card1), H(card2)],
    headBg: H(headBg),
    headFg: H(headFg),
    raw: { ink, accent: accentOpaque, success: O(success), warning: O(warning), error: O(error), info: O(info), violet: O(violet), muted: O(muted), gray },
  }
}

export let pal: Palette = buildPalette('#9aa4b2')

export function refreshPalette(themeService: any) {
  let ink = '#9aa4b2'
  try {
    const v = themeService?.Resolve?.('text-base')
    if (typeof v === 'string' && v.startsWith('#')) ink = v
  } catch {
    /* ignore */
  }
  pal = buildPalette(ink)
}

export function toneColor(tone: Tone | undefined): any {
  const t = pal.tok
  if (tone === 'ok') return t.success
  if (tone === 'warn') return t.warning
  if (tone === 'bad') return t.error
  if (tone === 'info') return t.info
  if (tone === 'violet') return t.violet
  if (tone === 'muted') return t.muted
  return t.text
}

export function toneVariant(tone: Tone | undefined): 'success' | 'warning' | 'danger' | 'accent' | 'neutral' {
  if (tone === 'ok') return 'success'
  if (tone === 'warn') return 'warning'
  if (tone === 'bad') return 'danger'
  if (tone === 'info') return 'accent'
  return 'neutral'
}

function toneRaw(tone: Tone | undefined): RGBA {
  const r = pal.raw
  if (tone === 'ok') return r.success
  if (tone === 'warn') return r.warning
  if (tone === 'bad') return r.error
  if (tone === 'info') return r.info
  if (tone === 'violet') return r.violet
  if (tone === 'muted') return r.muted
  return r.ink
}

export function toneAlpha(tone: Tone | undefined, pct: number): any {
  const raw = toneRaw(tone)
  return H({ ...raw, a: Math.max(0, Math.min(1, pct / 100)) })
}
