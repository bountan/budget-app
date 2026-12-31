// Exchange with the job in the data repository that talks to the bank.
import { BankData, bankChanges } from '../core/bank'
import { BankLink } from '../core/types'
import type { Backend } from './backend'
import { fromBase64, toBase64 } from './crypto'
import { autoStamp } from './records'
import type { Remote, Snapshot } from './remote'
import { newId } from './store'

export const REQUEST = 'bank/request.json', STATUS = 'bank/status.json', FIRST = 'bank/first.bin', RESULTS = [FIRST, 'bank/data.bin']
export interface BankStatus { request: string | null; at: string; until: string | null; step: 'login' | 'ready' | 'error' | 'off'; url?: string; error?: string; expired?: boolean; limit?: boolean }

const RSA = { name: 'RSA-OAEP', hash: 'SHA-256' }
export async function createKeys() {
  const k = await crypto.subtle.generateKey({ ...RSA, modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]) }, true, ['encrypt', 'decrypt'])
  return { publicKey: toBase64(new Uint8Array(await crypto.subtle.exportKey('spki', k.publicKey))), privateKey: await crypto.subtle.exportKey('jwk', k.privateKey) }
}
export async function openResult(link: BankLink, text: string): Promise<BankData> {
  const s = JSON.parse(text), own = await crypto.subtle.importKey('jwk', link.privateKey, RSA, false, ['decrypt'])
  const key = await crypto.subtle.importKey('raw', await crypto.subtle.decrypt(RSA, own, fromBase64(s.key) as BufferSource), 'AES-GCM', false, ['decrypt'])
  const data = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(s.iv) as BufferSource }, key, fromBase64(s.data) as BufferSource)
  return JSON.parse(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'))).text())
}

interface Stored { ids: Record<string, string>; status: BankStatus | null; results: Record<string, BankData> }
const nothing = (): Stored => ({ ids: {}, status: null, results: {} })
// Requests to the job, its answers, and the import into the assigned accounts
export class Bank {
  private kept = nothing()
  private done = ''
  error = ''
  constructor(private b: Backend, private send: (files: Map<string, string>) => Promise<void>) {}
  get link() { return this.b.store.data.settings.get('bank')?.link ?? null }
  get status() { return this.link ? this.kept.status : null }
  // The latest delivery holds the current balances, the first one the names of the accounts
  get data(): BankData | null {
    const last = this.link && Object.values(this.kept.results).sort((x, y) => (x.at < y.at ? 1 : -1))[0], names = this.kept.results[FIRST]?.accounts ?? []
    return last ? { ...last, accounts: last.accounts.map(x => { const n = names.find(y => y.id === x.id); return { ...x, name: n?.name ?? '', digits: n?.digits ?? '', currency: n?.currency ?? x.currency ?? '' } }) } : null
  }
  get waiting() { return !!this.link && this.kept.status?.request !== this.link.request }
  // Days until the approval ends. Null without an approval.
  get daysLeft() { const u = this.status?.until; return this.link && u ? Math.floor((Date.parse(u) - Date.now()) / 86400000) : null }
  get expired() { return !!this.link && !this.waiting && (!!this.status?.expired || (this.daysLeft ?? 0) < 0) }
  async load() { this.kept = (await this.b.db.get('meta', 'bank')) ?? nothing() }
  async forget() { this.kept = nothing(); this.done = ''; this.error = ''; await this.b.db.delete('meta', 'bank') }

  private async request(type: BankLink['type'], more: Record<string, unknown>, link: Partial<BankLink> = {}) {
    const next = { ...(this.link ?? { ...(await createKeys()), state: '', since: '' }), ...link, type, request: newId(), sent: new Date().toISOString() } as BankLink
    await this.send(new Map([[REQUEST, JSON.stringify({ id: next.request, type, publicKey: next.publicKey, ...more }).replace(/[\u007f-\uffff]/g, c => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)]]))
    this.b.store.enter([{ kind: 'settings', id: 'bank', patch: { link: next } }])
  }
  connect(bank: string, country: string, since: string, redirect: string) { const state = newId(); return this.request('connect', { bank, country, state, redirect }, { state, since }) }
  // Accepts the text "state.code" shown by a browser without this budget
  async code(text: string) {
    const [state, ...rest] = text.trim().split('.'), code = rest.join('.')
    if (!this.link || state !== this.link.state || !code) throw new Error('This code does not belong to the current connection request.')
    await this.request('code', { code, since: this.link.since }, { state: '' })
  }
  fetchNow() { return this.request('fetch', {}) }
  async stop() {
    await this.request('stop', {})
    this.b.store.enter([{ kind: 'settings', id: 'bank', patch: { link: null } }, ...[...this.b.store.data.account.values()].filter(a => a.bankId).map(a => ({ kind: 'account' as const, id: a.id, patch: { bankId: null, bankSince: null } }))])
    await this.forget()
  }

  // Runs after every successful exchange. Returns whether something visible has changed.
  async update(remote: Remote, snap: Snapshot, moved: boolean) {
    const link = this.link, before = this.error
    if (!link) { if (Object.keys(this.kept.ids).length) await this.forget(); return false }
    let changed = false
    try {
      for (const path of [STATUS, ...RESULTS]) {
        const id = snap.files.get(path)
        if (!id && this.kept.ids[path]) { delete this.kept.ids[path]; delete this.kept.results[path]; changed = true }
        if (!id || this.kept.ids[path] === id) continue
        const text = await remote.read(id)
        if (path === STATUS) this.kept.status = JSON.parse(text); else this.kept.results[path] = await openResult(link, text)
        this.kept.ids[path] = id; changed = true
      }
      this.error = ''
    } catch (e) { this.error = e instanceof DOMException || e instanceof SyntaxError ? 'The files of the bank connection cannot be read.' : e instanceof Error ? e.message : String(e) }
    if (changed) await this.b.db.put('meta', this.kept, 'bank')
    const state = JSON.stringify([this.kept.ids, [...this.b.store.data.account.values()].map(a => [a.id, a.bankId, a.bankSince, a.deleted])])
    if (moved || state !== this.done) {
      for (const path of RESULTS) if (this.kept.results[path]) {
        const c = bankChanges(this.b.store.data, this.kept.results[path])
        if (c.length) { this.b.store.enter(c.map(({ auto, step, ...w }) => ({ ...w, ...(auto ? { at: autoStamp(auto, step) } : {}) }))); changed = true }
      }
      this.done = state
    }
    return changed || before !== this.error
  }
}

// The bank sends the browser back to the app with a one-time code in the address
export interface Approval { code: string; state: string; error: string }
export function takeApproval(): Approval | null {
  const q = new URLSearchParams(location.search)
  if (!q.has('state') || !(q.has('code') || q.has('error'))) return null
  history.replaceState(null, '', location.pathname)
  return { code: q.get('code') ?? '', state: q.get('state')!, error: q.get('error_description') ?? q.get('error') ?? '' }
}
