// Exchange of encrypted files between devices.
import type { Backend } from './backend'
import { deriveKey, fromBase64, seal, toBase64, unseal } from './crypto'
import { isRec } from './records'
import { Conflict, GitHubRemote, Remote } from './remote'

export interface SyncConfig { repo: string; token: string; key: CryptoKey }
export type SyncState = { on: boolean; busy: boolean; error: string; at: string }
const VAULT = 'vault.json', fileOf = (shard: string) => `data/${shard}.bin`, shardIn = (path: string) => path.match(/^data\/(core|\d{4}-\d{2})\.bin$/)?.[1]

export class Sync {
  state: SyncState = { on: false, busy: false, error: '', at: '' }
  onState: () => void = () => {}
  private remote: Remote | null = null
  private key: CryptoKey | null = null
  // Content id of each file that has already been merged
  private seen = new Map<string, string>()
  private timer: ReturnType<typeof setTimeout> | undefined
  private running = false
  private again = false
  // Counts merged files
  private moved = 0
  constructor(private b: Backend, private make: (repo: string, token: string) => Remote = (r, t) => new GitHubRemote(r, t), private iterations = 600000) {}
  private set(p: Partial<SyncState>) { this.state = { ...this.state, ...p }; this.onState() }

  async start() {
    const c: SyncConfig | undefined = await this.b.db.get('meta', 'sync')
    this.b.onDirty = () => this.soon()
    if (!c) return
    this.remote = this.make(c.repo, c.token); this.key = c.key; this.seen = new Map(await this.b.db.get('meta', 'seen') ?? [])
    this.set({ on: true, at: (await this.b.db.get('meta', 'syncedAt')) ?? '' })
    await this.run()
  }
  async config() { return (await this.b.db.get('meta', 'sync')) as SyncConfig | undefined }

  // Checks access and passphrase, creates the key file on first use, then runs the first exchange
  async connect(repo: string, token: string, passphrase: string) {
    const remote = this.make(repo, token)
    let key: CryptoKey | null = null
    for (let i = 0; i < 3 && !key; i++) {
      const snap = await remote.list(), id = snap.files.get(VAULT)
      if (id) {
        const v = JSON.parse(await remote.read(id)), k = await deriveKey(passphrase, fromBase64(v.salt), v.iterations)
        try { await unseal(k, VAULT, v.check) } catch { throw new Error('The passphrase does not match the data in this repository.') }
        key = k
      } else {
        if ([...snap.files.keys()].some(shardIn)) throw new Error('The key file vault.json is missing in the repository.')
        const salt = crypto.getRandomValues(new Uint8Array(16)), k = await deriveKey(passphrase, salt, this.iterations)
        const v = { version: 1, kdf: 'PBKDF2-SHA256', cipher: 'AES-256-GCM', iterations: this.iterations, salt: toBase64(salt), check: await seal(k, VAULT, 'budget') }
        try { await remote.write(snap.head, new Map([[VAULT, JSON.stringify(v, null, 1)]])); key = k } catch (e) { if (!(e instanceof Conflict)) throw e }
      }
    }
    if (!key) throw new Error('Another device is writing at the moment. Please retry.')
    this.remote = remote; this.key = key; this.seen = new Map()
    await this.b.db.put('meta', { repo, token, key } satisfies SyncConfig, 'sync'); await this.b.db.put('meta', [], 'seen')
    await this.b.markAll()
    this.set({ on: true, error: '', at: '' })
    await this.run()
    if (this.state.error) throw new Error(this.state.error)
  }
  async disconnect() {
    clearTimeout(this.timer); this.remote = null; this.key = null; this.seen = new Map()
    await this.b.db.delete('meta', 'sync'); await this.b.db.delete('meta', 'seen')
    this.set({ on: false, error: '', at: '' })
  }
  // Collects edits for some seconds so that one upload covers several of them
  soon(ms = 8000) { if (this.remote) { clearTimeout(this.timer); this.timer = setTimeout(() => this.run(), ms) } }

  // Looks for changes of other devices. The display only changes when something was exchanged or failed.
  async check() { if (this.remote && !this.running) await this.run(!this.b.dirty.size) }

  async run(quiet = false) {
    if (!this.remote || !this.key) return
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
      else { await this.b.db.put('meta', at, 'syncedAt'); this.set({ busy: false, error: '', at }) }
    } catch (e) { this.set({ busy: false, error: e instanceof Error ? e.message : String(e) }); if (this.b.dirty.size) this.soon(60000) }
    this.running = false
    if (this.again) { this.again = false; this.soon(1000) }
  }
  private async exchange(remote: Remote, key: CryptoKey) {
    const moved = this.moved, snap = await remote.list()
    for (const [path, id] of snap.files) {
      const shard = shardIn(path)
      if (!shard || this.seen.get(path) === id) continue
      let recs: unknown
      try { recs = JSON.parse(await unseal(key, path, await remote.read(id))) } catch (e) { if (e instanceof DOMException || e instanceof SyntaxError) throw new Error(`The file ${path} cannot be decrypted.`); throw e }
      if (!Array.isArray(recs)) throw new Error(`The file ${path} has an unexpected format.`)
      await this.b.merge(shard, recs.filter(isRec))
      this.seen.set(path, id); this.moved++
    }
    const versions = new Map(this.b.dirty)
    if (versions.size) {
      const files = new Map<string, string>()
      for (const s of versions.keys()) files.set(fileOf(s), await seal(key, fileOf(s), JSON.stringify(this.b.shard(s))))
      const next = await remote.write(snap.head, files)
      for (const p of files.keys()) this.seen.set(p, next.files.get(p)!)
      await this.b.uploaded(versions)
    }
    if (versions.size || this.moved !== moved) await this.b.db.put('meta', [...this.seen], 'seen')
  }
}
