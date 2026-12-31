// Names of payees: readable names from bank texts, comparison, and renaming rules.
import { CURRENCIES, parseAmount } from './money'
import { scaleSplits } from './schedule'
import { Data, Rule, Tx, live } from './types'

// Parts that differ with every payment: receipt number, foreign amount with rate, reference codes
const NOISE = [/\bNotanr\.?\s*\S+/gi, /^MOB\.PAY\*/i, /\b[A-Z]{3}\s+[\d.]+,\d{2}\s+Kurs\s+[\d.,]+/g, /\b(?=[A-Z\d]*\d)(?=[A-Z\d]*[A-Z])[A-Z\d]{8,}\b/g, /\b\d{6,}\b/g]
const tidy = (t: string) => t.replace(/\(\s*\)/g, ' ').replace(/\s+/g, ' ').replace(/\s+([,.])/g, '$1').replace(/^[\s,.;:-]+|[\s,;:-]+$/g, '')
// "Shop, City Notanr 12345" becomes "Shop". MobilePay names the actual payee in the message.
export function cleanPayee(payee: string, memo = ''): string {
  const raw = tidy(payee), mobile = /^(vipps )?mobilepay\b/i.test(raw) ? memo.match(/^\s*(?:MobilePay:?\s+)+(\S.*)$/i)?.[1] : undefined
  if (mobile) return tidy(mobile)
  const short = tidy(NOISE.reduce((t, r) => t.replace(r, ' '), raw)), card = /\bNotanr\b/i.test(raw) || /^(vipps )?mobilepay\b/i.test(raw)
  // Card texts have a limited length, which can cut off a bracket
  return (card ? tidy(short.split(',')[0].replace(/\s\([^)]*$/, '')) : short) || raw
}
// Comparable form: letters and digits without case, accents and changing parts
export const payeeCore = (payee: string, memo = '') => cleanPayee(payee, memo).toLowerCase().replace(/ø/g, 'o').replace(/æ/g, 'ae').replace(/å/g, 'aa').replace(/ß/g, 'ss').normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\p{L}\d]+/gu, ' ').trim()
const words = (core: string) => core.split(' ').filter(w => w.length > 2 && !/^(aps|the|and|www|com|bank|danmark|denmark|kobenhavn|koebenhavn)$/.test(w))
// Loose similarity of two names: contained, a shared distinctive word, or mostly equal letters
export function similarPayee(a: string, b: string): boolean {
  const x = payeeCore(a), y = payeeCore(b)
  if (!x || !y) return false
  const p = x.replace(/ /g, ''), q = y.replace(/ /g, '')
  if (p === q || (Math.min(p.length, q.length) >= 3 && (p.startsWith(q) || q.startsWith(p) || ` ${x} `.includes(` ${y} `) || ` ${y} `.includes(` ${x} `)))) return true
  const other = new Set(words(y))
  if (words(x).some(w => w.length > 3 && other.has(w))) return true
  const pairs = (t: string) => Array.from({ length: Math.max(0, t.length - 1) }, (_, i) => t.slice(i, i + 2)), rest = pairs(q), own = pairs(p), same = own.filter(z => { const i = rest.indexOf(z); if (i < 0) return false; rest.splice(i, 1); return true }).length
  return (2 * same) / (own.length + q.length - 1) >= 0.6
}

// Foreign amount and currency from a card text such as "CHF 25,00 Kurs 800,00". Checked against the booked amount.
export function foreignAmount(text: string, amount: number, own: string): { origAmount: number; origCurrency: string } | null {
  const m = text.match(/\b([A-Z]{3})\s+([\d.]+,\d{2})\s+Kurs\s+([\d.]+,\d+)/)
  if (!m || m[1] === own || !(m[1] in CURRENCIES)) return null
  const v = parseAmount(m[2], m[1]), rate = Number(m[3].replace(/\./g, '').replace(',', '.')) / 100
  return v && Math.abs(Math.abs(v) * rate - Math.abs(amount)) <= Math.max(5, Math.abs(amount) * 0.03) ? { origAmount: Math.sign(amount) * Math.abs(v), origCurrency: m[1] } : null
}

