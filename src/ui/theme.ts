// Appearance and colors, stored per device.
export type Appearance = 'system' | 'light' | 'dark'
export interface Scheme { color: string; ground: 'warm' | 'neutral' | 'tinted' }
export const SCHEMES: [string, string][] = [['Teal', '#007069'], ['Green', '#2f7431'], ['Blue', '#1c62b9'], ['Indigo', '#5453b8'], ['Violet', '#7f45a8'], ['Rose', '#a83360'], ['Orange', '#a04a14'], ['Graphite', '#565b60']]
const KEY = 'budget-appearance', COLORS = 'budget-scheme', read = (k: string) => { try { return localStorage.getItem(k) } catch { return null } }, keep = (k: string, v: string) => { try { localStorage.setItem(k, v) } catch { /* The choice then lasts until the app is closed */ } }

export const appearance = (): Appearance => { const v = read(KEY); return v === 'light' || v === 'dark' ? v : 'system' }
export const setAppearance = (v: Appearance) => { keep(KEY, v); apply() }
export const scheme = (): Scheme => { try { const v = JSON.parse(read(COLORS) ?? ''); if (/^#[0-9a-f]{6}$/i.test(v.color)) return { color: v.color, ground: ['neutral', 'tinted'].includes(v.ground) ? v.ground : 'warm' } } catch { /* Default below */ } return { color: SCHEMES[0][1], ground: 'warm' } }
export const setScheme = (v: Scheme) => { keep(COLORS, JSON.stringify(v)); apply(v) }

// Hue and chroma in OKLCH. The style sheet sets the lightness, so text stays readable with every color.
export function hueOf(hex: string) {
  const [r, g, b] = [1, 3, 5].map(i => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 })
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  const x = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, y = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  return { hue: (Math.atan2(y, x) * 180 / Math.PI + 360) % 360, chroma: Math.hypot(x, y) }
}
export function apply(v = scheme(), mode = appearance()) {
  const root = document.documentElement, { hue, chroma } = hueOf(v.color)
  if (mode === 'system') delete root.dataset.theme; else root.dataset.theme = mode
  root.style.setProperty('--hue', hue.toFixed(1)); root.style.setProperty('--chroma', Math.min(chroma, 0.17).toFixed(3))
  root.style.setProperty('--ground-hue', v.ground === 'tinted' ? hue.toFixed(1) : '70'); root.style.setProperty('--ground', v.ground === 'neutral' ? '0' : v.ground === 'tinted' ? String(Math.min(0.012, chroma)) : '0.004')
  // The bar of the browser or the installed app takes the background color
  const color = getComputedStyle(document.body).backgroundColor
  document.querySelectorAll('meta[name=theme-color]').forEach(m => { m.setAttribute('content', color); m.removeAttribute('media') })
}
