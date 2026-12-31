// Complete budget as an Excel workbook (Office Open XML), one sheet per kind of data.
import { computeBudget, convert } from './budget'
import { dayNumber } from './dates'
import { Cell, txTable } from './export'
import { Rates } from './fx'
import { digits } from './money'
import { REPEAT } from './schedule'
import { AccountKind, Data, INCOME, TargetType, bySort, live } from './types'
import { makeZip } from './zip'

export interface Table { name: string; rows: Cell[][] }
const KIND: Record<AccountKind, string> = { cash: 'Budget', credit: 'Credit card', tracking: 'Tracking' }
const GOAL: Record<TargetType, string> = { bydate: 'Reach an amount', monthly: 'Set aside each month', refill: 'Refill each month', weekly: 'Set aside each week' }

export function budgetTables(data: Data, rates: Rates, now: string, name: string): Table[] {
  const b = computeBudget(data, rates, now), base = b.currency, m = (minor: number | null | undefined, currency = base): Cell => (minor == null ? '' : { minor, currency }), yes = (v: unknown) => (v ? 'yes' : ''), day = (d: string | null | undefined): Cell => (d ? { date: d } : '')
  const groups = live(data.group).sort(bySort), order = new Map(groups.map((g, i) => [g.id, i])), groupOf = (id: string) => data.group.get(id)?.name ?? '', cats = live(data.category).sort((x, y) => (order.get(x.groupId) ?? 1e6) - (order.get(y.groupId) ?? 1e6) || bySort(x, y))
  const category = (id: string | null | undefined): Cell[] => { const c = id && id !== INCOME ? data.category.get(id) : undefined; return [c ? groupOf(c.groupId) : '', id === INCOME ? 'Ready to budget' : c?.name ?? ''] }
  const accounts = live(data.account).sort(bySort), accountOf = (id: string | null | undefined) => (id ? data.account.get(id)?.name ?? '' : ''), known = new Set(accounts.map(a => a.id)), months = [...b.months.values()]
  const currencies = Object.keys(rates.series).sort(), days = [...new Set(currencies.flatMap(c => Object.keys(rates.series[c])))].sort()
  return [
    { name: 'Transactions', rows: txTable(data, rates, live(data.tx).filter(t => known.has(t.accountId))) },
    // Months in which a category is empty and unused are left out
    { name: 'Budget', rows: [['Month', 'Category group', 'Category', 'From last month', 'Budgeted', 'Activity', 'Available', 'Currency'], ...months.flatMap(x => cats.flatMap(c => { const v = x.cats.get(c.id); return v && (v.carry || v.assigned || v.activity || v.available) ? [[x.month, groupOf(c.groupId), c.name, m(v.carry), m(v.assigned), m(v.activity), m(v.available), base]] : [] }))] },
    { name: 'Months', rows: [['Month', 'Income', 'Budgeted', 'Without category', 'Overspent last month', 'Exchange differences', 'Budgeted in later months', 'Ready to budget', 'Currency', 'Note'], ...months.map(x => [x.month, m(x.income), m(x.assigned), m(x.uncategorized), m(x.overspentBefore), m(x.fx), m(x.assignedAhead), m(x.ready), base, data.settings.get(`note:${x.month}`)?.note ?? ''])] },
    { name: 'Categories', rows: [['Category group', 'Category', 'Hidden', 'Goal', 'Goal amount', 'Goal currency', 'Goal month', 'Repeats after months', 'Note'], ...cats.map(c => [groupOf(c.groupId), c.name, yes(c.hidden || data.group.get(c.groupId)?.hidden), c.target ? GOAL[c.target.type] : '', c.target ? m(c.target.amount, c.target.currency) : '', c.target?.currency ?? '', c.target?.due ?? '', c.target?.every || '', c.note ?? ''])] },
    { name: 'Accounts', rows: [['Account', 'Type', 'Currency', 'Balance', 'Balance in budget currency', 'Budget currency', 'Closed', 'Last balance check', 'Loan interest in percent', 'Loan payment', 'Loan extra payment'], ...accounts.map(a => { const v = b.balances.get(a.id) ?? 0, none = new Set<string>(), worth = convert(v, a.currency, base, now, rates, none); return [a.name, KIND[a.kind], a.currency, m(v, a.currency), none.size ? '' : m(worth), base, yes(a.closed), day(a.checked?.date), a.loan?.rate ?? '', m(a.loan?.payment, a.currency), m(a.loan?.extra, a.currency)] })] },
    { name: 'Planned', rows: [['First date', 'Repeats', 'Account', 'Payee', 'Category group', 'Category', 'Memo', 'Amount', 'Currency', 'Transfer account', 'Tags'], ...live(data.schedule).sort((x, y) => (x.start < y.start ? -1 : 1)).flatMap(x => (x.splits?.length ? x.splits : [{ categoryId: x.categoryId, amount: x.amount, memo: '' }]).map(p => { const cur = x.currency ?? data.account.get(x.accountId)?.currency ?? base; return [day(x.start), REPEAT[x.every], accountOf(x.accountId), x.payee, ...category(p.categoryId), [x.memo, p.memo].filter(Boolean).join(', '), m(p.amount, cur), cur, accountOf(x.toAccountId), (x.tags ?? []).join(', ')] }))] },
    { name: 'Payee rules', rows: [['Bank text', 'Match', 'Payee', 'Category group', 'Category'], ...live(data.rule).sort((x, y) => x.sort - y.sort).map(r => [r.from ?? r.contains, r.exact ? 'exact' : 'contains', r.payee ?? '', ...category(r.categoryId)])] },
    { name: 'Exchange rates', rows: [['Date', ...currencies.map(c => `${c} per EUR`)], ...days.map(d => [{ date: d }, ...currencies.map(c => rates.series[c][d] ?? '')])] },
    { name: 'About', rows: [['Budget', name], ['Budget currency', base], ['Saved on', { date: now }], ['Exchange rates', 'European Central Bank, units per euro'], ['Amount in budget currency', 'Amount times exchange rate, rounded. Stored amounts take precedence.']] },
  ]
}

