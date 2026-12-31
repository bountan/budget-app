// Records with one timestamp per field. Merging is independent of order, so all devices reach the same state.
import { Kind, KINDS } from '../core/types'

export type Stamp = string
export interface Rec { k: Kind; id: string; f: Record<string, [unknown, Stamp]> }
export const recKey = (r: { k: string; id: string }) => `${r.k}|${r.id}`

// Hybrid clock: wall time, a counter for equal times, and a random device part
export class Clock {
  private last = ''
  constructor(private node = Math.random().toString(36).slice(2, 8).padEnd(6, '0'), private now: () => number = Date.now) {}
  next(): Stamp {
    const wall = this.now(), time = this.last ? Number(this.last.slice(0, 15)) : 0, count = this.last ? parseInt(this.last.slice(16, 20), 36) : 0
    const t = Math.max(wall, time), c = t === time ? count + 1 : 0
    this.last = `${String(t).padStart(15, '0')}-${c.toString(36).padStart(4, '0')}-${this.node}`
    return this.last
  }
  // Later local edits sort after everything seen from other devices
  see(s: Stamp) { if (s > this.last) this.last = s }
}

// Merges b into a. Reports whether a changed and whether a holds values that b lacks.
export function mergeRec(a: Rec | undefined, b: Rec): { rec: Rec; changed: boolean; ahead: boolean } {
  if (!a) return { rec: { k: b.k, id: b.id, f: { ...b.f } }, changed: true, ahead: false }
  const f = { ...a.f }
  // Equal timestamps occur only for automatic entries. The larger value wins on every device.
  const newer = (v: [unknown, Stamp], w: [unknown, Stamp]) => v[1] > w[1] || (v[1] === w[1] && v[0] !== w[0] && String(JSON.stringify(v[0])) > String(JSON.stringify(w[0])))
  let changed = false, ahead = Object.keys(a.f).some(k => !b.f[k])
  for (const [k, v] of Object.entries(b.f)) {
    if (!f[k] || newer(v, f[k])) { f[k] = v; changed = true } else if (newer(f[k], v)) ahead = true
  }
  return { rec: { k: a.k, id: a.id, f }, changed, ahead }
}
export const plainRec = (r: Rec) => ({ ...Object.fromEntries(Object.entries(r.f).map(([k, v]) => [k, v[0]])), id: r.id })

// Transactions and assignments are stored per month, everything else in one core file
export const shardOf = (k: string, id: string) => (k === 'tx' || k === 'assign' ? id.slice(0, 7) : 'core')
// Kinds from later versions of the app are kept and passed on
export const isKnown = (r: Rec) => KINDS.includes(r.k)
export const isRec = (r: any): r is Rec => !!r && typeof r.k === 'string' && typeof r.id === 'string' && !!r.f && typeof r.f === 'object' && Object.values(r.f).every((v: any) => Array.isArray(v) && typeof v[1] === 'string')
// Timestamp of automatic entries. It lies before every manual edit, so an edit on another device is never overwritten.
// A later step replaces the values of an earlier one.
export const autoStamp = (date: string, step = 0): Stamp => `${String(Date.parse(date)).padStart(15, '0')}-${String(step).padStart(4, '0')}-auto`
