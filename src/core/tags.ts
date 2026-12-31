// Tags of transactions. They are stored as text in the entry, equal in every spelling of upper and lower case.
import { Budget } from './budget'
import { SpendingRow } from './reports'
import { Data, INCOME, Tx, live } from './types'

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
export const cleanTag = (t: string) => t.replace(/[,;#]/g, ' ').replace(/\s+/g, ' ').trim()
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