// A rule applies to a text part of payee and memo, or exactly to one bank name. Exact rules come first.
export const orderedRules = (data: Data) => live(data.rule).sort((a, b) => Number(!!b.exact) - Number(!!a.exact) || a.sort - b.sort)
export const ruleFits = (x: Rule, payee: string, memo = '') => !!x.contains.trim() && (x.exact ? ['', 'mobilepay ', 'mob pay '].some(p => p + payeeCore(payee, memo) === x.contains) : `${payee} ${memo}`.toLowerCase().includes(x.contains.trim().toLowerCase()))
export const findRule = (rules: Rule[], payee: string, memo = '') => rules.find(x => ruleFits(x, payee, memo))
// Text that the bank delivered for an entry
export const bankName = (t: Tx) => t.imported ?? (t.importKey ? cleanPayee(t.payee, t.memo) : '')
// Names that entries of a bank name mostly have in the app, for example after a match with entered or migrated ones
export function learnedNames(data: Data): Map<string, string> {
  const seen = new Map<string, Map<string, number>>()
  for (const t of live(data.tx)) if (t.imported && t.payee && !t.review && !t.transferId) { const k = payeeCore(t.imported), n = seen.get(k) ?? new Map(), name = t.payee === t.imported ? cleanPayee(t.payee) : t.payee; seen.set(k, n.set(name, (n.get(name) ?? 0) + 1)) }
  const out = new Map<string, string>()
  for (const [k, n] of seen) { const [name, count] = [...n].sort((a, b) => b[1] - a[1])[0]; if (similarPayee(k, name) || (count > 1 && count * 2 > [...n.values()].reduce((x, y) => x + y, 0))) out.set(k, name) }
  return out
}
// Renaming: a rule for the future, and the same name for other entries that still wait for a review
export function renameChanges(data: Data, t: Tx, payee: string): { kind: 'rule' | 'tx'; id: string; patch: Record<string, unknown> }[] {
  const from = bankName(t), core = payeeCore(from)
  if (!core || !payee) return []
  return [{ kind: 'rule', id: ruleId(core), patch: { contains: core, exact: true, from, payee, sort: 0, deleted: false } }, ...sameName(data, t).filter(x => x.payee !== payee).map(x => ({ kind: 'tx' as const, id: x.id, patch: { payee } }))]
}
export const ruleId = (core: string) => `name-${core.replace(/ /g, '-').slice(0, 80)}`
export const sameName = (data: Data, t: Tx) => { const core = payeeCore(bankName(t)); return core ? live(data.tx).filter(x => x.id !== t.id && x.review && !x.transferId && payeeCore(bankName(x)) === core) : [] }

export interface Pair { bank: Tx; own: Tx }
// Entries of one account that probably describe the same payment: one from the bank, one entered or migrated
export function findDuplicates(data: Data): Pair[] {
  const groups = new Map<string, Tx[]>(), out: (Pair & { score: number })[] = [], day = (d: string) => Date.parse(d) / 86400000
  for (const t of live(data.tx)) if (!t.starting && !data.account.get(t.accountId)?.deleted) for (const k of [`${t.accountId}|${t.amount}`, ...(t.origCurrency && t.origAmount ? [`${t.accountId}|${t.origCurrency}|${t.origAmount}`] : [])]) groups.set(k, [...(groups.get(k) ?? []), t])
  for (const l of groups.values()) for (const bank of l) if (bank.importKey) for (const own of l) if (!own.importKey && !own.apart?.includes(bank.id)) {
    const gap = Math.abs(day(bank.date) - day(own.date)), same = similarPayee(bankName(bank), own.payee) || similarPayee(bank.payee, own.payee)
    if (gap <= (same || !own.payee ? 7 : 2)) out.push({ bank, own, score: gap + (same ? 0 : 10) })
  }
  const used = new Set<string>()
  return out.sort((a, b) => a.score - b.score).filter(p => !used.has(p.bank.id) && !used.has(p.own.id) && used.add(p.bank.id) && used.add(p.own.id)).sort((a, b) => (a.bank.date < b.bank.date ? 1 : -1))
}
// The entered entry stays as it is and is marked as delivered by the bank. An estimated foreign amount is replaced by the booked one.
export const mergePair = ({ bank, own }: Pair) => [
  { kind: 'tx' as const, id: own.id, patch: { importKey: bank.importKey, imported: bankName(bank), review: false, ...(own.amount === bank.amount ? {} : { amount: bank.amount, ...(own.splits?.length ? { splits: scaleSplits(own.splits, bank.amount) } : {}) }), ...(own.payee || own.transferId ? {} : { payee: bank.payee }), ...(own.memo ? {} : { memo: bank.memo ?? '' }), ...(own.tags?.length || !bank.tags?.length ? {} : { tags: bank.tags }), ...(own.categoryId || own.splits?.length || own.transferId ? {} : { categoryId: bank.categoryId, splits: bank.splits ?? null }) } },
  { kind: 'tx' as const, id: bank.id, patch: { deleted: true } }]
