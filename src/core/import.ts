// Reading bank files (CSV, OFX/QFX, QIF, CAMT.053) and matching them with existing transactions.
import { addDays, dayNumber, isDate } from './dates'
import { parseAmount } from './money'
import { scaleSplits } from './schedule'
import { cleanPayee, findRule, foreignAmount, learnedNames, orderedRules, payeeCore, similarPayee } from './payee'
import { Account, CsvMapping, Data, INCOME, Tx, live } from './types'

export interface ImportRow { date: string; amount: number; payee: string; memo: string; bankId?: string; currency?: string }
export type FileKind = 'csv' | 'ofx' | 'qif' | 'camt'

// Danish and Swiss banks often export in Windows-1252 instead of UTF-8
export const decode = (bytes: Uint8Array) => {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes) } catch { return new TextDecoder('windows-1252').decode(bytes) }
}
export const fileKind = (text: string): FileKind => {
  const head = text.slice(0, 4000)
  return /<OFX>|OFXHEADER/i.test(head) ? 'ofx' : /camt\.05[234]|BkToCstmr/i.test(head) ? 'camt' : /^\s*!(Type|Account|Option)/i.test(head) ? 'qif' : 'csv'
}

export function parseCsv(text: string, delimiter: string): string[][] {
  const rows: string[][] = []
  let row: string[] = [], cell = '', quoted = false
  const s = text.replace(/^\ufeff/, '')
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (quoted) { if (c !== '"') cell += c; else if (s[i + 1] === '"') { cell += '"'; i++ } else quoted = false }
    else if (c === '"' && !cell.trim()) { quoted = true; cell = '' } else if (c === delimiter) { row.push(cell.trim()); cell = '' }
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(cell.trim()); if (row.some(Boolean)) rows.push(row); row = []; cell = '' } else cell += c
  }
  row.push(cell.trim())
  if (row.some(Boolean)) rows.push(row)
  return rows
}

// Accepts 31.12.2026, 12/31/26, 2026-12-31, 20261231. order is YMD, DMY or MDY.
export function parseDate(text: string, order: string): string | null {
  const compact = text.trim().match(/^(\d{4})(\d{2})(\d{2})(?!\d{3,5}$)/)
  const n = compact ? compact.slice(1, 4) : text.match(/\d+/g)?.slice(0, 3)
  if (!n || n.length < 3) return null
  const o = compact || n[0].length === 4 ? 'YMD' : order
  let y = n[o.indexOf('Y')]
  if (y.length === 2) y = `20${y}`
  const d = `${y}-${n[o.indexOf('M')].padStart(2, '0')}-${n[o.indexOf('D')].padStart(2, '0')}`
  return isDate(d) ? d : null
}
export const guessDateOrder = (samples: string[]) => {
  const ok = ['DMY', 'YMD', 'MDY'].map(o => ({ o, n: samples.filter(s => parseDate(s, o)).length }))
  return ok.sort((a, b) => b.n - a.n)[0].o
}

