// Targets and the auto-assign options built on them.
import { Budget, CategoryMonth, EMPTY, convert, monthResult } from './budget'
import { addMonths, monthDiff, weekdayCount } from './dates'
import { Rates } from './fx'
import { NONE, Planned, plannedFor } from './planned'
import { Category, Data, Group, Target, bySort, live } from './types'

// By-date targets that repeat move to the next due month once the current one has passed
export const dueMonth = (t: Target, month: string) => {
  let due = t.due ?? month
  if (t.every) while (due < month) due = addMonths(due, t.every)
  return due
}
// Amount still to assign this month so that the target stays on track
export function targetGap(t: Target | null | undefined, m: CategoryMonth, month: string, currency: string, rates: Rates, now: string): number {
  if (!t) return 0
  const amount = convert(t.amount, t.currency, currency, now, rates)
  if (t.type === 'monthly') return Math.max(0, amount - m.assigned)
  if (t.type === 'weekly') return Math.max(0, amount * weekdayCount(month, t.weekday ?? 1) - m.assigned)
  if (t.type === 'refill') return Math.max(0, amount - m.carry - m.assigned)
  // An amount without a due month never requires money in a certain month
  if (!t.due) return 0
  const due = dueMonth(t, month)
  if (due < month) return 0
  return Math.max(0, Math.ceil(Math.max(0, amount - m.carry) / (monthDiff(month, due) + 1)) - m.assigned)
}
export const isMuted = (c: Category, month: string) => !!c.target && !!c.muted?.includes(month)
// Months without a goal after the given one is added or taken out
export const toggleMuted = (c: Category, month: string) => (c.muted?.includes(month) ? c.muted.filter(m => m !== month) : [...(c.muted ?? []), month].sort())
// A muted goal needs nothing, planned payments and overspending still count.
// The larger need counts: the goal, or the planned payments that the available money does not cover
export const underfunded = (c: Category, m: CategoryMonth, month: string, currency: string, rates: Rates, now: string, planned: Planned = NONE) =>
  Math.max(targetGap(isMuted(c, month) ? null : c.target, m, month, currency, rates, now), planned.amount ? planned.amount + planned.held - m.available : 0, -m.available, 0)

export type AutoOption = 'underfunded' | 'assignedLast' | 'spentLast' | 'avgAssigned' | 'avgSpent' | 'reset'
export const AUTO_LABELS: Record<AutoOption, string> = {
  underfunded: 'Goals and planned', assignedLast: 'Budgeted last month', spentLast: 'Spent last month', avgAssigned: 'Average budgeted', avgSpent: 'Average spent', reset: 'Reset to zero',
}
export interface AutoPlan { changes: Map<string, number>; total: number; delta: number }

export const orderedCategories = (data: Data, includeHidden = false): { group: Group; cats: Category[] }[] =>
  live(data.group).filter(g => includeHidden || !g.hidden).sort(bySort).map(group => ({ group, cats: live(data.category).filter(c => c.groupId === group.id && (includeHidden || !c.hidden)).sort(bySort) }))

// New assigned amount per category. total is the headline amount of the option, delta the change in Ready to Assign.
export function autoAssign(option: AutoOption, data: Data, b: Budget, month: string, rates: Rates, only?: Set<string>): AutoPlan {
  const now = monthResult(b, month), last = monthResult(b, addMonths(month, -1)), changes = new Map<string, number>()
  const cats = orderedCategories(data).flatMap(g => g.cats).filter(c => !only || only.has(c.id))
  const past = Array.from({ length: 12 }, (_, i) => b.months.get(addMonths(month, i - 12)))
  const planned = plannedFor(data, b, month, rates)
  let left = Math.max(0, now.ready), total = 0, delta = 0
  for (const c of cats) {
    const m = now.cats.get(c.id) ?? EMPTY
    let next = m.assigned
    if (option === 'underfunded') {
      const gap = underfunded(c, m, month, b.currency, rates, b.today, planned.get(c.id)), give = Math.min(gap, left)
      total += gap; left -= give; next += give
    } else {
      const history = past.map(p => p?.cats.get(c.id) ?? EMPTY)
      if (option === 'assignedLast') next = last.cats.get(c.id)?.assigned ?? 0
      else if (option === 'spentLast') next = Math.max(0, -(last.cats.get(c.id)?.activity ?? 0))
      else if (option === 'reset') next = 0
      else {
        // The average starts with the first month in which the category was used
        const used = option === 'avgAssigned' ? (h: CategoryMonth) => h.assigned !== 0 : (h: CategoryMonth) => h.assigned !== 0 || h.activity !== 0
        const start = history.findIndex(used), rows = start < 0 ? [] : history.slice(start)
        next = rows.length ? Math.max(0, Math.round(rows.reduce((s, h) => s + (option === 'avgAssigned' ? h.assigned : -h.activity), 0) / rows.length)) : 0
      }
      total += next
    }
    if (next !== m.assigned) { changes.set(c.id, next); delta += next - m.assigned }
  }
  return { changes, total, delta }
}
