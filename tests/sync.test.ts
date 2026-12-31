import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { Backend } from '../src/data/backend'
import { fetchRates, updateRates } from '../src/data/rates'
import { Clock, mergeRec } from '../src/data/records'
import { GitHubRemote } from '../src/data/remote'
import { Store } from '../src/data/store'
import { Sync } from '../src/data/sync'
import { github } from './github'

let n = 0
const device = async (g: ReturnType<typeof github>, name = `d${n++}`) => { const store = new Store(), b = await Backend.open(store, name), sync = new Sync(b, (r, t) => new GitHubRemote(r, t, g.get), 1000); await sync.start(); return { store, b, sync, name } }
const put = (d: any, id: string, patch: any) => d.store.write([{ kind: 'tx', id, patch }]), join = (d: any, pass = 'correct horse battery', token = 'good') => d.sync.connect('o/data', token, pass)
const state = (d: any) => JSON.stringify([...d.b.recs].sort((a: any, b: any) => (a[0] < b[0] ? -1 : 1)).map(([k, r]: any) => [k, Object.entries(r.f).sort()]))

describe('records', () => {
  it('merges independently of order', () => {
    const a: any = { k: 'tx', id: '1', f: { x: [1, '1'], y: [1, '3'] } }, b: any = { k: 'tx', id: '1', f: { x: [2, '2'], y: [2, '2'], z: [0, '1'] } }
    expect(mergeRec(a, b).rec.f).toEqual(mergeRec(b, a).rec.f)
  })
  it('orders later edits after received ones although the clock is behind', () => { const c = new Clock('a', () => 1000); c.see('000000000009999-0000-b'); expect(c.next() > '000000000009999-0000-b').toBe(true); expect(c.next() > c.next()).toBe(false) })
})