const WORDS: Record<'date' | 'payee' | 'memo' | 'amount' | 'inflow' | 'outflow' | 'id', RegExp> = {
  date: /^(booking date|bogf.*|dato|date|trade date|datum|buchungsdatum|transaction date|completed date|abschlussdatum)$/i,
  payee: /^(payee|description ?1|description|tekst|text|beskrivelse|beschreibung ?1?|name|navn|merchant|modtager|empf.*)$/i,
  memo: /^(memo|notes?|note|description ?2|besked|beschreibung ?2|message|mitteilung|kategori)$/i,
  amount: /^(amount|bel(ø|oe)b|betrag|sum|value)( .*)?$/i, inflow: /^(inflow|credit|gutschrift|indsat|ind|paid in)( .*)?$/i, outflow: /^(outflow|debit|belastung|h(æ|ae)vet|ud|paid out)( .*)?$/i,
  id: /^(transaction no\.?|transaktions?-?(nr|id)\.?|transaction id|reference|id)$/i,
}
export const guessDelimiter = (text: string) => {
  const lines = text.split(/\r?\n/).slice(0, 40)
  return [';', ',', '\t', '|'].map(d => {
    const counts = lines.map(l => l.replace(/"[^"]*"/g, '').split(d).length - 1).filter(Boolean), mode = Math.max(0, ...counts.map(c => counts.filter(x => x === c).length))
    return { d, score: mode * (counts.length ? 1 : 0) }
  }).sort((a, b) => b.score - a.score)[0].d
}
export function guessMapping(text: string): CsvMapping {
  const delimiter = guessDelimiter(text), rows = parseCsv(text, delimiter), find = (r: string[], k: keyof typeof WORDS) => r.findIndex(c => WORDS[k].test(c))
  // Lines above the column titles hold account details in some exports
  let at = rows.slice(0, 30).findIndex(r => find(r, 'date') >= 0 && (find(r, 'amount') >= 0 || find(r, 'inflow') >= 0 || find(r, 'outflow') >= 0))
  const header = at >= 0
  if (!header) at = Math.max(0, rows.findIndex(r => r.some(c => ['DMY', 'YMD', 'MDY'].some(o => /^[\d./\-\s]{6,10}$/.test(c) && parseDate(c, o)))))
  const titles = rows[at] ?? [], body = rows.slice(at + (header ? 1 : 0), at + 60), pick = (k: keyof typeof WORDS) => (header ? find(titles, k) : -1)
  const date = header ? pick('date') : Math.max(0, titles.findIndex(c => /^[\d./\-\s]{6,10}$/.test(c)))
  let amount = pick('amount'), inflow = pick('inflow'), outflow = pick('outflow'), payee = pick('payee')
  if (!header) {
    amount = titles.findIndex((c, i) => i !== date && /^[-+]?[\d.,'\s]+$/.test(c) && /\d/.test(c))
    payee = titles.findIndex((c, i) => i !== date && i !== amount && /[a-z]/i.test(c))
  }
  if (amount >= 0) inflow = outflow = -1
  return { delimiter, skip: at, header, date, payee, memo: pick('memo'), amount, inflow, outflow, id: pick('id'), dateFormat: guessDateOrder(body.map(r => r[date] ?? '')), flip: false, multiplier: 1 }
}
export function readCsv(text: string, m: CsvMapping, currency: string): { rows: ImportRow[]; failed: number } {
  const rows: ImportRow[] = []
  let failed = 0
  for (const r of parseCsv(text, m.delimiter).slice(m.skip + (m.header ? 1 : 0))) {
    const date = parseDate(r[m.date] ?? '', m.dateFormat), cell = (i: number) => (i >= 0 ? r[i] ?? '' : '')
    // Debit columns are signed in some exports and unsigned in others
    const amount = m.amount >= 0 ? parseAmount(cell(m.amount), currency) : (() => { const i = parseAmount(cell(m.inflow), currency), o = parseAmount(cell(m.outflow), currency); return i === null && o === null ? null : Math.abs(i ?? 0) - Math.abs(o ?? 0) })()
    if (!date || amount === null) { failed++; continue }
    rows.push({ date, amount: Math.round(amount * m.multiplier) * (m.flip ? -1 : 1) || 0, payee: cell(m.payee), memo: cell(m.memo), bankId: cell(m.id) || undefined })
  }
  return { rows, failed }
}

const unescape = (s: string) => s.replace(/<!\[CDATA\[(.*?)\]\]>/gs, '$1').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&').trim()
export function readOfx(text: string, currency: string): ImportRow[] {
  return text.split(/<STMTTRN>/i).slice(1).flatMap(b => {
    const part = b.split(/<\/STMTTRN>|<\/BANKTRANLIST>/i)[0], tag = (t: string) => unescape(part.match(new RegExp(`<${t}>([^<\\r\\n]*)`, 'i'))?.[1] ?? '')
    const date = parseDate(tag('DTPOSTED').slice(0, 8), 'YMD'), amount = parseAmount(tag('TRNAMT'), currency)
    return date && amount !== null ? [{ date, amount, payee: tag('NAME') || tag('MEMO'), memo: tag('NAME') ? tag('MEMO') : '', bankId: tag('FITID') || undefined }] : []
  })
}
export function readQif(text: string, currency: string): ImportRow[] {
  const blocks = text.split(/^\^\s*$/m).map(b => Object.fromEntries(b.split(/\r?\n/).filter(l => l && l[0] !== '!').map(l => [l[0], l.slice(1).trim()]))), order = guessDateOrder(blocks.map(b => b.D ?? ''))
  return blocks.flatMap(b => { const date = b.D ? parseDate(b.D, order) : null, amount = parseAmount(b.T ?? b.U ?? '', currency); return date && amount !== null ? [{ date, amount, payee: b.P ?? '', memo: b.M ?? '' }] : [] })
}
export function readCamt(text: string, currency: string): ImportRow[] {
  // Namespace prefixes are removed so that all bank variants read alike
  const x = text.replace(/<(\/?)[\w.-]+:/g, '<$1')
  return [...x.matchAll(/<Ntry>(.*?)<\/Ntry>/gs)].flatMap(([, e]) => {
    const tag = (t: string, s = e) => unescape(s.match(new RegExp(`<${t}(?:\\s[^>]*)?>([^<]*(?:<!\\[CDATA\\[.*?\\]\\]>)?)</${t}>`, 's'))?.[1] ?? ''), inside = (t: string) => e.match(new RegExp(`<${t}>(.*?)</${t}>`, 's'))?.[1] ?? ''
    // Pending entries can still change and are skipped
    if (/<Sts>\s*(<Cd>)?\s*PDNG/.test(e)) return []
    const date = parseDate((inside('BookgDt') || inside('ValDt')).replace(/<[^>]*>/g, '').trim().slice(0, 10), 'YMD'), amount = parseAmount(tag('Amt'), currency)
    if (!date || amount === null) return []
    const debit = tag('CdtDbtInd') === 'DBIT', party = inside('RltdPties'), side = party.match(new RegExp(`<${debit ? 'Cdtr' : 'Dbtr'}>(.*?)</${debit ? 'Cdtr' : 'Dbtr'}>`, 's'))?.[1] ?? '', info = tag('AddtlNtryInf'), note = tag('Ustrd')
    const single = [...e.matchAll(/<TxDtls>/g)].length <= 1, name = single && side ? tag('Nm', side) : ''
    return [{ date, amount: debit ? -amount : amount, payee: name || info || note, memo: name ? note || info : note, bankId: tag('AcctSvcrRef') || undefined, currency: e.match(/<Amt\s+Ccy="(\w+)"/)?.[1] }]
  })
}

export type RowState = 'new' | 'match' | 'known'
export interface MatchedRow extends ImportRow { key: string; state: RowState; txId?: string; name: string; categoryId: string | null }

// Assigns every file row to at most one existing transaction:
// 1. the same import key means the row has been imported before,
// 2. an entry with the same amount within seven days is completed with the bank data; similar payee and closest date win.
//    With a different payee and more than three days between, this requires that no other entry or row comes into question.
export function matchRows(rows: ImportRow[], account: Account, data: Data, reimportDeleted = false): MatchedRow[] {
  const own = [...data.tx.values()].filter(t => t.accountId === account.id && !t.starting), used = new Set<string>(), count = new Map<string, number>()
  const byKey = new Map(own.filter(t => t.importKey && (!t.deleted || !reimportDeleted)).map(t => [t.importKey!, t])), open = own.filter(t => !t.deleted)
  const rules = orderedRules(data), names = learnedNames(data), learned = new Map<string, { date: string; c: string }>()
  for (const t of live(data.tx)) if (t.categoryId && !t.starting && t.payee) { const k = t.payee.toLowerCase(); if (t.date > (learned.get(k)?.date ?? '')) learned.set(k, { date: t.date, c: t.categoryId }) }
  const out = rows.map((r): MatchedRow => {
    const base = r.bankId ? `id:${r.bankId}|${r.amount}` : `${r.date}|${r.amount}|${`${r.payee} ${r.memo}`.toLowerCase().replace(/\s+/g, ' ').trim()}`, n = (count.get(base) ?? 0) + 1
    count.set(base, n)
    // Identical rows in one file are separate purchases and are numbered
    const key = n > 1 ? `${base}|${n}` : base, rule = findRule(rules, r.payee, r.memo), payee = rule?.payee || names.get(payeeCore(r.payee, r.memo)) || cleanPayee(r.payee, r.memo), categoryId = rule?.categoryId ?? null, hit = byKey.get(key)
    if (hit) used.add(hit.id)
    return { ...r, key, state: hit ? 'known' : 'new', txId: hit?.id, name: payee, categoryId: categoryId ?? learned.get(payee.toLowerCase())?.c ?? (r.amount > 0 ? INCOME : null) }
  })
  const like = (r: MatchedRow, t: Tx) => [t.payee, t.imported].some(own => !!own && [r.payee, r.name, cleanPayee(r.payee, r.memo)].some(p => similarPayee(p, own)))
  // An entry in a foreign currency was booked with an estimated amount, which differs from the final one
  const estimated = (r: MatchedRow, t: Tx) => {
    if (!t.origCurrency || !t.origAmount || t.importKey || Math.sign(t.amount) !== Math.sign(r.amount) || Math.abs(t.amount - r.amount) > Math.abs(r.amount) * 0.05) return false
    const f = foreignAmount(r.payee, r.amount, account.currency)
    return f ? f.origCurrency === t.origCurrency && f.origAmount === t.origAmount : like(r, t)
  }
  const all = out.flatMap(r => r.state !== 'new' ? [] : open.filter(t => (t.amount === r.amount || estimated(r, t)) && !used.has(t.id)).flatMap(t => {
    const gap = Math.abs(dayNumber(t.date) - dayNumber(r.date)), format = (k: string) => k.startsWith('id:'), other = !!t.importKey && format(t.importKey) !== format(r.key)
    // Entries from a file of another format are only equal on the same day
    if (t.importKey ? !(other && gap === 0) : gap > 7) return []
    const same = like(r, t)
    return [{ r, t, gap, same, score: gap + (same ? 0 : 10) }]
  }))
  const times = new Map<unknown, number>()
  for (const x of all) for (const k of [x.r, x.t]) times.set(k, (times.get(k) ?? 0) + 1)
  const pairs = all.filter(x => x.same || x.gap <= 3 || !x.t.payee || (times.get(x.r) === 1 && times.get(x.t) === 1)).sort((a, b) => a.score - b.score)
  for (const { r, t } of pairs) if (r.state === 'new' && !used.has(t.id)) { used.add(t.id); r.state = 'match'; r.txId = t.id }
  return out
}
// Text of the bank for the memo. It stays empty when the text only repeats the payee.
export const importedMemo = (r: { payee: string; memo: string }) => {
  const plain = (t: string) => payeeCore(t).replace(/^(mobilepay )+/, ''), memo = plain(r.memo)
  return memo && ![plain(r.payee), plain(cleanPayee(r.payee, r.memo))].some(p => `${p} `.startsWith(`${memo} `)) ? r.memo : ''
}

export interface Write { kind: 'tx' | 'account' | 'group' | 'category' | 'assign' | 'rule' | 'schedule' | 'settings'; id: string; patch: Record<string, unknown> }
// Changes for a confirmed import. keepBalance moves the opening balance in front of the imported history.
// Entry for a bank row that has no counterpart
const newEntry = (r: MatchedRow, account: Account): Partial<Tx> => ({ accountId: account.id, date: r.date, amount: r.amount, payee: r.name, memo: importedMemo(r), categoryId: account.kind === 'tracking' ? null : r.categoryId, importKey: r.key, imported: cleanPayee(r.payee, r.memo), review: true, ...foreignAmount(r.payee, r.amount, account.currency) })
export function importChanges(rows: MatchedRow[], account: Account, data: Data, newTxId: (date: string) => string, keepBalance: boolean): Write[] {
  const out: Write[] = []
  for (const r of rows) {
    if (r.state === 'match') {
      const t = data.tx.get(r.txId!)!
      // The recognized entry waits for approval, with everything that is needed to separate it again
      const matched = { entry: newEntry(r, account), was: { importKey: t.importKey ?? null, imported: t.imported ?? null, payee: t.payee, amount: t.amount, splits: t.splits ?? null, review: !!t.review } }
      out.push({ kind: 'tx', id: t.id, patch: { review: true, matched, importKey: t.importKey ?? r.key, imported: t.imported ?? cleanPayee(r.payee, r.memo), ...(t.payee || t.transferId ? {} : { payee: r.name }), ...(t.amount === r.amount ? {} : { amount: r.amount, ...(t.splits?.length ? { splits: scaleSplits(t.splits, r.amount) } : {}) }) } })
    } else if (r.state === 'new') out.push({ kind: 'tx', id: newTxId(r.date), patch: { ...newEntry(r, account) } })
  }
  const opening = openingShift(rows, account, data)
  if (keepBalance && opening) out.push({ kind: 'tx', id: opening.tx.id, patch: { amount: opening.tx.amount - opening.sum, date: opening.date } })
  return out
}
// Imported rows dated up to the opening balance are already contained in it
export function openingShift(rows: MatchedRow[], account: Account, data: Data): { tx: Tx; sum: number; date: string } | null {
  const tx = live(data.tx).find(t => t.accountId === account.id && t.starting), early = tx ? rows.filter(r => r.state === 'new' && r.date <= tx.date) : []
  return tx && early.length ? { tx, sum: early.reduce((n, r) => n + r.amount, 0), date: addDays(early.reduce((d, r) => (r.date < d ? r.date : d), tx.date), -1) } : null
}
