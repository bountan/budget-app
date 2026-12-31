// Device storage in IndexedDB, connected to the in-memory store. Works without network access.
import { DBSchema, IDBPDatabase, openDB } from 'idb'
import { RateSeries } from '../core/fx'
import { emptyData } from '../core/types'
import { Clock, Rec, isRec, mergeRec, plainRec, recKey, shardOf } from './records'
import { Change, Store } from './store'

interface Schema extends DBSchema { recs: { key: string; value: Rec }; meta: { key: string; value: any }; rates: { key: string; value: { currency: string; from: string; checked: string; days: Record<string, number> } } }

export class Backend {
  recs = new Map<string, Rec>()
  clock = new Clock()
  // Files with changes that have not been uploaded; the number changes with every edit
  dirty = new Map<string, number>()
  onDirty: () => void = () => {}
  private channel: BroadcastChannel | null
  private writes: Promise<unknown> = Promise.resolve()
  private constructor(readonly db: IDBPDatabase<Schema>, readonly store: Store) { this.channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(`budget:${db.name}`) }

  static async open(store: Store, name = 'budget') {
    const db = await openDB<Schema>(name, 1, { upgrade(d) { d.createObjectStore('recs'); d.createObjectStore('meta'); d.createObjectStore('rates') } })
    const b = new Backend(db, store)
    for (const r of await db.getAll('recs')) b.take(r)
    for (const s of (await db.get('meta', 'dirty')) ?? []) b.dirty.set(s, 1)
    const series: RateSeries = {}
    for (const r of await db.getAll('rates')) series[r.currency] = r.days
    store.setRates(series)
    b.rebuild()
    store.onWrite = c => b.local(c)
    // A second open tab applies the same records
    if (b.channel) b.channel.onmessage = e => { if (e.data?.recs) { for (const r of e.data.recs as Rec[]) b.take(mergeRec(b.recs.get(recKey(r)), r).rec); for (const x of e.data.dirty as string[]) if (!b.dirty.has(x)) b.mark(x); b.rebuild() } }
    return b
  }
  private take(r: Rec) { this.recs.set(recKey(r), r); for (const v of Object.values(r.f)) this.clock.see(v[1]) }
  private rebuild() {
    const data = emptyData() as any
    for (const r of this.recs.values()) data[r.k].set(r.id, plainRec(r))
    this.store.data = data
    this.store.notify()
  }
  private save(recs: Rec[], share = true) {
    const dirty = [...this.dirty.keys()]
    if (share) this.channel?.postMessage({ recs, dirty })
    const job = this.writes.then(async () => {
      const t = this.db.transaction(['recs', 'meta'], 'readwrite')
      for (const r of recs) t.objectStore('recs').put(r, recKey(r))
      t.objectStore('meta').put(dirty, 'dirty')
      await t.done
    })
    this.writes = job.catch(() => {})
    return job
  }
  private mark(shard: string) { this.dirty.set(shard, (this.dirty.get(shard) ?? 0) + 1) }

  private local(changes: Change[]) {
    const out = new Map<string, Rec>(), at = this.clock.next()
    for (const { kind, id, patch } of changes) {
      const key = recKey({ k: kind, id }), old = this.recs.get(key), f = { ...old?.f }
      for (const [k, v] of Object.entries(patch)) if (k !== 'id' && v !== undefined) f[k] = [v, at]
      const r: Rec = { k: kind, id, f }
      this.recs.set(key, r); out.set(key, r); this.mark(shardOf(kind, id))
    }
    this.save([...out.values()]).catch(() => this.onError('The change could not be stored on this device. Free storage may be needed.'))
    this.onDirty()
  }
  onError: (text: string) => void = () => {}

  // Merges one downloaded file. Files in which this device is ahead are uploaded again.
  async merge(shard: string, incoming: Rec[]) {
    const changed: Rec[] = [], seen = new Set<string>()
    let ahead = false
    for (const r of incoming) {
      const key = recKey(r), m = mergeRec(this.recs.get(key), r)
      seen.add(key); ahead ||= m.ahead
      if (m.changed) { this.take(m.rec); changed.push(m.rec) }
    }
    if (ahead || [...this.recs.values()].some(r => shardOf(r.k, r.id) === shard && !seen.has(recKey(r)))) this.mark(shard)
    if (changed.length) this.rebuild()
    await this.save(changed)
  }
  shard(name: string) { return [...this.recs.values()].filter(r => shardOf(r.k, r.id) === name).sort((a, b) => (recKey(a) < recKey(b) ? -1 : 1)) }
  allShards() { return [...new Set([...this.recs.values()].map(r => shardOf(r.k, r.id)))] }
  markAll() { for (const s of this.allShards()) this.mark(s); return this.save([]) }
  // Clears the marker only when no edit happened during the upload
  async uploaded(versions: Map<string, number>) { for (const [s, v] of versions) if (this.dirty.get(s) === v) this.dirty.delete(s); await this.save([], false) }
  settled() { return this.writes }

  backup() { return JSON.stringify({ app: 'budget', version: 1, created: new Date().toISOString(), records: [...this.recs.values()] }) }
  // Replaces the content with a backup. The new timestamps make the restored state win on all devices.
  restore(text: string) {
    const j = JSON.parse(text)
    if (j.app !== 'budget' || !Array.isArray(j.records) || !j.records.every(isRec)) throw new Error('This file is not a backup of this app.')
    const incoming = new Set((j.records as Rec[]).map(recKey)), changes: Change[] = (j.records as Rec[]).map(r => ({ kind: r.k, id: r.id, patch: { deleted: false, ...Object.fromEntries(Object.entries(r.f).map(([k, v]) => [k, v[0]])) } }))
    for (const [key, r] of this.recs) if (!incoming.has(key) && r.k !== 'settings') changes.push({ kind: r.k, id: r.id, patch: { deleted: true } })
    this.store.write(changes)
  }
}
