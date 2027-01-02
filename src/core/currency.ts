// Change of the currency of an account that already contains transactions.
import { convert, knownValue } from './budget'
import { addDays, today } from './dates'
import { CURRENCIES, MAIN, digits } from './money'
import { Rates } from './fx'
import { scaleSplits } from './schedule'
import { Data, live } from './types'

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

export function changeCurrency(data: Data, id: string, to: string, how: CurrencyChange, rates: Rates): Converted {
  const a = data.account.get(id)!, from = a.currency, base = data.settings.get('main')?.currency, unit = (v: number) => Math.round(v * 10 ** (digits(to) - digits(from))) || 0, now = today()
  const value = (v: number, date: string) => (how === 'keep' ? unit(v) : convert(v, from, to, date, rates)), latest = (v?: number | null) => (v == null ? v : value(v, now))
  let balance = 0
  const changes: Converted['changes'] = [{ kind: 'account', id, patch: { currency: to, checked: null, ...(a.loan ? { loan: { ...a.loan, payment: latest(a.loan.payment), extra: latest(a.loan.extra) } } : {}) } }]
  for (const t of live(data.tx)) if (t.accountId === id) {
    const known = how === 'convert' ? knownValue(t, to) : null, exact = how === 'convert' && t.origCurrency === to && t.origAmount != null, amount = exact ? t.origAmount! : known ?? value(t.amount, t.date), mate = t.transferId ? data.tx.get(t.transferId) : undefined, inside = !!mate && !mate.deleted && a.kind !== 'tracking' && data.account.get(mate.accountId)?.kind !== 'tracking'
    // The former amount stays as original amount, so that the categories keep the same values
    const orig = inside ? { origAmount: null, origCurrency: null } : how === 'convert' ? (!t.origCurrency || t.origCurrency === to ? { origAmount: t.amount, origCurrency: from } : from === base ? { value: { amount: t.amount, currency: from, of: amount } } : base && knownValue(t, base) !== null && to !== base ? { value: { amount: knownValue(t, base), currency: base, of: amount } } : {}) : t.origCurrency === to ? { origAmount: null, origCurrency: null } : {}
    balance += amount
    changes.push({ kind: 'tx', id: t.id, patch: { amount, ...orig, ...(t.splits?.length ? { splits: scaleSplits(t.splits, amount) } : {}) } })
  }
  for (const s of live(data.schedule)) {
    // A plan keeps its amount in the former currency and is converted on each date. Transfers have no currency of their own.
    if (s.accountId === id) changes.push({ kind: 'schedule', id: s.id, patch: s.toAccountId ? { amount: latest(s.amount), received: null } : how === 'convert' ? (s.currency === to ? { currency: null } : s.currency ? {} : { currency: from }) : s.currency === to ? { currency: null } : s.currency ? {} : { amount: unit(s.amount), ...(s.splits?.length ? { splits: scaleSplits(s.splits, unit(s.amount)) } : {}) } })
    else if (s.toAccountId === id && s.received) changes.push({ kind: 'schedule', id: s.id, patch: { received: null } })
  }
  return { changes: changes.filter(c => Object.keys(c.patch).length), balance, first: firstDate(data, id) }
}
