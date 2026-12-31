// Transactions delivered by the bank connection.
import { addDays, dayNumber, isDate, monthOf, today } from './dates'
import { ImportRow, MatchedRow, importChanges, importedMemo, matchRows } from './import'
import { digits } from './money'
import { cleanPayee, foreignAmount, payeeCore, ruleId } from './payee'
import { Account, Data, Tx, live } from './types'

export interface BankTx { ref: string | null; amount: string; currency: string; side: 'CRDT' | 'DBIT' | null; date: string | null; name: string; text: string[] }
// Id is stable across renewed approvals. Digits are the last four of the account number.
export interface BankAccount { id: string; name: string; digits: string; currency: string; balance: string | null; transactions: BankTx[] }
export interface BankData { at: string; accounts: BankAccount[] }

const minor = (amount: string, currency: string) => (amount?.trim() && Number.isFinite(Number(amount)) ? Math.round(Number(amount) * 10 ** digits(currency)) || 0 : null)
export const bankBalance = (a: BankAccount) => (a.balance === null ? null : minor(a.balance, a.currency))
export function bankRows(a: BankAccount, currency: string, since: string): ImportRow[] {
  // A reference that occurs repeatedly does not identify a transaction
  const count = new Map<string, number>()
  for (const t of a.transactions) if (t.ref) count.set(t.ref, (count.get(t.ref) ?? 0) + 1)
  return a.transactions.flatMap(t => {
    const v = minor(t.amount, currency)
    if (v === null || !t.date || !isDate(t.date) || t.date < since || (t.currency && t.currency !== currency)) return []
    const text = t.text.map(x => x.replace(/\s+/g, ' ').trim()).filter(Boolean), payee = t.name.trim() || text[0] || '', memo = [...new Set(text)].filter(x => x !== payee).join(', ')
    return [{ date: t.date, amount: t.side === 'DBIT' ? -Math.abs(v) : t.side === 'CRDT' ? Math.abs(v) : v, payee, memo, bankId: t.ref && count.get(t.ref) === 1 ? t.ref : undefined }]
  })
}
// Short id derived from text, equal on every device
const digest = (t: string) => {
  let a = 0xdeadbeef, b = 0x41c6ce57
  for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677) }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return (b >>> 0).toString(16).padStart(8, '0') + (a >>> 0).toString(16).padStart(8, '0')
}
// Automatic writes carry a date and a step, so that every manual edit takes precedence. Corrections with after follow directly on the present value.
export interface BankWrite { kind: 'tx' | 'rule'; id: string; patch: Record<string, unknown>; auto?: string; step?: number; after?: boolean }
// Changes for all assigned accounts. New entries get the same id on every device, so simultaneous imports do not double them.
export function bankChanges(data: Data, bank: BankData): BankWrite[] {
  const fresh: { a: Account; r: MatchedRow; id: string }[] = []
  const out = live(data.account).filter(a => a.bankId && a.bankSince).flatMap((a: Account) => {
    const source = bank.accounts.find(x => x.id === a.bankId)
    if (!source || (source.currency && source.currency !== a.currency)) return []
    const rows = matchRows(bankRows(source, a.currency, a.bankSince!), a, data)
    // A bank that changes its references delivers known entries under new ones. Their former references are then missing in the period.
    const keys = new Set(rows.map(r => r.key)), first = rows.reduce((d, r) => (r.date < d ? r.date : d), '9'), left = [...data.tx.values()].filter(t => t.accountId === a.id && t.importKey?.startsWith('id:') && t.id.includes('-bank-') && !keys.has(t.importKey) && t.date >= first)
    for (const r of rows) {
      if (r.state !== 'new') continue
      const i = r.bankId ? left.findIndex(t => t.amount === r.amount && Math.abs(dayNumber(t.date) - dayNumber(r.date)) <= 3) : -1, id = `${monthOf(r.date)}-bank-${digest(`${a.id}|${r.key}`)}`
      if (i >= 0) left.splice(i, 1); else if (!data.tx.has(id)) fresh.push({ a, r, id })
    }
    const completed = importChanges(rows.filter(r => r.state === 'match'), a, data, () => '', false).flatMap((w): BankWrite[] => { const old = data.tx.get(w.id) as unknown as Record<string, unknown>, patch = Object.fromEntries(Object.entries(w.patch).filter(([k, v]) => old[k] !== v)); return Object.keys(patch).length ? [{ kind: 'tx', id: w.id, patch }] : [] })
    // Entries from before the short names: the bank name is added, and unchanged ones receive the short name
    const older = rows.filter(r => r.state === 'known').flatMap((r): BankWrite[] => {
      const t = data.tx.get(r.txId!)!, raw = r.payee.replace(/\s+/g, ' ').trim(), imported = cleanPayee(r.payee, r.memo), core = payeeCore(r.payee, r.memo), auto = { auto: r.date, step: 1 }
      if (t.deleted) return []
      // Texts from earlier versions: a memo that only repeats the payee, and names with receipt numbers
      const memo = t.memo && (t.memo === r.memo || t.memo === raw) && !importedMemo(r) ? { memo: '' } : {}
      if (t.imported !== undefined) {
        const name = t.imported === imported ? {} : { imported, ...(t.payee === t.imported ? { payee: t.review ? r.name : imported } : {}) }, patch = { ...memo, ...name }, own = t.payee && t.payee !== t.imported && t.imported !== imported && !t.transferId && t.id.includes('-bank-') && core && !data.rule.has(ruleId(core))
        return [...(Object.keys(patch).length ? [{ kind: 'tx' as const, id: t.id, patch, after: true }] : []), ...(own ? [{ kind: 'rule' as const, id: ruleId(core), patch: { contains: core, exact: true, from: imported, payee: t.payee, sort: 0 }, ...auto }] : [])]
      }
      if (t.review && t.payee === raw) return [{ kind: 'tx', id: t.id, patch: { imported, payee: r.name, ...(t.memo ? memo : { memo: importedMemo(r) }), ...(t.categoryId || t.splits?.length || !r.categoryId || a.kind === 'tracking' ? {} : { categoryId: r.categoryId }), ...(t.origCurrency ? {} : foreignAmount(r.payee, r.amount, a.currency)) }, ...auto }]
      // A name that was changed by hand becomes a renaming rule
      const renamed = t.id.includes('-bank-') && t.payee && t.payee !== raw && t.payee !== imported && !t.transferId && core && !data.rule.has(ruleId(core))
      return [{ kind: 'tx', id: t.id, patch: { imported }, ...auto }, ...(Object.keys(memo).length ? [{ kind: 'tx' as const, id: t.id, patch: memo, after: true }] : []), ...(renamed ? [{ kind: 'rule' as const, id: ruleId(core), patch: { contains: core, exact: true, from: imported, payee: t.payee, sort: 0 }, ...auto }] : [])]
    })
    // Another device may have completed a manual entry while this one created a new entry for the same row
    const seen = new Map<string, string[]>()
    for (const t of live(data.tx)) if (t.accountId === a.id && t.importKey) seen.set(t.importKey, [...(seen.get(t.importKey) ?? []), t.id])
    const doubled = [...seen.values()].filter(l => l.length > 1 && l.some(id => !id.includes('-bank-'))).flatMap(l => l.filter(id => id.includes('-bank-') && data.tx.get(id)!.review)).map((id): BankWrite => ({ kind: 'tx', id, patch: { deleted: true } }))
    return [...completed, ...older, ...doubled]
  })
  // Opposite amounts of the same day in two budget accounts are the two sides of a transfer, if there is only one candidate each
  const other = (x: typeof fresh[number]) => { const l = fresh.filter(y => y.a.id !== x.a.id && y.a.currency === x.a.currency && y.a.kind !== 'tracking' && x.a.kind !== 'tracking' && y.r.amount === -x.r.amount && y.r.date === x.r.date); return l.length === 1 ? l[0] : null }
  for (const x of fresh) {
    const pair = other(x), twin = pair && other(pair) === x ? pair : null, [w] = importChanges([x.r], x.a, data, () => x.id, false)
    out.push({ kind: 'tx', id: x.id, patch: { ...w.patch, ...(twin ? { transferId: twin.id, categoryId: null, payee: '' } : {}) }, auto: x.r.date })
  }
  return out
}
// First day to import: entries before it exist already. Overlapping entries are recognized.
export function suggestSince(data: Data, accountId: string): string {
  const own = live(data.tx).filter(t => t.accountId === accountId && t.date <= today()), last = own.reduce((d, t) => (t.date > d ? t.date : d), '')
  return !last ? addDays(today(), -30) : own.every(t => t.starting || t.date < last) ? addDays(last, 1) : last
}

// Splits a recognized entry into the entry from before and a separate one from the bank, which then waits for approval
export function separate(t: Tx): { kind: 'tx'; id: string; patch: Record<string, unknown> }[] {
  if (!t.matched) return []
  const { entry, was } = t.matched, id = `${monthOf(entry.date!)}-bank-${digest(`${t.accountId}|${entry.importKey}`)}`
  return [{ kind: 'tx', id: t.id, patch: { ...was, matched: null, apart: [...(t.apart ?? []), id] } }, { kind: 'tx', id, patch: { ...entry, deleted: false } }]
}
