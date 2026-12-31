// Recurring and planned transactions.
import { addDays, addMonths, daysInMonth, monthOf } from './dates'
import { Data, Repeat, Schedule, live } from './types'

export const REPEAT: Record<Repeat, string> = { once: 'Once', week: 'Every week', '2weeks': 'Every 2 weeks', month: 'Every month', quarter: 'Every 3 months', year: 'Every year' }
const nth = (s: Schedule, i: number) => {
  if (s.every === 'week' || s.every === '2weeks') return addDays(s.start, i * (s.every === 'week' ? 7 : 14))
  const m = addMonths(monthOf(s.start), i * (s.every === 'year' ? 12 : s.every === 'quarter' ? 3 : 1))
  // Day 31 falls on the last day of shorter months
  return `${m}-${String(Math.min(Number(s.start.slice(8)), daysInMonth(m))).padStart(2, '0')}`
}
export function dates(s: Schedule, to: string): string[] {
  const out: string[] = []
  for (let i = 0; i < 2000; i++) { const d = nth(s, i); if (d > to) break; out.push(d); if (s.every === 'once') break }
  return out
}
// The id is derived from plan and date, so two devices never enter the same occurrence twice
export const occurrenceId = (s: Schedule, date: string) => `${date.slice(0, 7)}-plan-${s.id}-${date}`
export const upcoming = (data: Data, from: string, to: string) =>
  live(data.schedule).filter(s => data.account.get(s.accountId) && !data.account.get(s.accountId)!.deleted).flatMap(s => dates(s, to).filter(d => d >= from && !data.tx.has(occurrenceId(s, d))).map(date => ({ s, date }))).sort((a, b) => (a.date < b.date ? -1 : 1))
// Transactions for all dates that have been reached
export const dueChanges = (data: Data, today: string) => upcoming(data, '0000', today).map(({ s, date }) => ({ kind: 'tx' as const, id: occurrenceId(s, date), patch: { accountId: s.accountId, date, amount: s.amount, payee: s.payee, memo: s.memo ?? '', categoryId: s.categoryId, cleared: false, review: true } }))
