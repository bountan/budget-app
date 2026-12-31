// Migration from a YNAB export: register file with all transactions, plan file with assigned amounts.
import { guessDateOrder, guessDelimiter, parseCsv, parseDate, Write } from './import'
import { MONTHS, dayNumber } from './dates'
import { parseAmount } from './money'
import { INCOME } from './types'

export const isRegister = (text: string) => { const h = parseCsv(text.slice(0, 2000), guessDelimiter(text.slice(0, 2000)))[0] ?? []; return ['Account', 'Payee', 'Outflow', 'Inflow'].every(k => h.includes(k)) }
export const isPlan = (text: string) => { const h = parseCsv(text.slice(0, 2000), guessDelimiter(text.slice(0, 2000)))[0] ?? []; return h.includes('Month') && (h.includes('Assigned') || h.includes('Budgeted')) }
const table = (text: string) => { const [head = [], ...rows] = parseCsv(text, guessDelimiter(text.slice(0, 2000))); return rows.map(r => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])) as Record<string, string>) }
// Reads "Dec 2026" and "2026-12-01"
const month = (t: string) => { const w = MONTHS.findIndex(m => t.toLowerCase().startsWith(m.toLowerCase())) + 1, y = t.match(/\d{4}/)?.[0]; return w && y ? `${y}-${String(w).padStart(2, '0')}` : /^\d{4}-\d{2}/.test(t) ? t.slice(0, 7) : null }

export interface YnabResult { changes: Write[]; balances: { name: string; amount: number }[]; transactions: number; categories: number; failed: number; openTransfers: number }
export function readYnab(register: string, plan: string | null, currency: string, newId: () => string, newTxId: (d: string) => string): YnabResult {
  const rows = table(register), planRows = plan ? table(plan) : [], order = guessDateOrder(rows.map(r => r.Date ?? '')), changes: Write[] = []
  const accounts = new Map<string, { id: string; sum: number; categorized: boolean }>(), groups = new Map<string, { id: string; count: number }>(), cats = new Map<string, string>()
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
  let failed = 0, transactions = 0
  for (const r of rows) {
    const date = parseDate(r.Date ?? '', order), inflow = parseAmount(r.Inflow ?? '', currency), outflow = parseAmount(r.Outflow ?? '', currency)
    if (!date || (inflow === null && outflow === null)) { failed++; continue }
    if (!accounts.has(r.Account)) accounts.set(r.Account, { id: newId(), sum: 0, categorized: false })
    const a = accounts.get(r.Account)!, amount = (inflow ?? 0) - (outflow ?? 0), categoryId = category(r['Category Group'] ?? '', r.Category ?? ''), id = newTxId(date), to = r.Payee?.match(/^Transfer : (.+)$/)?.[1]
    a.sum += amount
    if (categoryId) a.categorized = true
    const patch: Record<string, unknown> = { accountId: a.id, date, amount, payee: r.Payee ?? '', memo: r.Memo ?? '', categoryId, cleared: /^(cleared|reconciled)$/i.test(r.Cleared ?? ''), ...(r.Payee === 'Starting Balance' ? { starting: true } : {}) }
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
  ;[...accounts].forEach(([name, a], sort) => changes.push({ kind: 'account', id: a.id, patch: { name, currency, kind: a.categorized ? 'cash' : 'tracking', sort } }))
  return { changes, balances: [...accounts].map(([name, a]) => ({ name, amount: a.sum })), transactions, categories: cats.size, failed, openTransfers: [...open.values()].flat().length }
}
