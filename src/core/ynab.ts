// Migration from a YNAB export: register file with all transactions, plan file with assigned amounts.
import { CurrencyChange, changeCurrency } from './currency'
import { Rates } from './fx'
import { guessDateOrder, guessDelimiter, matchRows, parseCsv, parseDate, Write } from './import'
import { MONTHS, addDays, dayNumber } from './dates'
import { parseAmount } from './money'
import { bankName, similarPayee } from './payee'
import { memoTags } from './tags'
import { Account, AccountKind, Data, INCOME, Tx, emptyData, live } from './types'

export const isRegister = (text: string) => { const h = parseCsv(text.slice(0, 2000), guessDelimiter(text.slice(0, 2000)))[0] ?? []; return ['Account', 'Payee', 'Outflow', 'Inflow'].every(k => h.includes(k)) }
export const isPlan = (text: string) => { const h = parseCsv(text.slice(0, 2000), guessDelimiter(text.slice(0, 2000)))[0] ?? []; return h.includes('Month') && (h.includes('Assigned') || h.includes('Budgeted')) }
const table = (text: string) => { const [head = [], ...rows] = parseCsv(text, guessDelimiter(text.slice(0, 2000))); return rows.map(r => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])) as Record<string, string>) }
// Reads "Dec 2026" and "2026-12-01"
const month = (t: string) => { const w = MONTHS.findIndex(m => t.toLowerCase().startsWith(m.toLowerCase())) + 1, y = t.match(/\d{4}/)?.[0]; return w && y ? `${y}-${String(w).padStart(2, '0')}` : /^\d{4}-\d{2}/.test(t) ? t.slice(0, 7) : null }

// Type and currency of an account, chosen before the import
export interface YnabAccount { kind: AccountKind; currency: string }
export interface YnabResult { changes: Write[]; balances: ({ name: string; amount: number } & YnabAccount)[]; transactions: number; categories: number; groups: number; assignments: number; first: string; last: string; failed: number; openTransfers: number }
export function readYnab(register: string, plan: string | null, currency: string, newId: () => string, newTxId: (d: string) => string, chosen: Record<string, Partial<YnabAccount>> = {}): YnabResult {
  const rows = table(register), planRows = plan ? table(plan) : [], order = guessDateOrder(rows.map(r => r.Date ?? '')), changes: Write[] = []
  const accounts = new Map<string, { id: string; sum: number; categorized: boolean }>(), groups = new Map<string, { id: string; count: number }>(), cats = new Map<string, string>()
  // YNAB keeps a payment category with the name of each credit card
  const cards = new Set(planRows.filter(r => /^credit card payments$/i.test(r['Category Group'] ?? '')).map(r => r.Category))
  const category = (g: string, c: string): string | null => {
    if (!c && !g) return null
    if (/^inflow/i.test(g) || /ready to assign|to be budgeted/i.test(c)) return INCOME
    if (/^credit card payments$/i.test(g)) return null
    const hidden = /^hidden categories$/i.test(g)
    if (!groups.has(g)) { const id = newId(); groups.set(g, { id, count: 0 }); changes.push({ kind: 'group', id, patch: { name: g, sort: groups.size, hidden } }) }
    const k = `${g}\u0000${c}`, group = groups.get(g)!
    if (!cats.has(k)) { const id = newId(); cats.set(k, id); changes.push({ kind: 'category', id, patch: { name: c, groupId: group.id, sort: group.count++, target: null, hidden } }) }
    return cats.get(k)!
  }
  // The plan lists categories in display order, so it is read first
  for (const r of planRows) {
    const m = month(r.Month ?? ''), amount = parseAmount(r.Assigned ?? r.Budgeted ?? '', currency), id = category(r['Category Group'] ?? '', r.Category ?? '')
    if (m && amount && id && id !== INCOME) changes.push({ kind: 'assign', id: `${m}:${id}`, patch: { amount, currency } })
  }
  const open = new Map<string, { id: string; day: number; patch: Record<string, unknown> }[]>()
  let failed = 0, transactions = 0, first = '', last = ''
  for (const r of rows) {
    const date = parseDate(r.Date ?? '', order), unit = chosen[r.Account]?.currency ?? currency, inflow = parseAmount(r.Inflow ?? '', unit), outflow = parseAmount(r.Outflow ?? '', unit)
    if (!date || (inflow === null && outflow === null)) { failed++; continue }
    if (!accounts.has(r.Account)) accounts.set(r.Account, { id: newId(), sum: 0, categorized: false })
    const a = accounts.get(r.Account)!, amount = (inflow ?? 0) - (outflow ?? 0), categoryId = category(r['Category Group'] ?? '', r.Category ?? ''), id = newTxId(date), note = memoTags(r.Memo ?? ''), to = r.Payee?.match(/^Transfer : (.+)$/)?.[1]
    a.sum += amount
    if (!first || date < first) first = date
    if (date > last) last = date
    if (categoryId) a.categorized = true
    const patch: Record<string, unknown> = { accountId: a.id, date, amount, payee: r.Payee ?? '', memo: note.memo, ...(note.tags.length ? { tags: note.tags } : {}), categoryId, ...(r.Payee === 'Starting Balance' ? { starting: true } : {}) }
    if (to) {
      // The counterpart has the opposite amount in the other account, at most five days apart
      const other = open.get(`${to}\u0000${r.Account}\u0000${-amount}`)?.filter(x => Math.abs(x.day - dayNumber(date)) <= 5).sort((x, y) => Math.abs(x.day - dayNumber(date)) - Math.abs(y.day - dayNumber(date)))[0]
      if (other) {
        const list = open.get(`${to}\u0000${r.Account}\u0000${-amount}`)!
        list.splice(list.indexOf(other), 1)
        Object.assign(patch, { transferId: other.id, payee: '' }); Object.assign(other.patch, { transferId: id, payee: '' })
      } else { const k = `${r.Account}\u0000${to}\u0000${amount}`; open.set(k, [...(open.get(k) ?? []), { id, day: dayNumber(date), patch }]) }
    }
    changes.push({ kind: 'tx', id, patch }); transactions++
  }
  // Accounts in which no transaction ever had a category are tracking accounts in YNAB
  const balances = [...accounts].map(([name, a]) => ({ name, amount: a.sum, kind: chosen[name]?.kind ?? (cards.has(name) ? 'credit' as const : a.categorized ? 'cash' as const : 'tracking' as const), currency: chosen[name]?.currency ?? currency }))
  balances.forEach((b, sort) => changes.push({ kind: 'account', id: accounts.get(b.name)!.id, patch: { name: b.name, currency: b.currency, kind: b.kind, sort } }))
  return { changes, balances, transactions, categories: cats.size, groups: groups.size, assignments: changes.filter(c => c.kind === 'assign').length, first, last, failed, openTransfers: [...open.values()].flat().length }
}

