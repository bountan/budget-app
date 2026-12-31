// In-memory state with change notification. Persistence and sync attach through onWrite.
import { Budget, computeBudget } from '../core/budget'
import { today } from '../core/dates'
import { RateSeries, Rates } from '../core/fx'
import { renameChanges } from '../core/payee'
import { addTag } from '../core/tags'
import { Data, INCOME, Kind, Tx, emptyData, live } from '../core/types'

export interface Change { kind: Kind; id: string; patch: Record<string, unknown>; at?: string; after?: boolean }

export class Store {
  data: Data = emptyData()
  rates = new Rates()
  version = 0
  preview = false
  // Called with every local change
  onWrite: (changes: Change[]) => void = () => {}
  private listeners = new Set<() => void>()
  private cache: { key: string; budget: Budget } | null = null

  subscribe = (f: () => void) => { this.listeners.add(f); return () => { this.listeners.delete(f) } }
  notify() { this.version++; this.refresh() }
  // Redraws without a change of the data, so the budget is not calculated again
  tick = 0
  refresh() { this.tick++; this.listeners.forEach(f => f()) }
  setRates(series: RateSeries) { this.rates = new Rates(series); this.notify() }

  // Applies changes and returns the changes that restore the previous state
  write(changes: Change[]): Change[] {
    const undo = this.apply(changes)
    this.past = [...this.past.slice(-99), undo]; this.future = []
    this.notify()
    return undo
  }
  // Automatic entries, which are not part of the undo history
  enter(changes: Change[]) { this.apply(changes); this.notify() }
  past: Change[][] = []
  future: Change[][] = []
  undo() { const c = this.past.pop(); if (c) { this.future.push(this.apply(c)); this.notify() } }
  redo() { const c = this.future.pop(); if (c) { this.past.push(this.apply(c)); this.notify() } }

  private apply(changes: Change[]): Change[] {
    const undo: Change[] = []
    for (const { kind, id, patch } of changes) {
      const map = this.data[kind] as Map<string, any>, old = map.get(id)
      undo.unshift({ kind, id, patch: old ? Object.fromEntries(Object.keys(patch).map(k => [k, old[k] ?? null])) : { deleted: true } })
      map.set(id, { ...(old ?? { id }), ...patch })
    }
    this.onWrite(changes)
    return undo
  }

  budget(through?: string): Budget {
    const now = today(), key = `${this.version}|${through ?? ''}|${now}`
    if (this.cache?.key !== key) this.cache = { key, budget: computeBudget(this.data, this.rates, now, through) }
    return this.cache!.budget
  }
}
export const store = new Store()

export const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(9)), b => b.toString(36).padStart(2, '0')).join('')
// The month prefix assigns a transaction permanently to one sync file, also when its date changes later
export const newTxId = (date: string) => `${date.slice(0, 7)}-${newId()}`
export const setAssigned = (month: string, categoryId: string, amount: number, currency: string): Change =>
  ({ kind: 'assign', id: `${month}:${categoryId}`, patch: { amount, currency, deleted: false } })
// Deletes a transaction together with its transfer counterpart
export const deleteTx = (data: Data, t: Tx): Change[] =>
  [t.id, ...(t.transferId && data.tx.has(t.transferId) ? [t.transferId] : [])].map(id => ({ kind: 'tx' as const, id, patch: { deleted: true } }))
export const isTransfer = (data: Data, t: Tx) => !!t.transferId && !!data.tx.get(t.transferId) && !data.tx.get(t.transferId)!.deleted
// Most recent category used for a payee
export const lastCategory = (data: Data, payee: string): string | null => {
  const p = payee.trim().toLowerCase()
  let best: Tx | null = null
  if (p) for (const t of live(data.tx)) if (t.categoryId && !t.starting && t.payee.trim().toLowerCase() === p && (!best || t.date > best.date)) best = t
  return best?.categoryId ?? null
}

