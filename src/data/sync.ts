// Exchange of encrypted files between devices.
import { linkMark } from './link'
import { Backend } from './backend'
import { Bank } from './bank'
import { addDays, dayNumber, today } from '../core/dates'
import { BudgetInfo, LIST, ownerOf, prefixOf } from './budgets'
import { deriveKey, fromBase64, seal, toBase64, unseal } from './crypto'
import { allRates } from './rates'
import { Rec, isRec } from './records'
import { live } from '../core/types'
import { Conflict, Content, GitHubRemote, Offline, Remote, Snapshot } from './remote'
import { Store } from './store'

export interface SyncConfig { repo: string; token: string; key: CryptoKey }
export type SyncState = { on: boolean; busy: boolean; error: string; offline: boolean; at: string }
// Raised when both the device and the repository contain a budget and no choice has been made
export class OwnData extends Error {}
// One file with the exchange rates of all budgets
const RATES = 'rates.bin'
const VAULT = 'vault.json', isData = (path: string) => /^(budgets\/[^/]+\/)?data\/(core|\d{4}-\d{2})\.bin$/.test(path)
// Weekly copies of all budgets. A week starts on Monday.
const WEEKS = 12, copyOf = (path: string) => path.match(/^backups\/(\d{4}-\d{2}-\d{2})\/(.+)$/), monday = (date: string) => addDays(date, -((dayNumber(date) + 3) % 7))
// Copies to remove: older than twelve weeks and followed by a later copy in the same month. The last copy of each month stays without limit.
export const expired = (dates: string[], now: string) => dates.filter(d => d <= addDays(now, -7 * WEEKS) && dates.some(x => x > d && x.slice(0, 7) === d.slice(0, 7)))
export interface Backup { date: string; budgets: BudgetInfo[] }
// Files of one budget
const fileOf = (b: Backend, shard: string) => `${prefixOf(b.id)}data/${shard}.bin`, photoOf = (b: Backend, id: string) => `${prefixOf(b.id)}photos/${id}.bin`, shardIn = (b: Backend, path: string) => (isData(path) && ownerOf(path) === b.id ? path.match(/([^/]+)\.bin$/)![1] : null)

export class Sync {
  // True once the stored connection has been read
  started = false
  state: SyncState = { on: false, busy: false, error: '', offline: false, at: '' }
  onState: () => void = () => {}
  // Called when the open budget was deleted on another device
  onGone: () => void = () => {}
  private remote: Remote | null = null
  private key: CryptoKey | null = null
  // Content id of each file that has already been merged
  private seen = new Map<string, string>()
  private timer: ReturnType<typeof setTimeout> | undefined
  private running = false
  private again = false
  private closed = false
  // Other budgets on this device can hold changes that were not uploaded before they were closed
  private rest = true
  // Counts merged files
  private moved = 0
  // Date of the latest weekly copy
  copied = ''
  readonly bank: Bank
  constructor(private b: Backend, private make: (repo: string, token: string) => Remote = (r, t) => new GitHubRemote(r, t), private iterations = 600000) { this.bank = new Bank(b, files => this.send(files)) }
  private set(p: Partial<SyncState>) { this.state = { ...this.state, ...p }; this.onState() }

  async start() {
    await this.bank.load()
    const c = await this.config()
    this.b.onDirty = () => this.soon(); this.b.list.onChange = () => { this.onState(); this.soon() }; this.started = true
    if (!c) return this.onState()
    this.remote = this.make(c.repo, c.token); this.key = c.key; this.seen = new Map(await this.b.db.get('meta', 'seen') ?? [])
    this.set({ on: true, at: (await this.b.db.get('meta', 'syncedAt')) ?? '' })
    await this.run()
  }
  // Ends the exchange for this budget, because another one is opened
  close() { this.closed = true; clearTimeout(this.timer); this.onState = () => {}; this.onGone = () => {}; this.b.onDirty = () => {}; this.b.list.onChange = () => {} }
  async config() { return (await this.b.shared.get('meta', 'sync')) as SyncConfig | undefined }