// Moves accounts into another currency before the import. The result then looks as if YNAB had delivered it that way.
export function convertResult<T extends YnabResult>(result: T, currency: string, wanted: Record<string, { currency: string; how: CurrencyChange }>, rates: Rates): T {
  const data = emptyData()
  data.settings.set('main', { id: 'main', currency })
  for (const c of result.changes) (data[c.kind] as Map<string, unknown>).set(c.id, { id: c.id, ...c.patch })
  const patches = new Map<string, Record<string, unknown>>(), balances = result.balances.map(b => {
    const w = wanted[b.name], a = w && live(data.account).find(x => x.name === b.name)
    if (!a || w.currency === a.currency) return b
    const r = changeCurrency(data, a.id, w.currency, w.how, rates)
    for (const c of r.changes) patches.set(`${c.kind}|${c.id}`, { ...patches.get(`${c.kind}|${c.id}`), ...c.patch })
    return { ...b, currency: w.currency, amount: r.balance }
  })
  return { ...result, balances, changes: result.changes.map(c => { const p = patches.get(`${c.kind}|${c.id}`); return p ? { ...c, patch: { ...c.patch, ...p } } : c }) }
}

// Bank entries of the current budget that a migration takes over
const fromBank = (data: Data, accountId: string) => [...data.tx.values()].filter(t => t.accountId === accountId && !!t.importKey)
export const bankAccounts = (data: Data) => live(data.account).filter(a => a.bankId || fromBank(data, a.id).some(t => !t.deleted))
export interface Kept { changes: Write[]; merged: number; added: number }
// Joins the migrated history with the bank entries that exist already. links assigns YNAB account names to accounts of the current budget.
// The changes belong after the removal of the current data.
export function keepBank(result: YnabResult, data: Data, links: Record<string, string>): Kept {
  const changes: Write[] = [], fresh = new Map(result.changes.filter(c => c.kind === 'tx').map(c => [c.id, { id: c.id, ...c.patch } as Tx])), moved = new Map<string, Tx>()
  // Categories and groups are compared by name
  const names = new Map(result.changes.filter(c => c.kind === 'category').map(c => [String(c.patch.name).toLowerCase(), c.id])), category = (id: string | null | undefined) => (!id || id === INCOME ? id ?? null : names.get(data.category.get(id)?.name.toLowerCase() ?? '') ?? null)
  let merged = 0
  for (const c of result.changes) {
    const old = c.kind === 'account' ? data.account.get(links[String(c.patch.name)]) : undefined
    if (!old || old.currency !== c.patch.currency) continue
    const account = { id: c.id, ...c.patch } as Account, own = [...fresh.values()].filter(t => t.accountId === c.id), start = own.filter(t => t.starting).reduce((d, t) => (t.date > d ? t.date : d), ''), bank = fromBank(data, old.id)
    // The starting balance of YNAB contains everything up to its date
    const open = bank.filter(t => !t.deleted && t.date > start), view: Data = { ...data, tx: fresh, rule: new Map() }
    const rows = matchRows(open.map(t => ({ date: t.date, amount: t.amount, payee: bankName(t), memo: '', bankId: t.id })), account, view)
    rows.forEach((r, i) => {
      const t = open[i]
      if (r.state === 'match') { merged++; changes.push({ kind: 'tx', id: r.txId!, patch: { importKey: t.importKey, imported: bankName(t), date: t.date } }) }
      else moved.set(t.id, { ...t, accountId: c.id })
    })
    // Deleted entries stay known, so the next delivery does not bring them back
    for (const t of bank) if (t.deleted || t.date <= start) changes.push({ kind: 'tx', id: t.id, patch: { accountId: c.id, deleted: true } })
    changes.push({ kind: 'account', id: c.id, patch: { bankId: old.bankId ?? null, bankSince: old.bankSince && start >= old.bankSince ? addDays(start, 1) : old.bankSince ?? null, csv: old.csv ?? null } })
  }
  for (const t of moved.values()) {
    const pair = !!t.transferId && moved.has(t.transferId), categoryId = pair ? null : category(t.categoryId), splits = t.splits?.map(p => ({ ...p, categoryId: category(p.categoryId) })) ?? null
    changes.push({ kind: 'tx', id: t.id, patch: { deleted: false, accountId: t.accountId, categoryId, splits, transferId: pair ? t.transferId : null, payee: pair ? '' : t.payee || bankName(t), review: !!t.review || (!pair && !splits && !categoryId) } })
  }
  // Renaming rules stay. Their categories are assigned by name.
  for (const r of live(data.rule)) { const categoryId = category(r.categoryId); changes.push({ kind: 'rule', id: r.id, patch: r.payee || categoryId ? { categoryId } : { deleted: true } }) }
  return { changes, merged, added: moved.size }
}
// Assignment proposed for the page: same name, otherwise the account with the most equal amounts within a week
export function guessLinks(result: YnabResult, data: Data): Record<string, string> {
  const out: Record<string, string> = {}, used = new Set<string>(), ids = new Map(result.changes.filter(c => c.kind === 'account').map(c => [String(c.patch.name), c.id])), amounts = new Map<string, number[]>()
  for (const c of result.changes) if (c.kind === 'tx') { const k = `${c.patch.accountId}|${c.patch.amount}`, l = amounts.get(k), day = dayNumber(String(c.patch.date)); if (l) l.push(day); else amounts.set(k, [day]) }
  const pairs = bankAccounts(data).flatMap(a => result.balances.filter(b => b.currency === a.currency).map(b => ({ a, b, score: (similarPayee(a.name, b.name) ? 5 : 0) + fromBank(data, a.id).filter(t => !t.deleted && amounts.get(`${ids.get(b.name)}|${t.amount}`)?.some(day => Math.abs(day - dayNumber(t.date)) <= 7)).length }))).filter(p => p.score > 1).sort((x, y) => y.score - x.score)
  for (const p of pairs) if (!out[p.b.name] && !used.has(p.a.id)) { out[p.b.name] = p.a.id; used.add(p.a.id) }
  return out
}
