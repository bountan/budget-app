// Tags of transactions. They are stored as text in the entry, equal in every spelling of upper and lower case.
import { Budget } from './budget'
import { SpendingRow } from './reports'
import { Data, INCOME, Tx, live } from './types'

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
// A tag is one word
export const cleanTag = (t: string) => t.replace(/[,;#\s]/g, '')
// Words such as #trip in a memo. The sign may follow a space or punctuation, but not a letter, digit or part of a link.
// At least one letter is needed, so numbers and references are not tags.
const HASH = /(?<![\p{L}\p{N}_&/])#([\p{L}\p{N}_-]*\p{L}[\p{L}\p{N}_-]*)/gu
export function memoTags(memo: string): { memo: string; tags: string[] } {
  const tags = [...memo.matchAll(HASH)].reduce((l, m) => addTag(l, m[1], []), [] as string[])
  return tags.length ? { memo: memo.replace(HASH, '').replace(/\(\s*\)|\[\s*\]/g, '').replace(/\s+/g, ' ').replace(/ (?=[,;.])/g, '').replace(/(\| ?)+\|/g, '|').replace(/^[\s|,;:]+|[\s|,;]+$/g, ''), tags } : { memo, tags }
}
// Memo and tags as one line of text and back. Known tags keep their spelling.
export const isWord = (tag: string) => memoTags(`#${tag}`).tags[0] === tag
export const joinMemo = (memo: string, tags: string[]) => [memo, ...tags.filter(isWord).map(t => `#${t}`)].filter(Boolean).join(' ')
export const splitMemo = (text: string, known: string[] = []) => { const r = memoTags(text); return { memo: r.memo.trim(), tags: r.tags.reduce((l, t) => addTag(l, t, known), [] as string[]) } }
// Text cut into plain parts and #words
export const memoParts = (text: string): { text: string; tag: boolean }[] => {
  const out: { text: string; tag: boolean }[] = []
  let at = 0
  for (const m of text.matchAll(HASH)) { const from = m.index; out.push({ text: text.slice(at, from), tag: false }, { text: `#${m[1]}`, tag: true }); at = from + m[1].length + 1 }
  return [...out, { text: text.slice(at), tag: false }].filter(p => p.text)
}
// Moves the #words of all memos into the tags of the entry
export const readMemos = (data: Data): { kind: 'tx' | 'schedule'; id: string; patch: { memo: string; tags: string[] } }[] => {
  let known: string[] | undefined
  return (['tx', 'schedule'] as const).flatMap(kind => live(data[kind] as Map<string, { id: string; memo?: string; tags?: string[] | null; deleted?: boolean }>).flatMap(x => {
    const r = x.memo?.includes('#') ? memoTags(x.memo) : null
    return r?.tags.length ? [{ kind, id: x.id, patch: { memo: r.memo, tags: r.tags.reduce((l, t) => addTag(l, t, known ??= allTags(data).map(k => k.name)), x.tags ?? []) } }] : []
  }))
}
export const hasTag = (t: { tags?: string[] | null }, tag: string) => !!t.tags?.some(x => same(x, tag))
// All tags in use with the number of transactions, in alphabetical order
export function allTags(data: Data): { name: string; count: number }[] {
  const out = new Map<string, { name: string; count: number }>()
  for (const x of [...live(data.tx), ...live(data.schedule)]) for (const t of x.tags ?? []) { const e = out.get(t.toLowerCase()) ?? { name: t, count: 0 }; if ('date' in x) e.count++; out.set(t.toLowerCase(), e) }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name))
}
// Adds a tag in the spelling that is already in use
export const addTag = (list: string[], text: string, known: string[]) => { const t = cleanTag(text); return !t || list.some(x => same(x, t)) ? list : [...list, known.find(x => same(x, t)) ?? t] }
// Tags that all given entries have
export const commonTags = (list: Tx[]) => (list[0]?.tags ?? []).filter(t => list.every(x => hasTag(x, t)))
export type TagChange = { kind: 'tx' | 'schedule'; id: string; patch: { tags: string[] } }
// Renames a tag in all entries, or removes it when no new name is given
export const replaceTag = (data: Data, from: string, to = ''): TagChange[] => (['tx', 'schedule'] as const).flatMap(kind => live(data[kind] as Map<string, { id: string; tags?: string[] | null; deleted?: boolean }>).filter(x => hasTag(x, from)).map(x => {
  const tags = [...new Map(x.tags!.map(t => (same(t, from) ? to : t)).filter(Boolean).map(t => [t.toLowerCase(), t])).values()]
  return { kind, id: x.id, patch: { tags } }
}))
// Latest purchases with a tag, parts of one entry as one amount
export function tagged(b: Budget, tag: string, from: string, to: string, most: number): { tx: Tx; amount: number }[] {
  const out = new Map<string, { tx: Tx; amount: number }>()
  for (const f of b.flows) if (f.month >= from && f.month <= to && f.categoryId !== INCOME && hasTag(f.tx, tag)) { const e = out.get(f.tx.id) ?? { tx: f.tx, amount: 0 }; e.amount -= f.amount; out.set(f.tx.id, e) }
  return [...out.values()].sort((x, y) => y.tx.date.localeCompare(x.tx.date)).slice(0, most)
}
// Spending per tag. An entry with several tags counts in each of them, and once in the total.
export function byTag(b: Budget, from: string, to: string): { rows: SpendingRow[]; total: number } {
  const sums = new Map<string, SpendingRow>()
  let total = 0
  for (const f of b.flows) if (f.tx.tags?.length && f.month >= from && f.month <= to && f.categoryId !== INCOME) {
    total -= f.amount
    for (const t of f.tx.tags) { const k = t.toLowerCase(), e = sums.get(k) ?? { id: k, name: t, amount: 0 }; e.amount -= f.amount; sums.set(k, e) }
  }
  return { rows: [...sums.values()].filter(r => r.amount).sort((x, y) => y.amount - x.amount), total }
}
// Spending per combination of tags, so that every entry counts once
const SEAM = '\n'
export const comboOf = (t: Tx) => [...(t.tags ?? [])].map(x => x.toLowerCase()).sort().join(SEAM)
export const comboName = (b: Budget) => { const names = new Map<string, string>(); for (const f of b.flows) for (const t of f.tx.tags ?? []) if (!names.has(t.toLowerCase())) names.set(t.toLowerCase(), t); return (id: string) => id.split(SEAM).map(x => names.get(x) ?? x).join(' + ') }
export function byCombo(b: Budget, from: string, to: string, name = comboName(b)): SpendingRow[] {
  const sums = new Map<string, number>()
  for (const f of b.flows) if (f.tx.tags?.length && f.month >= from && f.month <= to && f.categoryId !== INCOME) { const k = comboOf(f.tx); sums.set(k, (sums.get(k) ?? 0) - f.amount) }
  return [...sums].filter(([, v]) => v !== 0).map(([id, amount]) => ({ id, name: name(id), amount })).sort((x, y) => y.amount - x.amount)
}
