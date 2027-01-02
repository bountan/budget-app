// Report calculations in the budget currency.
import { Budget, convert } from './budget'
import { addMonths, dayNumber, monthEnd, monthOf } from './dates'
import { Rates } from './fx'
import { Account, Data, INCOME, live } from './types'

export interface SpendingRow { id: string; name: string; amount: number }

const nameOf = (data: Data, id: string, by: 'category' | 'group') => (id ? (by === 'group' ? data.group.get(id)?.name : data.category.get(id)?.name) ?? 'Unknown' : 'Without category')
// Categories with the same name are told apart by their group
export function categoryNames(data: Data, ids: string[]) {
  const name = (id: string) => nameOf(data, id, 'category'), used = new Map<string, number>()
  for (const id of ids) used.set(name(id), (used.get(name(id)) ?? 0) + 1)
  return (id: string) => { const g = used.get(name(id))! > 1 ? data.group.get(data.category.get(id)?.groupId ?? '')?.name : undefined; return g ? `${name(id)} (${g})` : name(id) }
}
// Net spending per category or group in a month range. Refunds reduce spending.
export function spending(data: Data, b: Budget, from: string, to: string, by: 'category' | 'group' = 'category'): SpendingRow[] {
  const sums = new Map<string, number>()
  for (const f of b.flows) {
    if (f.month < from || f.month > to || f.categoryId === INCOME) continue
    const c = f.categoryId ? data.category.get(f.categoryId) : undefined, id = c ? (by === 'group' ? c.groupId : c.id) : ''
    sums.set(id, (sums.get(id) ?? 0) - f.amount)
  }
  const full = by === 'category' ? categoryNames(data, [...sums.keys()]) : (id: string) => nameOf(data, id, by)
  return [...sums].filter(([, v]) => v !== 0).map(([id, amount]) => ({ id, name: full(id), amount })).sort((x, y) => y.amount - x.amount)
}

export function incomeVsSpending(b: Budget, months: string[]) {
  const rows = new Map(months.map(month => [month, { month, income: 0, spending: 0 }]))
  for (const f of b.flows) {
    const r = rows.get(f.month)
    if (!r || (f.categoryId === INCOME && f.tx.starting)) continue
    if (f.categoryId === INCOME) r.income += f.amount; else r.spending -= f.amount
  }
  return [...rows.values()]
}

// Assets and debts of all accounts, tracking accounts included, valued at the month-end rate
export function netWorth(data: Data, b: Budget, rates: Rates, months: string[]) {
  const accounts = live(data.account), txs = live(data.tx)
  return months.map(month => {
    const end = monthEnd(month), at = end < b.today ? end : b.today, sums = new Map<string, number>()
    for (const t of txs) if (t.date <= end) sums.set(t.accountId, (sums.get(t.accountId) ?? 0) + t.amount)
    let assets = 0, debts = 0
    for (const a of accounts) { const v = convert(sums.get(a.id) ?? 0, a.currency, b.currency, at, rates); if (v > 0) assets += v; else debts -= v }
    return { month, assets, debts, net: assets - debts }
  })
}

// First-in first-out age of the money spent, averaged over the last ten outflows up to each day.
// Opening balances supply money but are not counted as outflows. Null until ten outflows exist.
export function ageOfMoney(b: Budget, dates: string[]) {
  const sums = new Map<string, { date: string; amount: number; starting: boolean }>()
  for (const f of b.flows) {
    const e = sums.get(f.tx.id) ?? { date: f.date, amount: 0, starting: !!f.tx.starting }
    e.amount += f.amount; sums.set(f.tx.id, e)
  }
  const list = [...sums.values()].filter(x => x.date <= b.today).sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : y.amount - x.amount))
  const buckets: { day: number; left: number }[] = [], ages: { date: string; age: number }[] = []
  let head = 0
  for (const e of list) {
    if (e.amount > 0) { buckets.push({ day: dayNumber(e.date), left: e.amount }); continue }
    let need = -e.amount, weighted = 0, used = 0
    while (need > 0 && head < buckets.length) {
      const k = buckets[head], take = Math.min(k.left, need)
      weighted += take * (dayNumber(e.date) - k.day); used += take; need -= take; k.left -= take
      if (!k.left) head++
    }
    if (!e.starting && e.amount < 0) ages.push({ date: e.date, age: used ? weighted / (used + need) : 0 })
  }
  return dates.map(date => {
    const upTo = ages.filter(a => a.date <= date)
    return { date, days: upTo.length < 10 ? null : Math.round(upTo.slice(-10).reduce((s, a) => s + a.age, 0) / 10) }
  })
}