// Styles by number: 0 text, 1 date, 2 two decimals, 3 no decimals, 4 heading
const STYLES = '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="5"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', PACKAGE = 'http://schemas.openxmlformats.org/package/2006'
// Control characters are not allowed in XML, and a cell holds at most 32767 characters
const escape = (t: string) => t.slice(0, 32767).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const column = (i: number): string => (i > 25 ? column(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + i % 26)
const show = (c: Cell) => (c === null ? '' : typeof c === 'object' ? ('date' in c ? c.date : (c.minor / 100).toFixed(2)) : String(c))

function sheet(t: Table): string {
  const list = t.name !== 'About', wide = Math.max(...t.rows.map(r => r.length)), last = `${column(wide - 1)}${t.rows.length}`
  const cell = (c: Cell, ref: string, head: boolean) => {
    if (c === null || c === '') return ''
    if (typeof c === 'string') return `<c r="${ref}" t="inlineStr"${head ? ' s="4"' : ''}><is><t xml:space="preserve">${escape(c)}</t></is></c>`
    if (typeof c === 'number') return `<c r="${ref}"><v>${c}</v></c>`
    // Day 0 is 30 December 1899
    return 'date' in c ? `<c r="${ref}" s="1"><v>${dayNumber(c.date) + 25569}</v></c>` : `<c r="${ref}" s="${digits(c.currency) ? 2 : 3}"><v>${(c.minor / 10 ** digits(c.currency)).toFixed(digits(c.currency))}</v></c>`
  }
  const widths = Array.from({ length: wide }, (_, i) => Math.min(50, Math.max(...t.rows.slice(0, 500).map(r => show(r[i] ?? '').length)) + 3))
  return `${XML}<worksheet xmlns="${MAIN}"><sheetViews><sheetView workbookViewId="0">${list ? '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' : ''}</sheetView></sheetViews><cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${t.rows.map((r, y) => `<row r="${y + 1}">${r.map((c, x) => cell(c, `${column(x)}${y + 1}`, list ? y === 0 : x === 0)).join('')}</row>`).join('')}</sheetData>${list ? `<autoFilter ref="A1:${last}"/>` : ''}</worksheet>`
}

export async function toWorkbook(tables: Table[]): Promise<Uint8Array<ArrayBuffer>> {
  const type = 'application/vnd.openxmlformats-officedocument.spreadsheetml'
  return makeZip([
    { name: '[Content_Types].xml', text: `${XML}<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${type}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${type}.styles+xml"/>${tables.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${type}.worksheet+xml"/>`).join('')}</Types>` },
    { name: '_rels/.rels', text: `${XML}<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${OFFICE}/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { name: 'xl/workbook.xml', text: `${XML}<workbook xmlns="${MAIN}" xmlns:r="${OFFICE}"><sheets>${tables.map((t, i) => `<sheet name="${escape(t.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', text: `${XML}<Relationships xmlns="${PACKAGE}/relationships">${tables.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${OFFICE}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${tables.length + 1}" Type="${OFFICE}/styles" Target="styles.xml"/></Relationships>` },
    { name: 'xl/styles.xml', text: XML + STYLES },
    ...tables.map((t, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, text: sheet(t) })),
  ])
}
