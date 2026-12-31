// Transactions as a CSV table.
import { convert } from './budget'
import { digits } from './money'
import { Rates } from './fx'
import { Data, INCOME, Tx } from './types'

// local: semicolon and decimal comma as in Danish and German Excel. plain: comma and decimal point.
export type CsvStyle = 'local' | 'plain'
const HEAD = ['Date', 'Account', 'Payee', 'Category group', 'Category', 'Memo', 'Amount', 'Currency', 'Original amount', 'Original currency', 'Amount in budget currency', 'Budget currency', 'Transfer account', 'Tags']

export function toCsv(data: Data, rates: Rates, txs: Tx[], style: CsvStyle): string {
  const base = data.settings.get('main')?.currency ?? 'DKK', sep = style === 'local' ? ';' : ','
  const number = (minor: number, c: string) => { const t = (minor / 10 ** digits(c)).toFixed(digits(c)); return style === 'local' ? t.replace('.', ',') : t }
  // A leading apostrophe keeps spreadsheet programs from running text as a formula
  const text = (v: string) => { const t = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v; return /["\n\r;,]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t }
  const rows = [...txs].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id < b.id ? -1 : 1)).flatMap(t => {
    const a = data.account.get(t.accountId)!, other = t.transferId ? data.tx.get(t.transferId) : undefined, target = other && !other.deleted ? data.account.get(other.accountId)?.name ?? '' : ''
    const parts = t.splits?.length ? t.splits : [{ categoryId: t.categoryId, amount: t.amount, memo: '' }]
    let used = 0
    return parts.map((p, i) => {
      const c = p.categoryId && p.categoryId !== INCOME ? data.category.get(p.categoryId) : undefined, last = i === parts.length - 1
      const original = t.origCurrency && t.origAmount != null ? (last ? t.origAmount - used : Math.round(t.origAmount * p.amount / (t.amount || 1))) : null
      used += original ?? 0
      const known = a.currency === base || rates.rate(a.currency, base, t.date) !== null
      return [t.date, text(a.name), text(target ? '' : t.payee), text(c ? data.group.get(c.groupId)?.name ?? '' : ''), text(p.categoryId === INCOME ? 'Ready to budget' : c?.name ?? ''), text([t.memo, p.memo].filter(Boolean).join(', ')), number(p.amount, a.currency), a.currency,
        original === null ? '' : number(original, t.origCurrency!), t.origCurrency ?? '', known ? number(convert(p.amount, a.currency, base, t.date, rates), base) : '', base, text(target), text((t.tags ?? []).join(', '))].join(sep)
    })
  })
  // The byte order mark lets Excel recognize UTF-8
  return `\ufeff${[HEAD.join(sep), ...rows].join('\r\n')}\r\n`
}
