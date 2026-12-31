// List of all budgets with their names, and the bank connection, which all budgets share.
import type { IDBPDatabase } from 'idb'
import { BankLink } from '../core/types'
import { Clock, Rec, Stamp, mergeRec, recKey } from './records'

export interface BudgetInfo { id: string; name: string }
// The first budget keeps the file names from the time before there were several
export const HOME = 'home', LIST = 'budgets/list.bin'
export const prefixOf = (id: string) => (id === HOME ? '' : `budgets/${id}/`)
export const ownerOf = (path: string) => (/^(data|photos)\//.test(path) ? HOME : path.match(/^budgets\/([^/]+)\//)?.[1] ?? null)

export class BudgetList {
  private recs = new Map<string, Rec>()
  private clock = new Clock()
  private writes: Promise<unknown> = Promise.resolve()
  // Edits that have not been uploaded
  edits = 0
  onChange: () => void = () => {}
  private constructor(private db: IDBPDatabase<any>) {}
  static async load(db: IDBPDatabase<any>) { const l = new BudgetList(db); await l.reload(); return l }
  // Another tab may have changed the list
  async reload() { await this.writes; const n = this.edits, s = await this.db.get('meta', 'budgets'); for (const r of s?.recs ?? []) this.take(r); if (this.edits === n) this.edits = s?.edits ?? 0 }
  private take(r: Rec) { const m = mergeRec(this.recs.get(recKey(r)), r); this.recs.set(recKey(r), m.rec); for (const v of Object.values(r.f)) this.clock.see(v[1]); return m }
  private save() {
    const job = this.writes.then(async () => {
      const t = this.db.transaction('meta', 'readwrite'), s = await t.store.get('budgets')
      for (const r of s?.recs ?? []) this.take(r)
      await t.store.put({ recs: this.all(), edits: this.edits }, 'budgets'); await t.done
    })
    this.writes = job.catch(() => {})
    return job
  }
  private write(k: string, id: string, patch: Record<string, unknown>, at: Stamp = this.clock.next()) {
    this.take({ k: k as Rec['k'], id, f: Object.fromEntries(Object.entries(patch).map(([f, v]) => [f, [v, at]])) }); this.edits++
    const job = this.save(); this.onChange(); return job
  }
  private field(k: string, id: string, f: string) { return this.recs.get(recKey({ k, id }))?.f[f] }
  all() { return [...this.recs.values()].sort((a, b) => (recKey(a) < recKey(b) ? -1 : 1)) }

  deleted(id: string) { return this.field('budget', id, 'deleted')?.[0] === true }
  has(id: string) { return (id === HOME || this.recs.has(recKey({ k: 'budget', id }))) && !this.deleted(id) }
  name(id: string) { return (this.field('budget', id, 'name')?.[0] as string | undefined) ?? 'My budget' }
  items(): BudgetInfo[] { return [HOME, ...[...this.recs.values()].filter(r => (r.k as string) === 'budget' && r.id !== HOME).map(r => r.id)].filter(id => this.has(id)).map(id => ({ id, name: this.name(id) })).sort((a, b) => a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1)) }
  // The requested budget, or another one when it does not exist any more
  pick(id: string | null) { return id && this.has(id) ? id : this.has(HOME) ? HOME : this.items()[0]?.id ?? HOME }
  rename(id: string, name: string) { return this.write('budget', id, { name }) }
  remove(id: string) { return this.write('budget', id, { deleted: true }) }

  get link() { return (this.field('settings', 'bank', 'link')?.[0] as BankLink | null | undefined) ?? null }
  setLink(link: BankLink | null) { return this.write('settings', 'bank', { link }) }
  // Takes over a connection that was stored in the first budget
  adopt(r: Rec | undefined) { const l = r?.f.link, own = this.field('settings', 'bank', 'link'); if (l && (!own || l[1] > own[1])) this.write('settings', 'bank', { link: l[0] }, l[1]) }

  // Merges the downloaded list. Returns whether something has changed.
  async merge(incoming: Rec[]) {
    const seen = new Set(incoming.map(recKey)), out = incoming.map(r => this.take(r)), changed = out.some(m => m.changed)
    if (out.some(m => m.ahead) || [...this.recs.keys()].some(k => !seen.has(k))) this.edits ||= 1
    await this.save()
    return changed
  }
  async uploaded(edits: number) { if (this.edits === edits) this.edits = 0; await this.save() }
  markAll() { if (this.recs.size) this.edits++; return this.save() }
  async reset() { await this.writes; this.recs.clear(); this.edits = 0; await this.db.delete('meta', 'budgets') }

  // Budgets with data on this device
  async local(): Promise<string[]> { return [HOME, ...((await this.db.get('meta', 'local')) ?? [])] }
  async keep(id: string, on: boolean) { const t = this.db.transaction('meta', 'readwrite'), l: string[] = (await t.store.get('local')) ?? []; await t.store.put([...l.filter(x => x !== id), ...(on && id !== HOME ? [id] : [])], 'local'); await t.done }
}
