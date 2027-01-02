// Amounts as text for all pages. They can be hidden on this device, then a sign stands in their place. It is a character of an own font (tools/conceal-font.py), so it works in texts, fields and charts. Exports and backups always hold the amounts.
import { useSyncExternalStore } from 'react'
import { money as full, plain as digits } from '../core/money'

const KEY = 'budget-concealed', SIGN = '\ue000', watchers = new Set<() => void>()
let on = false
try { on = localStorage.getItem(KEY) === '1' } catch { /* Amounts are shown without storage */ }
// Fields are covered by the style sheet until they are selected
const mark = () => { if (typeof document !== 'undefined') document.documentElement.toggleAttribute('data-concealed', on) }
mark()

export const concealed = () => on
export const conceal = (v: boolean) => { on = v; mark(); try { localStorage.setItem(KEY, v ? '1' : '0') } catch { /* The choice then lasts until the app is closed */ } watchers.forEach(f => f()) }
export const useConcealed = () => useSyncExternalStore(f => { watchers.add(f); return () => { watchers.delete(f) } }, concealed)

export const money = (minor: number, currency: string) => (on ? SIGN : full(minor, currency))
export const plain = (minor: number, currency: string) => (on ? SIGN : digits(minor, currency))
// Lists and labels drawn by the system do not know the sign and get dots
export const spoken = (minor: number, currency: string) => (on ? '\u2022\u2022\u2022' : full(minor, currency))
// Gains carry a plus sign, hidden amounts no sign at all
export const gain = (v: number, text: string) => (v > 0 && text !== SIGN ? `+${text}` : text)