describe('sync', () => {
  it('creates an empty repository, stores no readable data and delivers it to a second device', async () => {
    const g = github(), a = await device(g), b = await device(g)
    put(a, '2026-12-x', { payee: 'Secret shop', amount: -5 }); a.store.write([{ kind: 'account', id: 'q', patch: { name: 'Ærø' } }])
    await join(a); await join(b)
    expect(b.store.data.tx.get('2026-12-x')).toMatchObject({ payee: 'Secret shop', amount: -5 }); expect(b.store.data.account.get('q')!.name).toBe('Ærø')
    expect([...g.blobs.values()].join()).not.toMatch(/Secret|payee/); expect([...g.trees.get(g.commits.get(g.head)!.tree)!.keys()].sort()).toEqual(['README.md', 'data/2026-12.bin', 'data/core.bin', 'vault.json'])
    const w = g.writes; await a.sync.run(); await b.sync.run(); expect(g.writes).toBe(w)
  })
  it('combines offline edits of different fields and survives a restart', async () => {
    const g = github(), a = await device(g), b = await device(g)
    put(a, '2026-12-x', { payee: 'P', memo: '', amount: 1 }); await join(a); await join(b)
    g.online = false
    put(a, '2026-12-x', { payee: 'A' }); put(b, '2026-12-x', { memo: 'B' }); put(b, '2026-11-y', { amount: 7 }); await b.sync.run(); expect(b.sync.state.error).toMatch(/cannot be reached/)
    await b.b.settled(); const again = await device(g, b.name)
    g.online = true
    await a.sync.run(); await again.sync.run(); await a.sync.run()
    expect(a.store.data.tx.get('2026-12-x')).toMatchObject({ payee: 'A', memo: 'B' }); expect(a.store.data.tx.get('2026-11-y')).toMatchObject({ amount: 7 }); expect(state(a)).toBe(state(again))
  })
  it('receives changes through the short check without writing', async () => {
    const g = github(), a = await device(g), b = await device(g)
    await join(a); await join(b); put(a, '2026-12-a', { amount: 1 }); await a.sync.run()
    const w = g.writes, at = b.store.version; await b.sync.check(); expect(b.store.data.tx.get('2026-12-a')!.amount).toBe(1); expect(g.writes).toBe(w); expect(b.store.version).toBeGreaterThan(at)
    const v = b.store.version; await b.sync.check(); expect(b.store.version).toBe(v)
  })
  it('repeats the exchange when another device writes first', async () => {
    const g = github(), a = await device(g), b = await device(g)
    await join(a); await join(b)
    put(a, '2026-12-a', { amount: 1 }); put(b, '2026-12-b', { amount: 2 })
    g.beforePatch = () => b.sync.run()
    await a.sync.run(); await b.sync.run()
    expect(state(a)).toBe(state(b)); expect(a.store.data.tx.size).toBe(2)
  })
  it('keeps edits made during an upload', async () => {
    const g = github(), a = await device(g), b = await device(g)
    await join(a); await join(b); put(a, '2026-12-a', { amount: 1 })
    g.beforePatch = async () => { put(a, '2026-12-a', { amount: 2 }) }
    await a.sync.run(); expect(a.b.dirty.size).toBe(1); await a.sync.run(); await b.sync.run()
    expect(b.store.data.tx.get('2026-12-a')!.amount).toBe(2)
  })
  it('rejects a wrong passphrase, a bad token and a public repository', async () => {
    const g = github(), a = await device(g); await join(a)
    await expect(join(await device(g), 'wrong')).rejects.toThrow(/passphrase/); await expect(join(await device(g), 'x', 'bad')).rejects.toThrow(/token/); await expect(join(await device(github(false)))).rejects.toThrow(/public/)
  })
  it('restores a backup on all devices', async () => {
    const g = github(), a = await device(g), b = await device(g); put(a, '2026-12-a', { amount: 1 }); await join(a); await join(b)
    const file = a.b.backup(); put(b, '2026-12-a', { deleted: true }); put(b, '2026-12-b', { amount: 9 }); await b.sync.run(); await a.sync.run()
    a.b.restore(file); await a.sync.run(); await b.sync.run()
    expect(b.store.data.tx.get('2026-12-a')).toMatchObject({ amount: 1, deleted: false }); expect(b.store.data.tx.get('2026-12-b')!.deleted).toBe(true); expect(() => a.b.restore('{}')).toThrow()
  })
})

describe('exchange rates', () => {
  it('requests ECB rates, stores them and loads only new days afterwards', async () => {
    const urls: URL[] = [], get = (async (u: any) => { urls.push(new URL(u)); return new Response(JSON.stringify([{ date: '2026-12-30', base: 'EUR', quote: 'DKK', rate: 7.46 }, { date: '2026-12-30', base: 'EUR', quote: 'CHF', rate: 0.93 }])) }) as typeof fetch
    const d = await device(github()); d.store.write([{ kind: 'settings', id: 'main', patch: { currency: 'DKK' } }]); await updateRates(d.b, [], false, get); expect(urls.length).toBe(0)
    d.store.write([{ kind: 'account', id: 'c', patch: { name: 'C', currency: 'CHF', kind: 'cash', sort: 0 } }, { kind: 'tx', id: '2024-03-x', patch: { accountId: 'c', date: '2024-03-15', amount: 1 } }])
    await updateRates(d.b, [], false, get); await updateRates(d.b, [], false, get)
    expect(urls.length).toBe(1); expect(Object.fromEntries(urls[0].searchParams)).toMatchObject({ base: 'EUR', quotes: 'DKK,CHF', from: '2024-03-05', providers: 'ECB' }); expect(d.store.rates.rate('CHF', 'DKK', '2026-12-31')).toBeCloseTo(8.0215, 3)
    await updateRates(d.b, [], true, get); expect(urls[1].searchParams.get('from')).toBe('2026-12-23')
    await expect(fetchRates(['CHF'], '2026-01-01', '2026-01-02', (async () => new Response('', { status: 503 })) as any)).rejects.toThrow('503')
  })
})
