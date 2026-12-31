// Light or dark appearance, stored per device.
export type Appearance = 'system' | 'light' | 'dark'
const KEY = 'budget-appearance'
export const appearance = (): Appearance => { try { const v = localStorage.getItem(KEY); return v === 'light' || v === 'dark' ? v : 'system' } catch { return 'system' } }
export const setAppearance = (v: Appearance) => {
  try { localStorage.setItem(KEY, v) } catch { /* The choice then lasts until the app is closed */ }
  if (v === 'system') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = v
}
