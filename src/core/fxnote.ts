// Notes such as FX[-12.00CHF>-97.07DKK#261229] in memos: original amount, converted amount and day of the rate.
import { convert } from './budget'
import { Rates } from './fx'
import { CURRENCIES, parseAmount } from './money'
import { scaleSplits } from './schedule'
import { Data, Schedule, Tx, emptyData, live } from './types'
import type { YnabResult } from './ynab'

const NOTE = /FX\[\s*(-?[\d.,]+)\s*([A-Z]{3})\s*>\s*(-?[\d.,]+)\s*([A-Z]{3})\s*(?:#\d+)?\s*\]/g
export interface FxNote { amount: number; currency: string; value: number; into: string; raw: string; memo: string }
// Content of the note and the memo without it. A memo with several notes is ambiguous and is left as it is.
export function readNote(memo = ''): FxNote | null {
  const all = memo.includes('FX[') ? [...memo.matchAll(NOTE)] : []
  if (all.length !== 1) return null
  const [raw, a, currency, v, into] = all[0], amount = parseAmount(a, currency), value = parseAmount(v, into)
  return !amount || !value || currency === into || amount > 0 !== value > 0 ? null : { amount, currency, value, into, raw, memo: memo.replace(raw, '').replace(/\s+/g, ' ').replace(/(\| ?)+\|/g, '|').replace(/^[\s|,;]+|[\s|,;]+$/g, '') }
}
const near = (a: number, b: number) => a * b > 0 && Math.abs(a - b) <= Math.max(2, Math.abs(b) * 0.05)

export interface FxChange { kind: 'tx' | 'schedule'; id: string; patch: Record<string, unknown> }
// Moves the notes into the original amount and currency. Transfers and notes that do not fit the booked amount are left out.
export function readNotes(data: Data, rates: Rates): { changes: FxChange[]; skipped: number } {
  const changes: FxChange[] = []
  let skipped = 0
  for (const t of live(data.tx)) {
    const n = readNote(t.memo), a = data.account.get(t.accountId)
    if (!n || !a || a.deleted) continue
    const patch = t.transferId && data.tx.get(t.transferId) && !data.tx.get(t.transferId)!.deleted ? null : original(t, a.currency, n, rates)
    if (patch) changes.push({ kind: 'tx', id: t.id, patch: { ...patch, memo: n.memo, fx: n.raw } }); else skipped++
  }
  for (const x of live(data.schedule)) {
    const n = readNote(x.memo), a = data.account.get(x.accountId)
    if (!n || !a || a.deleted) continue
    const patch = plan(x, a.currency, n)
    if (patch) changes.push({ kind: 'schedule', id: x.id, patch: { ...patch, memo: n.memo } }); else skipped++
  }
  return { changes, skipped }
}
function original(t: Tx, account: string, n: FxNote, rates: Rates): Record<string, unknown> | null {
  // An account that was converted earlier holds the amount of the note as its original amount
  const former = t.origCurrency === n.into && t.origAmount === n.value
  if (t.origCurrency && t.origCurrency !== n.into && t.origCurrency !== n.currency) return null
  if (account === n.into) return near(t.amount, n.value) ? { origAmount: n.amount, origCurrency: n.currency } : null
  // In an account with the original currency, the original amount is the exact booking
  if (account === n.currency) return near(t.amount, n.amount) ? { amount: n.amount, origAmount: null, origCurrency: null, value: { amount: n.value, currency: n.into, of: n.amount }, ...(t.splits?.length ? { splits: scaleSplits(t.splits, n.amount) } : {}) } : null
  return former || near(t.amount, convert(n.value, n.into, account, t.date, rates)) ? { origAmount: n.amount, origCurrency: n.currency, value: { amount: n.value, currency: n.into, of: t.amount } } : null
}
// A plan keeps the original amount and is converted at the rate of each date
const plan = (x: Schedule, account: string, n: FxNote) => (x.toAccountId || !(n.currency in CURRENCIES) || (x.currency ?? account) !== n.into || !near(x.amount, n.value) ? null : { amount: n.amount, currency: n.currency === account ? null : n.currency, ...(x.splits?.length ? { splits: scaleSplits(x.splits, n.amount) } : {}) })

// The same for the result of a migration, before it is written
export function resultNotes<T extends YnabResult>(result: T, rates: Rates): { result: T; count: number; skipped: number } {
  const data = emptyData()
  for (const c of result.changes) (data[c.kind] as Map<string, unknown>).set(c.id, { id: c.id, ...c.patch })
  const { changes, skipped } = readNotes(data, rates), patches = new Map(changes.map(c => [`${c.kind}|${c.id}`, c.patch])), shift = new Map<string, number>()
  for (const c of changes) if (c.kind === 'tx' && c.patch.amount !== undefined) { const t = data.tx.get(c.id)!, name = data.account.get(t.accountId)!.name; shift.set(name, (shift.get(name) ?? 0) + (c.patch.amount as number) - t.amount) }
  return { count: changes.length, skipped, result: { ...result, balances: result.balances.map(b => ({ ...b, amount: b.amount + (shift.get(b.name) ?? 0) })), changes: result.changes.map(c => { const p = patches.get(`${c.kind}|${c.id}`); return p ? { ...c, patch: { ...c.patch, ...p } } : c }) } }
}
