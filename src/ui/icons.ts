// App icons. Each one has its own start page, because an iPhone reads the icon when the page is added to the Home Screen.
import list from '../icons.json'

export const ICONS: { id: string; name: string }[] = list
export const DEFAULT_ICON = 'evo-arch-round-autumn'
// The id of an icon ends with its season
export const SEASONS = ['spring', 'summer', 'autumn', 'winter'] as const
export type Season = typeof SEASONS[number]
export const seasonOf = (id: string) => SEASONS.find(s => id.endsWith(`-${s}`)) ?? 'autumn'
const KEY = 'budget-icon', known = (id?: string | null) => !!id && ICONS.some(i => i.id === id)
export const iconUrl = (id: string) => `./icons/${id}-180.png`
export const iconPage = (id: string) => new URL(`app-${id}.html`, new URL('./', location.href)).href
export const icon = () => { try { const v = localStorage.getItem(KEY); return known(v) ? v! : DEFAULT_ICON } catch { return DEFAULT_ICON } }
export function setIcon(id: string) {
  try { localStorage.setItem(KEY, id) } catch { /* The choice then lasts until the app is closed */ }
  for (const [rel, href] of [['icon', iconUrl(id)], ['apple-touch-icon', iconUrl(id)], ['manifest', id === DEFAULT_ICON ? './manifest.webmanifest' : `./${id}.webmanifest`]]) {
    let l = document.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`)
    if (!l) { l = document.createElement('link'); l.rel = rel; document.head.append(l) }
    l.setAttribute('href', href)
  }
}
// A start page names its icon, other pages use the stored choice
export const startIcon = () => { const own = document.querySelector('meta[name="budget-icon"]')?.getAttribute('content'); setIcon(known(own) ? own! : icon()) }