  // Checks access and passphrase, creates the key file on first use, then runs the first exchange
  async connect(repo: string, token: string, passphrase: string, own?: 'merge' | 'replace') {
    const remote = this.make(repo, token)
    let key: CryptoKey | null = null, files = new Set<string>()
    for (let i = 0; i < 3 && !key; i++) {
      const snap = await remote.list(), id = snap.files.get(VAULT)
      if (id) {
        const v = JSON.parse(await remote.read(id)), k = await deriveKey(passphrase, fromBase64(v.salt), v.iterations)
        try { await unseal(k, VAULT, v.check) } catch { throw new Error('The passphrase does not match the data in this repository.') }
        key = k; files = new Set(snap.files.keys())
      } else {
        if ([...snap.files.keys()].some(isData)) throw new Error('The key file vault.json is missing in the repository.')
        const salt = crypto.getRandomValues(new Uint8Array(16)), k = await deriveKey(passphrase, salt, this.iterations)
        const v = { version: 1, kdf: 'PBKDF2-SHA256', cipher: 'AES-256-GCM', iterations: this.iterations, salt: toBase64(salt), check: await seal(k, VAULT, 'budget') }
        try { await remote.write(snap.head, new Map([[VAULT, JSON.stringify(v, null, 1)]])); key = k } catch (e) { if (!(e instanceof Conflict)) throw e }
      }
    }
    if (!key) throw new Error('Another device is writing at the moment. Please retry.')
    const others = (await this.b.list.local()).filter(id => id !== this.b.id), filled = [...files].some(isData)
    let has = this.b.hasData()
    for (const id of others) has ||= (await Backend.peek(this.b.name, id)).filled
    if (filled && has && !own) throw new OwnData('This device and the repository both contain a budget.')
    const drop = filled && !(has && own === 'merge')
    // The settings in the repository apply to all devices, so those of the new device are dropped
    if (drop) { await this.b.clear('all'); await this.b.list.reset() } else if (files.has(fileOf(this.b, 'core'))) await this.b.clear('settings')
    for (const id of others) {
      if (drop) { await Backend.wipe(this.b.name, id); await this.b.list.keep(id, false); continue }
      const b = await Backend.open(new Store(), this.b.name, id)
      if (files.has(fileOf(b, 'core'))) await b.clear('settings')
      await b.markAll(); await b.db.put('meta', [], 'seen'); await b.close()
    }
    this.rest = true
    this.remote = remote; this.key = key; this.seen = new Map(); await this.bank.forget()
    await this.b.shared.put('meta', { repo, token, key } satisfies SyncConfig, 'sync'); await this.b.db.put('meta', [], 'seen')
    await this.b.markAll(); if (!drop) await this.b.list.markAll()
    this.set({ on: true, error: '', offline: false, at: '' })
    await this.run()
    if (this.state.error) throw new Error(this.state.error)
  }
  // Address part that hands this connection to a new copy of the app, one per icon
  async links(): Promise<((icon: string) => Promise<string>) | null> {
    const c = await this.config(), id = c && this.remote && (await this.remote.list()).files.get(VAULT)
    if (!c || !id) return null
    const v = JSON.parse(await this.remote!.read(id))
    return icon => linkMark(icon, c.key, v, c.repo, c.token)
  }
  // Replaces an expired token after a test
  async renew(token: string) {
    const c = await this.config()
    if (!c) return
    const remote = this.make(c.repo, token)
    if (!(await remote.list()).files.has(VAULT)) throw new Error('The key file vault.json is missing in the repository.')
    await this.b.shared.put('meta', { ...c, token } satisfies SyncConfig, 'sync'); this.remote = remote
    this.set({ error: '', offline: false }); await this.run()
  }
  async disconnect() {
    clearTimeout(this.timer); this.remote = null; this.key = null; this.seen = new Map()
    await this.b.shared.delete('meta', 'sync'); await this.b.db.delete('meta', 'seen'); await this.bank.forget()
    this.set({ on: false, error: '', offline: false, at: '' })
  }
  // Collects edits for some seconds so that one upload covers several of them
  soon(ms = 8000) { if (this.remote && !this.closed) { clearTimeout(this.timer); this.timer = setTimeout(() => this.run(), ms) } }

  // Looks for changes of other devices. The display only changes when something was exchanged or failed.
  async check() { if (this.remote && !this.running) await this.run(!this.b.dirty.size) }

