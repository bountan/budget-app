// Spending divided into fixed costs, subscriptions and variable spending by the type of each category.
import { Budget } from './budget'
import { addMonths, monthOf } from './dates'
import { Rates } from './fx'
import { Recurring, recurring } from './recurring'
import { categoryNames, runway } from './reports'
import { Cost, Data, INCOME } from './types'

const results = new WeakMap<Budget, Map<string, Cost>>()
// Type of every category with spending. Without a selection it follows from the payments of the last twelve full months:
// regular payments that make up most of the spending, or few payments with nearly the same total every month, are fixed.
export function costTypes(data: Data, b: Budget, rates: Rates): Map<string, Cost> {
  const known = results.get(b)
  if (known) return known
  const now = monthOf(b.today), year = Array.from({ length: 12 }, (_, i) => addMonths(now, i - 12)), kind = new Map<string, Cost>(), types = new Map<string, Cost>()
  for (const r of recurring(data, b, rates)) { const t = r.choice ?? (r.planned || (r.every !== 'week' && r.every !== '2weeks') ? 'fixed' : 'variable'); if (t === 'fixed' || t === 'subscription') for (const p of r.payments) kind.set(p.tx.id, t) }
  const stats = new Map<string, { sum: number; fixed: number; subscription: number; count: number; months: Map<string, number> }>()
  for (const f of b.flows) {
    if (!f.categoryId || f.categoryId === INCOME) continue
    const e = stats.get(f.categoryId) ?? { sum: 0, fixed: 0, subscription: 0, count: 0, months: new Map<string, number>() }, t = kind.get(f.tx.id); stats.set(f.categoryId, e)
    if (!year.includes(f.month)) continue
    e.sum -= f.amount; e.count++; e.months.set(f.month, (e.months.get(f.month) ?? 0) - f.amount); if (t === 'fixed' || t === 'subscription') e[t] -= f.amount
  }
  for (const [id, e] of stats) {
    const chosen = data.category.get(id)?.cost
    if (chosen) { types.set(id, chosen); continue }
    const from = year.findIndex(m => e.months.has(m)), v = from < 0 ? [] : year.slice(from).map(m => e.months.get(m) ?? 0), middle = [...v].sort((x, y) => x - y)[Math.floor(v.length / 2)] ?? 0
    const even = v.length >= 4 && middle > 0 && e.count <= v.length * 2 && v.filter(x => Math.abs(x / middle - 1) <= 0.15).length >= v.length * 0.75
    types.set(id, e.sum > 0 && e.fixed + e.subscription >= e.sum * 0.6 ? (e.subscription > e.fixed ? 'subscription' : 'fixed') : even ? 'fixed' : 'variable')
  }
  results.set(b, types)
  return types
}

// Recurring payments count as such only in categories with fixed costs or subscriptions
export const bills = (data: Data, b: Budget, rates: Rates): Recurring[] => { const types = costTypes(data, b, rates); return recurring(data, b, rates).map(r => { const t = types.get(r.payments.at(-1)?.tx.categoryId ?? ''); return { ...r, type: t === 'fixed' || t === 'subscription' ? t : null } }) }

export interface CostRow { id: string; name: string; type: Cost; monthly: number }
// Spending of every month by type, and averages over as many full months as the period has.
// A period that ends with the current month therefore starts one month earlier for the averages, so that a yearly payment counts once in twelve months.
export function costs(data: Data, b: Budget, rates: Rates, months: string[]) {
  const types = costTypes(data, b, rates), now = monthOf(b.today), run = runway(data, b, rates, [now])[0], whole = (months.at(-1) === now ? months.map(m => addMonths(m, -1)) : months).filter(m => m < now && m >= b.first), full = new Set(whole.length ? whole : [now]), lasting = new Set(run.months)
  const parts = new Map(months.map(m => [m, { fixed: 0, subscription: 0, variable: 0 }])), sums = new Map<string, number>(), size = full.size
  let fixedYear = 0
  for (const f of b.flows) {
    if (f.categoryId === INCOME) continue
    const id = f.categoryId ?? '', t = types.get(id) ?? 'variable', p = parts.get(f.month)
    if (p) p[t] -= f.amount
    if (full.has(f.month)) sums.set(id, (sums.get(id) ?? 0) - f.amount)
    if (t === 'fixed' && lasting.has(f.month)) fixedYear -= f.amount
  }
  const name = categoryNames(data, [...sums.keys()]), rows: CostRow[] = [...sums].filter(x => x[1]).map(([id, v]) => ({ id, name: name(id), type: types.get(id) ?? 'variable', monthly: Math.round(v / size) })).sort((x, y) => y.monthly - x.monthly || x.name.localeCompare(y.name))
  const sum = (t: Cost) => rows.filter(r => r.type === t).reduce((n, r) => n + r.monthly, 0), fixed = sum('fixed'), subscription = sum('subscription'), variable = sum('variable'), all = fixed + subscription + variable, each = run.months.length ? fixedYear / run.months.length : 0
  return { rows, months: months.map(m => parts.get(m)!), fixed, subscription, variable, share: all > 0 ? (fixed + subscription) / all : null, length: run.length, fixedLength: each > 0 ? Math.max(0, run.cash / each) : null }
}
