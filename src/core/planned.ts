// Planned payments as part of the monthly budget.
import { Budget, EMPTY, convert, monthResult } from './budget'
import { addMonths, daysInMonth, monthOf } from './dates'
import { Rates } from './fx'
import { upcoming } from './schedule'
import { Data, INCOME, Schedule } from './types'

export interface Payment { s: Schedule; date: string; amount: number }
// amount: still to be paid in the month, held: money carried over that earlier planned payments use up
export interface Planned { amount: number; held: number; list: Payment[] }
export const NONE: Planned = { amount: 0, held: 0, list: [] }

const known = new WeakMap<Budget, Map<string, Map<string, Planned>>>()
// Planned payments per category that are not booked yet, from the present month up to the given one
export function plannedFor(data: Data, b: Budget, month: string, rates: Rates): Map<string, Planned> {
  const now = monthOf(b.today), saved = known.get(b) ?? new Map<string, Map<string, Planned>>()
  known.set(b, saved)
  if (saved.has(month)) return saved.get(month)!
  const out = new Map<string, Planned>(), byMonth = new Map<string, Map<string, Payment[]>>()
  saved.set(month, out)
  if (month < now) return out
  for (const { s, date } of upcoming(data, '0000', `${month}-${daysInMonth(month)}`)) {
    const a = data.account.get(s.accountId)!, to = s.toAccountId ? data.account.get(s.toAccountId) : undefined
    // Only payments that leave the budget count. Transfers between budget accounts do not change a category.
    if (a.kind === 'tracking' || (to && to.kind !== 'tracking')) continue
    const value = convert(s.amount, s.currency ?? a.currency, b.currency, date, rates), sum = s.splits?.reduce((n, p) => n + p.amount, 0), parts = s.splits?.length && sum ? s.splits.map(p => ({ id: p.categoryId, amount: Math.round(value * p.amount / sum) })) : [{ id: s.categoryId, amount: value }]
    // An overdue entry that waits for its exchange rate belongs to the present month
    const m = monthOf(date) < now ? now : monthOf(date), cats = byMonth.get(m) ?? new Map<string, Payment[]>()
    byMonth.set(m, cats)
    for (const p of parts) if (p.id && p.id !== INCOME) cats.set(p.id, [...(cats.get(p.id) ?? []), { s, date, amount: -p.amount }])
  }
  const held = new Map<string, number>(), total = (l: Payment[] = []) => Math.max(0, l.reduce((n, p) => n + p.amount, 0))
  for (let m = now; m < month; m = addMonths(m, 1)) {
    const r = monthResult(b, m)
    for (const id of new Set([...held.keys(), ...(byMonth.get(m)?.keys() ?? [])])) held.set(id, Math.min(Math.max(0, (r.cats.get(id) ?? EMPTY).available), (held.get(id) ?? 0) + total(byMonth.get(m)?.get(id))))
  }
  const last = byMonth.get(month)
  for (const id of new Set([...held.keys(), ...(last?.keys() ?? [])])) out.set(id, { amount: total(last?.get(id)), held: held.get(id) ?? 0, list: last?.get(id) ?? [] })
  return out
}
// Money of a category that no planned payment of the month needs
export const spare = (available: number, p: Planned) => Math.max(0, available - p.amount - p.held)