  async run(quiet = false) {
    if (!this.remote || !this.key || this.closed) return
    if (this.running) { this.again = true; return }
    clearTimeout(this.timer)
    const before = this.state.error, head = this.moved
    this.running = true
    if (!quiet) this.set({ busy: true })
    try {
      for (let i = 0; ; i++) {
        try { await this.exchange(this.remote, this.key); break } catch (e) { if (!(e instanceof Conflict) || i === 5) throw e instanceof Conflict ? new Error('Several devices are writing at the same time. The next attempt follows later.') : e }
      }
      const at = new Date().toISOString()
      if (quiet && !before && head === this.moved) this.state = { ...this.state, at }
      else { await this.b.db.put('meta', at, 'syncedAt'); this.set({ busy: false, error: '', offline: false, at }) }
    } catch (e) { const error = e instanceof Error ? e.message : String(e); if (this.state.busy || error !== before) this.set({ busy: false, error, offline: e instanceof Offline }); if (this.b.dirty.size) this.soon(60000) }
    this.running = false
    if (!this.b.list.has(this.b.id)) return this.onGone()
    if (this.again) { this.again = false; this.soon(1000) }
  }
  private async exchange(remote: Remote, key: CryptoKey) {
    const moved = this.moved
    let snap = await this.names(remote, key, await remote.list())
    if (!this.b.list.has(this.b.id)) return
    snap = await this.pass(remote, key, snap, this.b, this.seen)
    if (await this.bank.update(remote, snap, this.moved !== moved)) this.moved++
    snap = await this.pictures(remote, key, snap, this.b)
    if (this.rest) { snap = await this.others(remote, key, snap); this.rest = false }
    await this.copy(remote, await this.rates(remote, key, snap))
  }
  // Exchange rates of all devices, so conversions stay the same without the rate service. The file is written when it is missing and before each weekly copy.
  private async rates(remote: Remote, key: CryptoKey, snap: Snapshot): Promise<Snapshot> {
    const id = snap.files.get(RATES)
    if (id && id !== await this.b.shared.get('meta', 'ratesSeen')) { await this.b.takeRates(JSON.parse(await unseal(key, RATES, await remote.read(id)))); await this.b.shared.put('meta', id, 'ratesSeen') }
    const last = [...snap.files.keys()].flatMap(p => copyOf(p)?.[1] ?? []).sort().at(-1) ?? '', all = await allRates(this.b.shared)
    if ((id && last >= monday(today())) || !Object.keys(all).length) return snap
    const next = await remote.write(snap.head, new Map([[RATES, await seal(key, RATES, JSON.stringify(all))]]))
    await this.b.shared.put('meta', next.files.get(RATES)!, 'ratesSeen')
    return next
  }
  // Saves the first state of every week. The copies refer to the existing encrypted files, so nothing is uploaded again.
  private async copy(remote: Remote, snap: Snapshot) {
    const dates = [...new Set([...snap.files.keys()].flatMap(p => copyOf(p)?.[1] ?? []))].sort(), now = today(), files = [...snap.files].filter(([p]) => isData(p) || p === LIST || p === RATES)
    this.copied = dates.at(-1) ?? ''
    if (this.copied >= monday(now) || !files.some(([p]) => isData(p))) return
    const old = new Set(expired([...dates, now], now))
    await remote.write(snap.head, new Map<string, Content>([...files.map(([p, id]): [string, Content] => [`backups/${now}/${p}`, { id }]), ...[...snap.files.keys()].filter(p => old.has(copyOf(p)?.[1] ?? '')).map((p): [string, Content] => [p, null])]))
    this.copied = now
  }
  private async open(path: string, id: string): Promise<Rec[]> { const recs = JSON.parse(await unseal(this.key!, path, await this.remote!.read(id))); if (!Array.isArray(recs)) throw new Error(`The file ${path} has an unexpected format.`); return recs.filter(isRec) }
  // All weekly copies with the budgets they contain, the latest first
  async backups(): Promise<Backup[]> {
    if (!this.remote || !this.key) return []
    const out = new Map<string, Set<string>>(), lists = new Map<string, string>()
    for (const [p, id] of (await this.remote.list()).files) { const m = copyOf(p); if (m && isData(m[2])) out.set(m[1], (out.get(m[1]) ?? new Set()).add(ownerOf(m[2])!)); else if (m?.[2] === LIST) lists.set(m[1], id) }
    const names = new Map<string, Map<string, string>>()
    // Equal lists are read once
    for (const id of new Set(lists.values())) names.set(id, new Map((await this.open(LIST, id)).filter(r => (r.k as string) === 'budget' && r.f.name).map(r => [r.id, String(r.f.name[0])])))
    return [...out].map(([date, ids]) => ({ date, budgets: [...ids].map(id => ({ id, name: names.get(lists.get(date) ?? '')?.get(id) ?? this.b.list.name(id) })).sort((x, y) => x.name.localeCompare(y.name)) })).sort((x, y) => (x.date < y.date ? 1 : -1))
  }
  // Content of a weekly copy in the format of a backup file. Photos stay in their own folder and are not part of it.
  async readBackup(date: string, budget: string): Promise<string> {
    if (!this.remote || !this.key) throw new Error('Sync is not connected.')
    const records: Rec[] = []
    let rates: unknown = {}
    for (const [p, id] of (await this.remote.list()).files) { const m = copyOf(p); if (m?.[1] === date && m[2] === RATES) rates = JSON.parse(await unseal(this.key, RATES, await this.remote.read(id))); if (m?.[1] === date && isData(m[2]) && ownerOf(m[2]) === budget) records.push(...await this.open(m[2], id)) }
    if (!records.length) throw new Error('This backup is not available any more.')
    return JSON.stringify({ app: 'budget', version: 1, created: date, records: records.filter(r => !(r.k === 'settings' && r.id === 'bank')), rates, photos: {} })
  }
  // Merges the list of budgets and removes the files of deleted ones
  private async names(remote: Remote, key: CryptoKey, snap: Snapshot) {
    const list = this.b.list, id = snap.files.get(LIST), before = this.seen.get(LIST)
    await list.reload()
    if (id && before !== id) {
      let recs: unknown
      try { recs = JSON.parse(await unseal(key, LIST, await remote.read(id))) } catch (e) { if (e instanceof DOMException || e instanceof SyntaxError) throw new Error(`The file ${LIST} cannot be decrypted.`); throw e }
      if (!Array.isArray(recs)) throw new Error(`The file ${LIST} has an unexpected format.`)
      if (await list.merge(recs.filter(isRec))) { this.moved++; this.rest = true }
      this.seen.set(LIST, id)
    }
    if (list.edits) { const n = list.edits; this.rest = true; snap = await remote.write(snap.head, new Map([[LIST, await seal(key, LIST, JSON.stringify(list.all()))]])); this.seen.set(LIST, snap.files.get(LIST)!); await list.uploaded(n) }
    const gone = [...snap.files.keys()].filter(p => { const o = ownerOf(p); return !!o && list.deleted(o) })
    if (gone.length) snap = await remote.write(snap.head, new Map(gone.map(p => [p, null])))
    if (this.seen.get(LIST) !== before) await this.b.db.put('meta', [...this.seen], 'seen')
    return snap
  }
  // Uploads what is left in budgets that are not open, and removes deleted ones from this device
  private async others(remote: Remote, key: CryptoKey, snap: Snapshot) {
    for (const id of await this.b.list.local()) {
      if (id === this.b.id) continue
      if (this.b.list.deleted(id)) { await Backend.wipe(this.b.name, id); await this.b.list.keep(id, false); continue }
      if (!(await Backend.peek(this.b.name, id)).waiting) continue
      const b = await Backend.open(new Store(), this.b.name, id)
      try { snap = await this.pictures(remote, key, await this.pass(remote, key, snap, b, new Map(await b.db.get('meta', 'seen') ?? [])), b) } finally { await b.close() }
    }
    return snap
  }
  // Exchange of the records of one budget
  private async pass(remote: Remote, key: CryptoKey, snap: Snapshot, b: Backend, seen: Map<string, string>) {
    const moved = this.moved
    for (const [path, id] of snap.files) {
      const shard = shardIn(b, path)
      if (!shard || seen.get(path) === id) continue
      let recs: unknown
      try { recs = JSON.parse(await unseal(key, path, await remote.read(id))) } catch (e) { if (e instanceof DOMException || e instanceof SyntaxError) throw new Error(`The file ${path} cannot be decrypted.`); throw e }
      if (!Array.isArray(recs)) throw new Error(`The file ${path} has an unexpected format.`)
      await b.merge(shard, recs.filter(isRec))
      seen.set(path, id); this.moved++
    }
    const versions = new Map(b.dirty)
    if (versions.size) {
      const files = new Map<string, string>()
      for (const s of versions.keys()) files.set(fileOf(b, s), await seal(key, fileOf(b, s), JSON.stringify(b.shard(s))))
      snap = await remote.write(snap.head, files)
      for (const p of files.keys()) seen.set(p, snap.files.get(p)!)
      await b.uploaded(versions)
    }
    if (versions.size || this.moved !== moved) await b.db.put('meta', [...seen], 'seen')
    return snap
  }
  // Photos follow after the records, so a slow upload does not hold back the amounts
  private async pictures(remote: Remote, key: CryptoKey, snap: Snapshot, b: Backend) {
    const used = new Set(live(b.store.data.tx).flatMap(t => t.photos ?? []))
    if (used.size) for (const id of await b.photos.ids()) if (used.has(id) && !snap.files.has(photoOf(b, id))) snap = await remote.write(snap.head, new Map([[photoOf(b, id), await seal(key, photoOf(b, id), (await b.photos.get(id))!)]]))
    return snap
  }
  // Stores files for the bank job
  private async send(files: Map<string, string>) {
    if (!this.remote) throw new Error('Sync is not connected.')
    for (let i = 0; ; i++) try { await this.remote.write((await this.remote.list()).head, files); return } catch (e) { if (!(e instanceof Conflict) || i === 5) throw e }
  }
  // Photo from this device, otherwise from the repository. Null when it has not been uploaded by the other device yet.
  async photo(id: string): Promise<string | null> {
    const own = await this.b.photos.get(id)
    if (own || !this.remote || !this.key) return own ?? null
    const blob = (await this.remote.list()).files.get(photoOf(this.b, id))
    if (!blob) return null
    const data = await unseal(this.key, photoOf(this.b, id), await this.remote.read(blob))
    await this.b.photos.put(id, data)
    return data
  }
}
