// Envelope calculation. Everything is derived from transactions, assignments and rates; no balance is stored.
import { addMonths, monthEnd, monthOf, monthRange } from './dates'
import { Rates } from './fx'
import { digits } from './money'
import { Data, INCOME, Tx, live } from './types'

export interface CategoryMonth { carry: number; assigned: number; activity: number; available: number }
export interface MonthResult {
  month: string; cats: Map<string, CategoryMonth>
  // Ready to Assign and its components, which always add up to it
  ready: number; income: number; carried: number; uncategorized: number; fx: number; overspentBefore: number; assigned: number; assignedAhead: number
}
export interface Flow { tx: Tx; categoryId: string | null; amount: number; month: string; date: string }
export interface Budget {
  currency: string; today: string; first: string; months: Map<string, MonthResult>; flows: Flow[]
  // Native balance per account over all transactions dated up to today or later
  balances: Map<string, number>; missing: string[]
}
export const EMPTY: CategoryMonth = { carry: 0, assigned: 0, activity: 0, available: 0 }

export const convert = (minor: number, from: string, to: string, date: string, rates: Rates, missing?: Set<string>) => {
  if (from === to || !minor) return minor
  const r = rates.rate(from, to, date)
  if (r === null) { missing?.add(from === 'EUR' || rates.perEuro(from, date) ? to : from); return 0 }
  return Math.round(minor * r * 10 ** (digits(to) - digits(from))) || 0
}

export const knownValue = (t: Tx, currency: string) => (t.value && t.value.currency === currency && t.value.of === t.amount ? t.value.amount : null)

// Value of an entry in the budget currency. A stored original or known amount is exact, others are converted at the rate of the date.
export const budgetValue = (t: Tx, account: string, currency: string, rates: Rates, missing?: Set<string>) => (t.origCurrency === currency && t.origAmount != null ? t.origAmount : knownValue(t, currency) ?? convert(t.amount, account, currency, t.date, rates, missing))

export function computeBudget(data: Data, rates: Rates, now: string, through?: string): Budget {
  const currency = data.settings.get('main')?.currency ?? 'DKK', missing = new Set<string>()
  const accounts = new Map(live(data.account).map(a => [a.id, a])), txs = live(data.tx).filter(t => accounts.has(t.accountId))
  const assigns = live(data.assign).filter(a => a.amount && data.category.get(a.id.slice(8)) && !data.category.get(a.id.slice(8))!.deleted)
  const current = monthOf(now)
  let first = current, last = through && through > current ? through : current
  for (const m of [...txs.map(t => monthOf(t.date)), ...assigns.map(a => a.id.slice(0, 7))]) { if (m < first) first = m; if (m > last) last = m }
  last = addMonths(last, 1)

  const balances = new Map<string, number>(), flows: Flow[] = []
  const native = new Map<string, Map<string, number>>()
  for (const t of txs) {
    const a = accounts.get(t.accountId)!, month = monthOf(t.date)
    balances.set(a.id, (balances.get(a.id) ?? 0) + t.amount)
    if (a.kind === 'tracking') continue
    const perMonth = native.get(month) ?? new Map<string, number>()
    perMonth.set(a.currency, (perMonth.get(a.currency) ?? 0) + t.amount)
    native.set(month, perMonth)
    // Transfers between two budget accounts move money without touching an envelope
    const other = t.transferId ? data.tx.get(t.transferId) : undefined
    const otherAccount = other && !other.deleted ? accounts.get(other.accountId) : undefined
    if (otherAccount && otherAccount.kind !== 'tracking') continue
    const total = budgetValue(t, a.currency, currency, rates, missing)
    if (t.splits?.length) {
      let used = 0
      t.splits.forEach((s, i) => {
        const part = i === t.splits!.length - 1 ? total - used : t.amount ? Math.round(total * s.amount / t.amount) : 0
        used += part
        flows.push({ tx: t, categoryId: valid(data, s.categoryId), amount: part, month, date: t.date })
      })
    } else flows.push({ tx: t, categoryId: valid(data, t.categoryId), amount: total, month, date: t.date })
  }

  const inflow = new Map<string, number>(), uncat = new Map<string, number>(), activity = new Map<string, number>(), assigned = new Map<string, number>(), assignedTotal = new Map<string, number>()
  const add = (m: Map<string, number>, k: string, v: number) => m.set(k, (m.get(k) ?? 0) + v)
  for (const f of flows) f.categoryId === INCOME ? add(inflow, f.month, f.amount) : f.categoryId ? add(activity, `${f.month}:${f.categoryId}`, f.amount) : add(uncat, f.month, f.amount)
  for (const a of assigns) {
    // Amounts assigned before a change of budget currency are converted at the start of their month
    const v = convert(a.amount, a.currency, currency, `${a.id.slice(0, 7)}-01`, rates, missing)
    add(assigned, a.id, v); add(assignedTotal, a.id.slice(0, 7), v)
  }

  const months = new Map<string, MonthResult>(), cats = live(data.category), held = new Map<string, number>()
  let prev: MonthResult | null = null, flowSum = 0, cumFx = 0, cumReady = 0
  for (const month of monthRange(first, last)) {
    for (const [c, v] of native.get(month) ?? []) held.set(c, (held.get(c) ?? 0) + v)
    const result = new Map<string, CategoryMonth>()
    let overspentBefore = 0, act = 0
    for (const c of cats) {
      const before = prev?.cats.get(c.id)?.available ?? 0, k = `${month}:${c.id}`
      if (before < 0) overspentBefore += before
      const carry = Math.max(0, before), as = assigned.get(k) ?? 0, ac = activity.get(k) ?? 0
      act += ac
      result.set(c.id, { carry, assigned: as, activity: ac, available: carry + as + ac })
    }
    const inc = inflow.get(month) ?? 0, un = uncat.get(month) ?? 0, asg = assignedTotal.get(month) ?? 0
    flowSum += inc + un + act
    // Value of all money at the month-end rate, or at the latest rate for the running month
    const end = monthEnd(month), at = end < now ? end : now
    let value = 0
    for (const [c, v] of held) value += convert(v, c, currency, at, rates, missing)
    const fx = value - flowSum - cumFx
    cumFx += fx
    const carried = cumReady
    cumReady += inc + un + fx + overspentBefore - asg
    prev = { month, cats: result, ready: cumReady, income: inc, carried, uncategorized: un, fx, overspentBefore, assigned: asg, assignedAhead: 0 }
    months.set(month, prev)
  }
  // Money already assigned in later months is not available now, except where later income covers it
  const list = [...months.values()]
  let need = 0
  for (let i = list.length - 1; i >= 0; i--) {
    const m = list[i]
    m.assignedAhead = need
    m.ready -= need
    need = Math.max(0, need + m.assigned - m.income)
  }
  return { currency, today: now, first, months, flows, balances, missing: [...missing] }
}

const valid = (data: Data, id: string | null) => (id === INCOME ? id : id && data.category.get(id) && !data.category.get(id)!.deleted ? id : null)

// Returns an empty month for months outside the calculated range
export const monthResult = (b: Budget, month: string): MonthResult =>
  b.months.get(month) ?? { month, cats: new Map(), ready: 0, income: 0, carried: 0, uncategorized: 0, fx: 0, overspentBefore: 0, assigned: 0, assignedAhead: 0 }