// Changes for several transactions at once. Entries to which the change does not apply are counted as skipped.
export interface Bulk { changes: Change[]; skipped: number }
const bulk = (list: Tx[], step: (t: Tx) => Record<string, unknown> | null): Bulk => { const changes = list.flatMap(t => { const patch = step(t); return patch ? [{ kind: 'tx' as const, id: t.id, patch }] : [] }); return { changes, skipped: list.length - changes.length } }
// Tracking accounts and transfers between budget accounts have no category
export const takesCategory = (data: Data, t: Tx) => data.account.get(t.accountId)?.kind !== 'tracking' && (!isTransfer(data, t) || data.account.get(data.tx.get(t.transferId!)!.accountId)?.kind === 'tracking')
export const bulkCategory = (data: Data, list: Tx[], categoryId: string) => bulk(list, t => (takesCategory(data, t) ? { categoryId, splits: null, review: false } : null))
// Amounts are not converted, so only accounts with the same currency are possible
export const bulkAccount = (data: Data, list: Tx[], accountId: string) => {
  const to = data.account.get(accountId)!
  return bulk(list, t => (t.accountId === accountId || data.account.get(t.accountId)?.currency !== to.currency || isTransfer(data, t) ? null : { accountId, ...(to.kind === 'tracking' ? { categoryId: null, splits: null } : {}) }))
}
// Renaming of bank entries adds a rule for each bank name
export const bulkPayee = (data: Data, list: Tx[], payee: string): Bulk => {
  const b = bulk(list, t => (isTransfer(data, t) || t.payee === payee ? null : { payee })), rules = new Map(list.flatMap(t => renameChanges(data, t, payee).filter(c => c.kind === 'rule')).map(c => [c.id, c]))
  return { ...b, changes: [...b.changes, ...(b.changes.length ? rules.values() : [])] }
}
export const bulkTags = (list: Tx[], add: string[], remove: string[], known: string[]) => bulk(list, t => { const old = t.tags ?? [], tags = add.reduce((l, x) => addTag(l, x, known), old.filter(x => !remove.some(y => y.toLowerCase() === x.toLowerCase()))); return tags.join() === old.join() ? null : { tags } })
export const bulkApprove = (list: Tx[]) => bulk(list, t => (t.review ? { review: false, ...(t.matched ? { matched: null } : {}) } : null))
export const bulkDelete = (data: Data, list: Tx[]): Bulk => ({ changes: [...new Map(list.flatMap(t => deleteTx(data, t)).map(c => [c.id, c])).values()], skipped: 0 })
export const setMonthNote = (month: string, note: string): Change => ({ kind: 'settings', id: `note:${month}`, patch: { note } })
export const monthNote = (data: Data, month: string) => data.settings.get(`note:${month}`)?.note ?? ''
// Deletes an account with its transactions and plans. Transfers stay in the other account as ordinary entries.
export function deleteAccount(data: Data, id: string): { changes: Change[]; transactions: number; transfers: number } {
  const a = data.account.get(id)!, own = live(data.tx).filter(t => t.accountId === id), mates = own.filter(t => isTransfer(data, t)).map(t => data.tx.get(t.transferId!)!).filter(t => t.accountId !== id && data.account.get(t.accountId) && !data.account.get(t.accountId)!.deleted)
  return { transactions: own.length, transfers: mates.length, changes: [
    { kind: 'account', id, patch: { deleted: true, bankId: null, bankSince: null } }, ...own.map(t => ({ kind: 'tx' as const, id: t.id, patch: { deleted: true } })),
    // Transfers between budget accounts have no category. Their amounts go to the money that is ready to budget.
    ...mates.map(t => ({ kind: 'tx' as const, id: t.id, patch: { transferId: null, payee: `Transfer ${t.amount < 0 ? 'to' : 'from'} ${a.name}`, ...(data.account.get(t.accountId)!.kind === 'tracking' || t.categoryId || t.splits?.length ? {} : { categoryId: INCOME }) } })),
    ...live(data.schedule).filter(x => x.accountId === id || x.toAccountId === id).map(x => ({ kind: 'schedule' as const, id: x.id, patch: { deleted: true } })) ] }
}
