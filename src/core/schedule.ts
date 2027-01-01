// Recurring and planned transactions.
import { addDays, addMonths, daysInMonth, monthOf } from './dates'
import { convert } from './budget'
import { Rates } from './fx'
import { Data, Repeat, Schedule, Split, Tx, live } from './types'

export const REPEAT: Record<Repeat, string> = { once: 'Once', month: 'Monthly', year: 'Yearly', week: 'Weekly', quarter: 'Every 3 months', '2weeks': 'Every 2 weeks' }
const nth = (s: Schedule, i: number) => {
  if (s.every === 'week' || s.every === '2weeks') return addDays(s.start, i * (s.every === 'week' ? 7 : 14))
  const m = addMonths(monthOf(s.start), i * (s.every === 'year' ? 12 : s.every === 'quarter' ? 3 : 1))
  // Day 31 falls on the last day of shorter months
  return `${m}-${String(Math.min(s.day ?? Number(s.start.slice(8)), daysInMonth(m))).padStart(2, '0')}`
}
export function dates(s: Schedule, to: string): string[] {
  const out: string[] = []
  for (let i = 0; i < 2000; i++) { const d = nth(s, i); if (d > to) break; out.push(d); if (s.every === 'once') break }
  return out
}
// Plan that repeats an entry which exists already. It begins with the first date after the entry and after today.
export function continued(start: string, every: Repeat, today: string): Pick<Schedule, 'start' | 'day'> {
  const s = { start, every } as Schedule
  let i = 1
  while (nth(s, i) <= today) i++
  const next = nth(s, i), day = Number(start.slice(8))
  return { start: next, day: !every.includes('week') && Number(next.slice(8)) !== day ? day : null }
}
export const repeatId = (t: Tx) => `${t.id}-repeat`
// Plan behind an entry: the one that created it or the one that continues it
export const planOf = (data: Data, t: Tx) => [data.schedule.get(repeatId(t)), data.schedule.get(/^\d{4}-\d\d-plan-(.+)-\d{4}-\d\d-\d\d$/.exec(t.id)?.[1] ?? '')].find(s => s && !s.deleted && s.every !== 'once')
// The id is derived from plan and date, so two devices never enter the same occurrence twice
export const occurrenceId = (s: Schedule, date: string) => `${date.slice(0, 7)}-plan-${s.id}-${date}`
const open = (data: Data, id?: string | null) => { const a = id ? data.account.get(id) : undefined; return !!a && !a.deleted }
export const upcoming = (data: Data, from: string, to: string) =>
  live(data.schedule).filter(s => open(data, s.accountId) && (!s.toAccountId || open(data, s.toAccountId))).flatMap(s => dates(s, to).filter(d => d >= from && !data.tx.has(occurrenceId(s, d))).map(date => ({ s, date }))).sort((a, b) => (a.date < b.date ? -1 : 1))

// Amount in the account currency at the rate of the date, or null without a rate
export function bookedAmount(data: Data, s: Schedule, date: string, rates: Rates): number | null {
  const own = data.account.get(s.accountId)!.currency, cur = s.currency ?? own
  return cur === own ? s.amount : rates.rate(cur, own, date) === null ? null : convert(s.amount, cur, own, date, rates)
}
// Scales the parts to a new total. The last part takes the rounding difference.
export function scaleSplits(splits: Split[], total: number): Split[] {
  const sum = splits.reduce((n, p) => n + p.amount, 0)
  let used = 0
  return splits.map((p, i) => { const amount = i === splits.length - 1 ? total - used : sum ? Math.round(total * p.amount / sum) : 0; used += amount; return { ...p, amount } })
}
// Rates older than some days are not used for automatic entries. The entry then waits for the next update.
const fresh = (rates: Rates, from: string, to: string, date: string) => rates.rate(from, to, date) !== null && [from, to].every(c => c === 'EUR' || (rates.lastDate(c) ?? '') >= addDays(date, -6))
export interface Entry { kind: 'tx'; id: string; patch: Partial<Tx> }
// Transactions for all dates that have been reached. Entries without an exchange rate wait until one is available.
export const dueChanges = (data: Data, today: string, rates: Rates): Entry[] => upcoming(data, '0000', today).flatMap(({ s, date }): Entry[] => {
  const id = occurrenceId(s, date), base = { date, memo: s.memo ?? '', review: true, ...(s.tags?.length ? { tags: s.tags } : {}) }
  if (s.toAccountId) {
    const from = data.account.get(s.accountId)!.currency, to = data.account.get(s.toAccountId)!.currency
    if (from !== to && !s.received && !fresh(rates, from, to, date)) return []
    const arriving = from === to ? -s.amount : s.received || convert(-s.amount, from, to, date, rates)
    return [{ kind: 'tx', id, patch: { ...base, accountId: s.accountId, amount: s.amount, payee: '', categoryId: s.categoryId, transferId: `${id}-in` } }, { kind: 'tx', id: `${id}-in`, patch: { ...base, accountId: s.toAccountId, amount: arriving, payee: '', categoryId: null, transferId: id } }]
  }
  const amount = bookedAmount(data, s, date, rates), own = data.account.get(s.accountId)!.currency
  if (amount === null || (s.currency && s.currency !== own && !fresh(rates, s.currency, own, date))) return []
  return [{ kind: 'tx', id, patch: { ...base, accountId: s.accountId, amount, payee: s.payee, categoryId: s.splits?.length ? null : s.categoryId, ...(s.splits?.length ? { splits: scaleSplits(s.splits, amount) } : {}), ...(s.currency ? { origAmount: s.amount, origCurrency: s.currency } : {}) } }]
})
