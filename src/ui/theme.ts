// Appearance and colors, stored per device.
export type Appearance = 'system' | 'light' | 'dark'
export interface Scheme { color: string; ground: 'warm' | 'neutral' | 'tinted'; side?: string }
// One color stands for the side bar and for buttons and links. They are the colors of the reports.
export const SCHEMES: [string, string][] = [['Slate', '#4a5b6d'], ['Plum', '#72606c'], ['Clay', '#ad7b65'], ['Sand', '#d3c2a2'], ['Sage', '#8ea595'], ['Mist', '#9db0bf'], ['Stone', '#c9d0cf']]
// Buttons and links of the plain scheme, whose side bar takes the background
export const PLAIN = SCHEMES[0][1]
const KEY = 'budget-appearance', COLORS = 'budget-scheme', read = (k: string) => { try { return localStorage.getItem(k) } catch { return null } }, keep = (k: string, v: string) => { try { localStorage.setItem(k, v) } catch { /* The choice then lasts until the app is closed */ } }

// Text size on wide screens from -1, smaller, to 1, larger. The style sheets multiply their font sizes by the scale.
const TEXT = 'budget-text'
export const textSize = () => Math.max(-1, Math.min(1, Number(read(TEXT)) || 0))
const scaleOf = (v: number) => 1 + v * (v < 0 ? .08 : .15), showText = (v: number) => document.documentElement.style.setProperty('--text-size', String(scaleOf(v)))
export const textScale = () => (matchMedia('(min-width:1000px)').matches ? scaleOf(textSize()) : 1)
export const setTextSize = (v: number) => { keep(TEXT, String(v)); showText(v) }
showText(textSize())

export const appearance = (): Appearance => { const v = read(KEY); return v === 'light' || v === 'dark' ? v : 'system' }
export const setAppearance = (v: Appearance) => { keep(KEY, v); apply() }
// A stored side bar color counts for the whole scheme. A stored color without one keeps its plain side bar.
export const scheme = (): Scheme => { try { const v = JSON.parse(read(COLORS) ?? ''), hex = (c: unknown) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c); if (hex(v.color)) return { color: hex(v.side) ? v.side : v.color, ground: ['neutral', 'tinted'].includes(v.ground) ? v.ground : 'warm', ...(hex(v.side) ? { side: v.side } : {}) } } catch { /* Default below */ } return { color: PLAIN, ground: 'warm' } }
export const setScheme = (v: Scheme) => { keep(COLORS, JSON.stringify(v)); apply(v) }

// Hue and chroma in OKLCH. The style sheet sets the lightness, so text stays readable with every color.
export function hueOf(hex: string) {
  const [r, g, b] = linear(hex)
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  const x = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, y = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  return { hue: (Math.atan2(y, x) * 180 / Math.PI + 360) % 360, chroma: Math.hypot(x, y) }
}
const linear = (hex: string) => [1, 3, 5].map(i => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 })
const light = (hex: string) => { const [r, g, b] = linear(hex); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
// Color of the side bar with the text color that contrasts more. In the dark appearance light colors are darkened.
export function sideOf(hex: string, dark: boolean) {
  let color = hex
  while (dark && light(color) > 0.07) color = `#${[1, 3, 5].map(i => Math.floor(parseInt(color.slice(i, i + 2), 16) * 0.94).toString(16).padStart(2, '0')).join('')}`
  return { color, text: light(color) > 0.179 ? 'light' : 'dark' }
}
export function apply(v = scheme(), mode = appearance()) {
  const root = document.documentElement, { hue, chroma } = hueOf(v.color)
  if (mode === 'system') delete root.dataset.theme; else root.dataset.theme = mode
  root.style.setProperty('--hue', hue.toFixed(1)); root.style.setProperty('--chroma', Math.min(chroma, 0.17).toFixed(3))
  root.style.setProperty('--ground-hue', v.ground === 'tinted' ? hue.toFixed(1) : '70'); root.style.setProperty('--ground', v.ground === 'neutral' ? '0' : v.ground === 'tinted' ? String(Math.min(0.012, chroma)) : '0.004')
  if (v.side) { const side = sideOf(v.side, mode === 'dark' || (mode === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)); root.dataset.side = side.text; root.style.setProperty('--rail', side.color) } else { delete root.dataset.side; root.style.removeProperty('--rail') }
  // The circle behind the sign for hidden amounts has the color of the other icons. Palettes of fonts take no variables, so it is written out.
  const probe = document.body.appendChild(document.createElement('i')), pen = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d')
  probe.style.color = 'var(--crown)'; if (pen) { pen.fillStyle = getComputedStyle(probe).color; pen.fillRect(0, 0, 1, 1) }
  const [r, g, b, a] = pen?.getImageData(0, 0, 1, 1).data ?? [158, 176, 201, 173], sheet = document.getElementById('sign-color') ?? document.head.appendChild(Object.assign(document.createElement('style'), { id: 'sign-color' })); probe.remove()
  sheet.textContent = ['Concealed', 'Concealed Large'].map(f => `@font-palette-values --sign{font-family:"${f}";override-colors:0 rgba(${r},${g},${b},${(a / 255).toFixed(2)})}`).join('')
  // The bar of the browser or the installed app takes the background color
  const color = getComputedStyle(document.body).backgroundColor
  document.querySelectorAll('meta[name=theme-color]').forEach(m => { m.setAttribute('content', color); m.removeAttribute('media') })
}
