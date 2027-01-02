// Change of the currency of an account that already contains transactions.
import { convert, knownValue } from './budget'
import { addDays, today } from './dates'
import { CURRENCIES, MAIN, digits } from './money'
import { Rates } from './fx'
import { scaleSplits } from './schedule'
import { Booked, Data, Former, Tx, live } from './types'

// convert: the amounts are in the former currency and are converted at the rate of each date.
// keep: the numbers are already in the new currency, only their unit was wrong.
export type CurrencyChange = 'convert' | 'keep'
export interface Converted { changes: { kind: 'account' | 'tx' | 'schedule'; id: string; patch: Record<string, unknown> }[]; balance: number; first: string }
// Currencies with a rate that accounts, entries or plans use
export const usedCurrencies = (data: Data): string[] => {
  const used = new Set<string>([data.settings.get('main')?.currency ?? 'DKK', ...live(data.account).map(a => a.currency)]), place = (c: string) => (MAIN.indexOf(c) + 1 || 99)
  for (const t of live(data.tx)) if (t.origCurrency) used.add(t.origCurrency)
  for (const x of live(data.schedule)) if (x.currency) used.add(x.currency)
  return [...used].filter(c => c in CURRENCIES).sort((a, b) => place(a) - place(b) || a.localeCompare(b))
}
export const firstDate = (data: Data, id: string) => live(data.tx).reduce((d, t) => (t.accountId === id && t.date < d ? t.date : d), today())
// Rates have to reach back to the first transaction
export const covered = (rates: Rates, currencies: string[], first: string) => currencies.every(c => c === 'EUR' || Object.keys(rates.series[c] ?? {}).some(d => d <= addDays(first, 5)))

const mark = (...parts: (string | number | null | undefined)[]) => parts.map(p => p ?? '').join(' ')
// Leaves out empty fields, because every entry of the account stores its former state
const filled = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v != null)) as T
const markOf = (t: Tx, currency: string) => mark(t.amount, currency, t.origAmount, t.origCurrency)
const shared = (v: Tx['value'], amount: number) => (v && v.of === amount ? v : null)

// Every amount is calculated from the state before the first change, never from an amount that was converted itself.
// The way back to an earlier currency therefore returns the same amounts, also after several changes.
export function changeCurrency(data: Data, id: string, to: string, how: CurrencyChange, rates: Rates): Converted {
  const a = data.account.get(id)!, from = a.currency, base = data.settings.get('main')?.currency, now = today()
  const counting = <T,>(former: Former<T> | null | undefined, present: string) => (former?.mark === present ? former : undefined)
  const origin = <T extends object>(former: Former<T> | undefined, state: T): T & { currency: string } => (former?.how === how ? former.home : { ...filled(state), currency: from })
  // Converts the former amount. Without a rate for the former currency, the present amount is used.
  const value = (v: number, currency: string, date: string, present: number) => (currency === to ? v : how === 'keep' ? Math.round(v * 10 ** (digits(to) - digits(currency))) || 0 : rates.rate(currency, to, date) === null ? convert(present, from, to, date, rates) : convert(v, currency, to, date, rates))
  let balance = 0
  const account: Record<string, unknown> = { currency: to, checked: null }, changes: Converted['changes'] = [{ kind: 'account', id, patch: account }]
  if (a.loan) {
    const l = a.loan, present = mark(l.payment, l.extra, from), f = counting(a.former, present), h = origin(f, { payment: l.payment, extra: l.extra, former: f }), payment = value(h.payment, h.currency, now, l.payment), extra = value(h.extra, h.currency, now, l.extra)
    account.loan = { ...l, payment, extra }; account.former = h.currency === to ? h.former ?? null : { how, mark: mark(payment, extra, to), home: h }
  }
  for (const t of live(data.tx)) if (t.accountId === id) {
    const f = counting(t.former, markOf(t, from)), h = origin<Booked>(f, { amount: t.amount, origAmount: t.origAmount, origCurrency: t.origCurrency, value: shared(t.value, t.amount), parts: t.splits?.length ? t.splits.map(p => p.amount) : undefined, former: f })
    const back = h.currency === to, known = (c?: string) => (c && h.value?.currency === c ? h.value.amount : null), exact = how === 'convert' ? (h.origCurrency === to ? h.origAmount : null) ?? known(to) : null
    const amount = exact ?? value(h.amount, h.currency, t.date, t.amount), mate = t.transferId ? data.tx.get(t.transferId) : undefined, inside = !!mate && !mate.deleted && a.kind !== 'tracking' && data.account.get(mate.accountId)?.kind !== 'tracking'
    // The booked amount stays visible as original amount when there is no other. Transfers show none, their former amount is only stored.
    const other = h.origCurrency && h.origAmount != null && (back || h.origCurrency !== to) ? { origAmount: h.origAmount, origCurrency: h.origCurrency } : null
    const orig = (inside ? null : other ?? (how === 'convert' && !back ? { origAmount: h.amount, origCurrency: h.currency } : null)) ?? { origAmount: null, origCurrency: null }
    // Value in the budget currency, so that the categories keep the same values
    const worth = how === 'keep' ? h.value?.amount : base === h.currency ? h.amount : base === h.origCurrency ? h.origAmount : known(base), unit = how === 'keep' ? h.value?.currency : base
    const sum = back ? h.value ?? null : worth != null && unit && unit !== to && unit !== orig.origCurrency ? { amount: worth, currency: unit, of: amount } : null
    // Parts follow the former parts as long as nobody has changed them
    const parts = h.parts, old = t.splits?.length && parts?.length === t.splits.length ? t.splits.map((p, i) => ({ ...p, amount: parts[i] })) : null, same = old && scaleSplits(old, t.amount).every((p, i) => p.amount === t.splits![i].amount)
    balance += amount
    changes.push({ kind: 'tx', id: t.id, patch: { amount, ...orig, ...(sum || t.value ? { value: sum } : {}), former: back ? h.former ?? null : { how, mark: mark(amount, to, orig.origAmount, orig.origCurrency), home: h }, ...(t.splits?.length ? { splits: scaleSplits(same ? old : t.splits, amount) } : {}) } })
  }
  for (const s of live(data.schedule)) {
    // A plan keeps its amount in the former currency and is converted on each date. Transfers have no currency of their own.
    if (s.accountId === id && s.toAccountId) {
      const f = counting(s.former, mark(s.amount, from, s.received)), h = origin(f, { amount: s.amount, received: s.received, former: f }), back = h.currency === to, amount = value(h.amount, h.currency, now, s.amount), received = back ? h.received ?? null : null
      changes.push({ kind: 'schedule', id: s.id, patch: { amount, received, former: back ? h.former ?? null : { how, mark: mark(amount, to, received), home: h } } })
    } else if (s.accountId === id) {
      const unit = value(s.amount, from, now, s.amount)
      changes.push({ kind: 'schedule', id: s.id, patch: how === 'convert' ? (s.currency === to ? { currency: null } : s.currency ? {} : { currency: from }) : s.currency === to ? { currency: null } : s.currency ? {} : { amount: unit, ...(s.splits?.length ? { splits: scaleSplits(s.splits, unit) } : {}) } })
    } else if (s.toAccountId === id && s.received) changes.push({ kind: 'schedule', id: s.id, patch: { received: null } })
  }
  return { changes: changes.filter(c => Object.keys(c.patch).length), balance, first: firstDate(data, id) }
}