// Spending per month, split by category or group. Parts below one percent are combined unless they are among the largest seven or all are wanted.
// most limits the named parts to the largest ones, for small screens.
// Refunds count with their size, so a part whose refunds equal its payments is not lost. Months in which refunds prevail are negative.
export function spendingTrend(data: Data, b: Budget, months: string[], by: 'category' | 'group', all = false, most = 0) {
  return trend(months, (from, to) => spending(data, b, from, to, by), id => nameOf(data, id, by), all, most)
}
// The same for the parts of any report. of returns the parts of a range of months.
export function trend(months: string[], of: (from: string, to: string) => SpendingRow[], name: (id: string) => string, all = false, most = 0) {
  const perMonth = months.map(m => new Map(of(m, m).map(r => [r.id, r.amount]))), rows = of(months[0], months.at(-1)!), size = new Map<string, number>()
  for (const p of perMonth) for (const [id, v] of p) size.set(id, (size.get(id) ?? 0) + Math.abs(v))
  // Parts with a sum of zero are missing in the rows of the whole period
  for (const id of size.keys()) if (!rows.some(r => r.id === id)) rows.push({ id, name: name(id), amount: 0 })
  rows.sort((x, y) => y.amount - x.amount)
  const order = [...size].sort((x, y) => y[1] - x[1]), whole = order.reduce((n, [, v]) => n + v, 0), large = order.filter(([, v], i) => all || (most ? i < most : i < 7 || v >= whole * 0.01))
  // A single small part needs no combined name
  const named = new Set((order.length - large.length === 1 ? order : large).map(([id]) => id)), series = rows.filter(r => named.has(r.id)).map(r => ({ ...r, values: perMonth.map(p => p.get(r.id) ?? 0) }))
  return { rows, total: rows.reduce((n, r) => n + r.amount, 0), series, other: perMonth.map(p => [...p].reduce((n, [id, v]) => n + (named.has(id) ? 0 : v), 0)) }
}

// Income or spending per payee. Refunds and deductions reduce it, so the sum of all payees is the whole income or spending.
export const payeeName = (id: string) => id || 'Without payee'
export function byPayee(b: Budget, from: string, to: string, side: 'income' | 'spending'): SpendingRow[] {
  const sums = new Map<string, number>()
  for (const f of b.flows) if (f.month >= from && f.month <= to && (side === 'income' ? f.categoryId === INCOME && !f.tx.starting : f.categoryId !== INCOME)) { const k = f.tx.payee.trim(); sums.set(k, (sums.get(k) ?? 0) + (side === 'income' ? f.amount : -f.amount)) }
  return [...sums].filter(([, v]) => v !== 0).map(([id, amount]) => ({ id, name: payeeName(id), amount })).sort((x, y) => y.amount - x.amount)
}
// Month-end balance per open account, null for the months before its first transaction
export function balanceHistory(data: Data, b: Budget, rates: Rates, months: string[]): { account: Account; values: (number | null)[] }[] {
  return live(data.account).filter(a => !a.closed).map(account => {
    const own = live(data.tx).filter(t => t.accountId === account.id), first = own.reduce((d, t) => (t.date < d ? t.date : d), '9')
    return { account, values: months.map(m => { const end = monthEnd(m), at = end < b.today ? end : b.today; return first > end ? null : convert(own.filter(t => t.date <= end).reduce((n, t) => n + t.amount, 0), account.currency, b.currency, at, rates) }) }
  })
}
// Share of income that is not spent, over the given number of months up to each month. Transfers to and from tracking accounts,
// such as pension or investments, are neither income nor spending. Past months need three months of data, or all months of a shorter period.
export function savingsRate(data: Data, b: Budget, months: string[], size = 12) {
  const sums = new Map<string, { income: number; spent: number }>(), now = monthOf(b.today)
  for (const f of b.flows) {
    if (f.categoryId === INCOME && f.tx.starting) continue
    const other = f.tx.transferId ? data.tx.get(f.tx.transferId) : undefined
    if (other && data.account.get(other.accountId)?.kind === 'tracking') continue
    const e = sums.get(f.month) ?? { income: 0, spent: 0 }; if (f.categoryId === INCOME) e.income += f.amount; else e.spent -= f.amount
    sums.set(f.month, e)
  }
  return months.map(month => {
    const span = Array.from({ length: size }, (_, i) => addMonths(month, i + 1 - size)).filter(m => m >= b.first), income = span.reduce((n, m) => n + (sums.get(m)?.income ?? 0), 0), spent = span.reduce((n, m) => n + (sums.get(m)?.spent ?? 0), 0)
    return { month, months: span, income, spent, rate: income > 0 && span.length >= (month === now ? 1 : Math.min(3, size)) ? (income - spent) / income : null }
  })
}
// Months the money in the budget accounts would last, seen from the end of each month: balance divided by the average spending
// of the up to twelve full months before. Past months need three full months, the present one needs one.
export function runway(data: Data, b: Budget, rates: Rates, months: string[]) {
  const now = monthOf(b.today), accounts = live(data.account).filter(a => a.kind !== 'tracking'), txs = live(data.tx), first = months[0] ? addMonths(months[0], -12) : now, all = Array.from({ length: months.length + 13 }, (_, i) => addMonths(first, i)), spent = new Map(incomeVsSpending(b, all).map(x => [x.month, x.spending]))
  return months.map(month => {
    const last = month < now ? month : addMonths(now, -1), full = Array.from({ length: 12 }, (_, i) => addMonths(last, i - 11)).filter(m => m >= b.first), average = full.length ? Math.round(full.reduce((n, m) => n + (spent.get(m) ?? 0), 0) / full.length) : 0
    const end = monthEnd(month), at = end < b.today ? end : b.today, cash = accounts.reduce((n, a) => n + convert(month === now ? b.balances.get(a.id) ?? 0 : txs.reduce((k, t) => (t.accountId === a.id && t.date <= end ? k + t.amount : k), 0), a.currency, b.currency, at, rates), 0)
    return { month, months: full, cash, average, length: average > 0 && full.length >= (month === now ? 1 : 3) ? Math.max(0, cash / average) : null }
  })
}
