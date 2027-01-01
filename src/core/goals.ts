// Goals with an amount to reach: wanted and expected month at the present pace.
import { Budget, EMPTY, convert, monthResult } from './budget'
import { addMonths, monthDiff, monthOf } from './dates'
import { Rates } from './fx'
import { dueMonth, orderedCategories } from './targets'
import { Data } from './types'

export type GoalState = 'late' | 'ontime' | 'open' | 'paused' | 'reached'
export interface Goal {
  id: string; name: string; amount: number; saved: number; state: GoalState
  // Average amount set aside per month, and the amount with which a late goal is complete in the wanted month
  pace: number; needed: number | null
  due: string | null; expected: string | null; late: number
}
const ORDER: GoalState[] = ['late', 'ontime', 'open', 'paused', 'reached']

export function goals(data: Data, b: Budget, rates: Rates): Goal[] {
  const now = monthOf(b.today), full = [-3, -2, -1].map(n => addMonths(now, n)).filter(m => m >= b.first), first = [...b.months.keys()].sort()
  const at = (month: string, id: string) => monthResult(b, month).cats.get(id) ?? EMPTY
  return orderedCategories(data).flatMap(g => g.cats).filter(c => c.target?.type === 'bydate').map((c): Goal => {
    const t = c.target!, amount = convert(t.amount, t.currency, b.currency, b.today, rates), m = at(now, c.id), saved = Math.max(0, Math.min(amount, m.available)), missing = Math.max(0, amount - m.available)
    // A goal that began within the three months is averaged from its first month on
    const start = first.find(x => at(x, c.id).assigned !== 0) ?? now, months = full.filter(x => x >= start), past = months.length ? Math.round(months.reduce((n, x) => n + at(x, c.id).assigned, 0) / months.length) : m.assigned, pace = Math.max(0, past)
    const due = t.due ? dueMonth(t, now) : null, base = { id: c.id, name: c.name, amount, saved, pace, needed: null, due, expected: null, late: 0 }
    if (!missing) return { ...base, state: 'reached' }
    if (!pace) return { ...base, state: 'paused' }
    // The rest of the usual amount can still be set aside in the running month
    const rest = Math.max(0, pace - m.assigned), expected = addMonths(now, missing <= rest ? 0 : Math.ceil((missing - rest) / pace)), late = due ? Math.max(0, monthDiff(due, expected)) : 0
    if (!late) return { ...base, expected, state: due ? 'ontime' : 'open' }
    const left = monthDiff(now, due!), even = (missing + m.assigned) / (left + 1)
    return { ...base, expected, late, state: 'late', needed: left < 0 ? null : Math.ceil(even >= m.assigned || !left ? even : missing / left) }
  }).sort((x, y) => ORDER.indexOf(x.state) - ORDER.indexOf(y.state) || y.late - x.late || ((x.due ?? x.expected ?? '') < (y.due ?? y.expected ?? '') ? -1 : 1))
}
