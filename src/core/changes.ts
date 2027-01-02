// Spending of one month compared with earlier months, and the reasons for the difference.
import { Budget } from './budget'
import { addMonths, daysInMonth, monthOf } from './dates'
import { Recurring } from './recurring'
import { categoryNames } from './reports'
import { Data, INCOME } from './types'

export type Against = 'average' | 'year'
// Counts and sums of the month and of the comparison. bills are recurring payments, refunds are positive.
interface Side { count: number; sum: number; bills: number; refunds: number }
export interface Reason { kind: 'count' | 'size' | 'bills' | 'refunds'; change: number; now: number; before: number }
export interface Change { id: string; name: string; now: number; before: number; change: number; reasons: Reason[]; payees: { name: string; change: number }[] }

// Differences below least, in the budget currency, and categories without any payment in the month are left out of the list. The sums contain them.
export function changes(data: Data, b: Budget, all: Recurring[], month: string, against: Against, least = 1) {
  const running = month === monthOf(b.today), base = (against === 'year' ? [addMonths(month, -12)] : Array.from({ length: 6 }, (_, i) => addMonths(month, i - 6))).filter(m => m >= b.first), day = running && Number(b.today.slice(8)) < daysInMonth(month) ? b.today.slice(8) : '31', size = base.length
  const rows = new Map<string, { now: Side; before: Side; payees: Map<string, number> }>(), side = (): Side => ({ count: 0, sum: 0, bills: 0, refunds: 0 })
  const row = (id: string) => { let r = rows.get(id); if (!r) rows.set(id, r = { now: side(), before: side(), payees: new Map() }); return r }
  // Expected share of a recurring payment: its average in the comparison months, otherwise the payment before
  const bills = new Map<string, number>(), ended = new Set<string>()
  for (const r of all) if (r.type === 'fixed' || r.type === 'subscription') {
    const inside = r.payments.filter(p => base.includes(p.month)), mean = inside.reduce((n, p) => n + p.amount, 0) / Math.max(1, inside.length)
    for (const p of r.payments) bills.set(p.tx.id, p.month === month ? (inside.length ? mean : r.payments.filter(q => q.month < month).at(-1)?.amount ?? 0) / p.amount : 0)
    // Payments that have stopped count with their earlier amount, so the saving is visible
    if (!r.active && !r.payments.some(p => p.month >= month) && (against === 'year' || ['week', '2weeks', 'month'].includes(r.every))) for (const p of inside) ended.add(p.tx.id)
  }
  const counted = new Set<string>()
  for (const f of b.flows) {
    const own = f.month === month
    if (f.categoryId === INCOME || (!own && !base.includes(f.month)) || f.date.slice(8) > day) continue
    const bill = bills.get(f.tx.id), v = -f.amount, part = own ? 1 : 1 / size
    if (!own && bill !== undefined && !ended.has(f.tx.id)) continue
    const r = row(f.categoryId ?? ''), s = own ? r.now : r.before, name = f.tx.payee.trim() || 'Without payee', move = (n: number) => r.payees.set(name, (r.payees.get(name) ?? 0) + n)
    if (bill !== undefined) { s.bills += v * part; if (own) { r.before.bills += v * bill; move(v * (1 - bill)) } else move(-v * part); continue }
    move(own ? v : -v * part)
    if (v < 0) { s.refunds -= v * part; continue }
    s.sum += v * part
    // Parts of one entry in the same category are one purchase
    const k = `${f.tx.id}|${f.categoryId}`; if (!counted.has(k)) { counted.add(k); s.count += part }
  }
  const name = categoryNames(data, [...rows.keys()]), total = (s: Side) => s.sum + s.bills - s.refunds
  const list = [...rows].map(([id, { now, before, payees }]): Change & { paid: boolean } => {
    const each = before.count ? before.sum / before.count : 0, more = now.count && before.count ? (now.count - before.count) * each : now.sum - before.sum
    const reasons: Reason[] = [{ kind: 'count', change: more, now: now.count, before: before.count }, { kind: 'size', change: now.sum - before.sum - more, now: now.count ? now.sum / now.count : 0, before: each }, { kind: 'bills', change: now.bills - before.bills, now: now.bills, before: before.bills }, { kind: 'refunds', change: before.refunds - now.refunds, now: now.refunds, before: before.refunds }]
    // The number of purchases explains nothing when the month has none
    return { id, name: name(id), paid: !!(now.count || now.bills || now.refunds), now: Math.round(total(now)), before: Math.round(total(before)), change: Math.round(total(now)) - Math.round(total(before)), reasons: reasons.map(r => ({ ...r, change: Math.round(r.change), ...(r.kind === 'count' ? {} : { now: Math.round(r.now), before: Math.round(r.before) }) })).filter(r => Math.abs(r.change) >= least && (r.kind !== 'count' || now.count)), payees: [...payees].map(([name, v]) => ({ name, change: Math.round(v) })).filter(p => Math.abs(p.change) >= least).sort((x, y) => Math.abs(y.change) - Math.abs(x.change)).slice(0, 5) }
  })
  const now = list.reduce((n, r) => n + r.now, 0), before = list.reduce((n, r) => n + r.before, 0)
  return { base, running, now, before, rows: list.filter(r => r.paid && Math.abs(r.change) >= least).sort((x, y) => Math.abs(y.change) - Math.abs(x.change)) }
}
