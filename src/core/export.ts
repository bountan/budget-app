// Transactions as a table, for CSV files and for the workbook with the complete budget.
import { budgetValue } from './budget'
import { digits } from './money'
import { Rates } from './fx'
import { Data, INCOME, Tx } from './types'

// Money keeps its minor units until it is written. Dates are marked, so a workbook can store them as dates.
export type Cell = string | number | null | { minor: number; currency: string } | { date: string }
// local: semicolon and decimal comma as in Danish and German Excel. plain: comma and decimal point.
export type CsvStyle = 'local' | 'plain'
const HEAD = ['Date', 'Account', 'Payee', 'Category group', 'Category', 'Memo', 'Amount', 'Currency', 'Original amount', 'Original currency', 'Amount in budget currency', 'Budget currency', 'Transfer account', 'Tags', 'Rate currency', 'Exchange rate', 'Rate source', 'Transaction']

const NONE = new Rates()
// Rate between the budget currency and the foreign currency of an entry: a published rate, or the relation of two stored amounts
function rateOf(t: Tx, account: string, base: string, value: number, rates: Rates): [string, number, string] | null {
  const relation = (minor: number, c: string): [string, number, string] | null => (minor ? [c, Number(Math.abs(value / 10 ** digits(base) / (minor / 10 ** digits(c))).toPrecision(8)), 'Stored amounts'] : null)
  if (account === base) return t.origCurrency && t.origCurrency !== base && t.origAmount ? relation(t.origAmount, t.origCurrency) : null
  const stored = budgetValue(t, account, base, NONE) !== 0, r = rates.rate(account, base, t.date)
  if (stored) return relation(t.amount, account)
  // The older of two publications determines the day
  return r === null ? null : [account, Number(r.toPrecision(10)), `ECB ${[rates.day(account, t.date), rates.day(base, t.date)].filter(x => x !== null).sort()[0]}`]
}

export function txTable(data: Data, rates: Rates, txs: Tx[]): Cell[][] {
  const base = data.settings.get('main')?.currency ?? 'DKK'
  return [HEAD, ...[...txs].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id < b.id ? -1 : 1)).flatMap(t => {
    const a = data.account.get(t.accountId)!, other = t.transferId ? data.tx.get(t.transferId) : undefined, target = other && !other.deleted ? data.account.get(other.accountId)?.name ?? '' : ''
    const parts = t.splits?.length ? t.splits : [{ categoryId: t.categoryId, amount: t.amount, memo: '' }]
    // The same value as in the budget. Without a rate it stays empty.
    const missing = new Set<string>(), total = budgetValue(t, a.currency, base, rates, missing), rate = missing.size ? null : rateOf(t, a.currency, base, total, rates)
    let used = 0, spent = 0
    return parts.map((p, i): Cell[] => {
      const c = p.categoryId && p.categoryId !== INCOME ? data.category.get(p.categoryId) : undefined, last = i === parts.length - 1
      const original = t.origCurrency && t.origAmount != null ? (last ? t.origAmount - used : Math.round(t.origAmount * p.amount / (t.amount || 1))) : null, value = last ? total - spent : t.amount ? Math.round(total * p.amount / t.amount) : 0
      used += original ?? 0; spent += value
      return [{ date: t.date }, a.name, target ? '' : t.payee, c ? data.group.get(c.groupId)?.name ?? '' : '', p.categoryId === INCOME ? 'Ready to budget' : c?.name ?? '', [t.memo, p.memo].filter(Boolean).join(', '), { minor: p.amount, currency: a.currency }, a.currency,
        original === null ? '' : { minor: original, currency: t.origCurrency! }, t.origCurrency ?? '', missing.size ? '' : { minor: value, currency: base }, base, target, (t.tags ?? []).join(', '), ...(rate ?? ['', '', '']), t.id]
    })
  })]
}

export function toCsv(data: Data, rates: Rates, txs: Tx[], style: CsvStyle): string {
  const sep = style === 'local' ? ';' : ',', number = (t: string) => (style === 'local' ? t.replace('.', ',') : t)
  // A leading apostrophe keeps spreadsheet programs from running text as a formula
  const text = (v: string) => { const t = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v; return /["\n\r;,]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t }
  const cell = (c: Cell) => (c === null ? '' : typeof c === 'string' ? text(c) : typeof c === 'number' ? number(String(c)) : 'date' in c ? c.date : number((c.minor / 10 ** digits(c.currency)).toFixed(digits(c.currency))))
  // The byte order mark lets Excel recognize UTF-8
  return `\ufeff${txTable(data, rates, txs).map(r => r.map(cell).join(sep)).join('\r\n')}\r\n`
}
