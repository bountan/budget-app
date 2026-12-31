import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Backend } from '../src/data/backend'
import { fetchRates, updateRates } from '../src/data/rates'
import { HOME } from '../src/data/budgets'
import { Clock, mergeRec } from '../src/data/records'
import { GitHubRemote } from '../src/data/remote'
import { Store } from '../src/data/store'
import { Sync, expired } from '../src/data/sync'
import { addDays, monthRange } from '../src/core/dates'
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
    expect([...g.blobs.values()].join()).not.toMatch(/Secret|payee/); expect([...g.trees.get(g.commits.get(g.head)!.tree)!.keys()].filter(p => !p.startsWith('backups/')).sort()).toEqual(['README.md', 'data/2026-12.bin', 'data/core.bin', 'vault.json'])
    const w = g.writes; await a.sync.run(); await b.sync.run(); expect(g.writes).toBe(w)
  })
  it('reads tags from stored, imported and received memos', async () => {
    const g = github(), a = await device(g), b = await device(g), at = (d: any, id: string) => d.store.data.tx.get(id)
    // An entry from before tags were read is found at the next start
    a.store.onWrite = () => {}; const old = { k: 'tx', id: '2026-12-old', f: { memo: ['#ham27 | FX[-19.00EUR>-141.00DKK#261231]', '000000000000001-0000-a'], amount: [-5, '000000000000001-0000-a'] } }
    await a.b.db.put('recs', old as any, 'tx|2026-12-old'); await a.b.settled(); const c = await device(g, a.name)
    expect(at(c, '2026-12-old')).toMatchObject({ memo: 'FX[-19.00EUR>-141.00DKK#261231]', tags: ['ham27'] }); expect(c.store.past).toEqual([])
    put(c, '2026-12-new', { memo: 'Bus #HAM27', amount: -1 }); await Promise.resolve(); expect(at(c, '2026-12-new')).toMatchObject({ memo: 'Bus', tags: ['ham27'] })
    // A device that still holds the old text does not bring back a tag that was removed elsewhere
    await join(c); c.store.write([{ kind: 'tx', id: '2026-12-old', patch: { tags: [] } }]); await c.sync.run()
    await b.b.merge('2026-12', [old as any]); expect(at(b, '2026-12-old').tags).toEqual(['ham27']); await b.sync.connect('o/data', 'good', 'correct horse battery', 'merge'); await b.sync.run(); await c.sync.run()
    expect([at(b, '2026-12-old').tags, at(c, '2026-12-old').tags]).toEqual([[], []]); expect(state(b)).toBe(state(c)); const w = g.writes; await b.sync.run(); await c.sync.run(); expect(g.writes).toBe(w)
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
  it('keeps a manual edit when another device enters the same planned transaction later', async () => {
    const g = github(), a = await device(g), b = await device(g)
    a.store.write([{ kind: 'account', id: 'k', patch: { name: 'K', currency: 'DKK', kind: 'cash' } }, { kind: 'schedule', id: 's', patch: { accountId: 'k', payee: 'Rent', memo: '', amount: -100, start: '2026-01-01', categoryId: null, every: 'once' } }]); await join(a); await join(b)
    a.b.enterDue('2026-01-01'); const id = [...a.store.data.tx.keys()][0]; put(a, id, { amount: -120, review: false }); await a.sync.run()
    b.b.enterDue('2026-01-02'); await b.sync.run(); await a.sync.run()
    expect(b.store.data.tx.get(id)).toMatchObject({ amount: -120, review: false }); expect(state(a)).toBe(state(b))
  })
  it('reaches the same state when automatic entries differ', () => {
    const r = (v: number): any => ({ k: 'tx', id: '1', f: { amount: [v, '1'] } }); expect(mergeRec(r(1), r(2)).rec.f).toEqual(mergeRec(r(2), r(1)).rec.f); expect(mergeRec(r(2), r(1))).toMatchObject({ changed: false, ahead: true })
  })
  it('asks before two separate budgets are combined', async () => {
    const g = github(), a = await device(g), b = await device(g), own = (d: any, id: string) => d.store.write([{ kind: 'settings', id: 'main', patch: { currency: id } }, { kind: 'account', id, patch: { name: id, currency: 'DKK', kind: 'cash' } }])
    own(a, 'CHF'); await join(a); own(b, 'DKK'); await expect(join(b)).rejects.toThrow(/both/); expect(b.sync.state.on).toBe(false)
    await b.sync.connect('o/data', 'good', 'correct horse battery', 'replace'); expect([...b.store.data.account.keys()]).toEqual(['CHF']); expect(b.store.data.settings.get('main')!.currency).toBe('CHF')
    const c = await device(g); own(c, 'SEK'); await c.sync.connect('o/data', 'good', 'correct horse battery', 'merge'); await a.sync.run(); expect([...a.store.data.account.keys()].sort()).toEqual(['CHF', 'SEK']); expect(a.store.data.settings.get('main')!.currency).toBe('CHF'); expect(state(a)).toBe(state(c))
    const again = await device(g, b.name); expect(again.store.data.account.size).toBe(2)
  })
  it('takes over the budget when the new device only has settings', async () => {
    const g = github(), a = await device(g), b = await device(g); a.store.write([{ kind: 'settings', id: 'main', patch: { currency: 'CHF' } }]); await join(a); b.store.write([{ kind: 'settings', id: 'main', patch: { currency: 'DKK' } }]); await join(b); await a.sync.run()
    expect([a, b].map(d => d.store.data.settings.get('main')!.currency)).toEqual(['CHF', 'CHF'])
  })
  it('exchanges encrypted receipt photos', async () => {
    const g = github(), a = await device(g), b = await device(g), photo = 'data:image/jpeg;base64,U2VjcmV0'; await join(a); await join(b)
    await a.b.photos.put('p1', photo); await a.b.photos.put('unused', photo); put(a, '2026-12-a', { amount: 1, photos: ['p1'] }); await a.sync.run(); await b.sync.run()
    expect(await b.sync.photo('p1')).toBe(photo); expect(await b.b.photos.get('p1')).toBe(photo); expect(await b.sync.photo('unused')).toBeNull()
    expect([...g.trees.get(g.commits.get(g.head)!.tree)!.keys()].filter(k => k.startsWith('photos/'))).toEqual(['photos/p1.bin']); expect([...g.blobs.values()].join()).not.toContain('U2VjcmV0')
    const w = g.writes; await a.sync.run(); await b.sync.run(); expect(g.writes).toBe(w)
  })
  it('separates missing connections from failures and accepts a new token', async () => {
    const g = github(), a = await device(g); await join(a); g.online = false; await a.sync.run(); expect(a.sync.state.offline).toBe(true); g.online = true; await a.sync.check(); expect(a.sync.state).toMatchObject({ error: '', offline: false })
    await expect(a.sync.renew('bad')).rejects.toThrow(/token/); expect((await a.sync.config())!.token).toBe('good'); await a.sync.renew('good'); expect(a.sync.state.error).toBe('')
  })
  it('restores a backup on all devices', async () => {
    const g = github(), a = await device(g), b = await device(g); put(a, '2026-12-a', { amount: 1 }); await join(a); await join(b)
    const file = await a.b.backup(); put(b, '2026-12-a', { deleted: true }); put(b, '2026-12-b', { amount: 9 }); await b.sync.run(); await a.sync.run()
    await a.b.restore(file); await a.sync.run(); await b.sync.run()
    expect(b.store.data.tx.get('2026-12-a')).toMatchObject({ amount: 1, deleted: false }); expect(b.store.data.tx.get('2026-12-b')!.deleted).toBe(true); await expect(a.b.restore('{}')).rejects.toThrow()
  })
})

describe('several budgets', () => {
  const files = (g: any) => [...g.trees.get(g.commits.get(g.head)!.tree)!.keys()].filter((p: any) => !p.startsWith('backups/')).sort() as string[], main = (d: any, currency: string) => d.store.write([{ kind: 'settings', id: 'main', patch: { currency } }])
  // Opens another budget on the same device, as the app does
  const open = async (g: any, d: any, id: string) => { d.sync.close(); d.b.detach(); await d.b.settled(); const store = d.store, b = await Backend.open(store, d.name, l => l.pick(id)), sync = new Sync(b, (r, t) => new GitHubRemote(r, t, g.get), 1000); await sync.start(); return { store, b, sync, name: d.name } }
  it('keeps budgets apart and delivers all of them to a second device', async () => {
    const g = github(); let a = await device(g), b = await device(g); main(a, 'DKK'); put(a, '2026-12-a', { payee: 'First', amount: 1 }); await join(a); await join(b)
    await a.b.list.rename('two', 'Zweit'); a = await open(g, a, 'two'); expect(a.store.data.tx.size).toBe(0); expect(a.store.past).toEqual([]); main(a, 'CHF'); put(a, '2026-12-b', { payee: 'Second', amount: 2, photos: ['p'] }); await a.b.photos.put('p', 'data:image/jpeg;base64,U2Vj'); await a.sync.run()
    expect(files(g).filter(f => f.startsWith('budgets/'))).toEqual(['budgets/list.bin', 'budgets/two/data/2026-12.bin', 'budgets/two/data/core.bin', 'budgets/two/photos/p.bin']); expect([...g.blobs.values()].join()).not.toMatch(/Zweit|Second/)
    await b.sync.run(); expect(b.store.data.tx.size).toBe(1); expect(b.b.list.items()).toEqual([{ id: HOME, name: 'My budget' }, { id: 'two', name: 'Zweit' }])
    b = await open(g, b, 'two'); expect([...b.store.data.tx.values()].map(t => t.payee)).toEqual(['Second']); expect(b.store.data.settings.get('main')!.currency).toBe('CHF'); expect(await b.sync.photo('p')).toContain('base64'); expect(state(a)).toBe(state(b))
    const w = g.writes; await a.sync.run(); await b.sync.run(); expect(g.writes).toBe(w); b = await open(g, b, HOME); expect([...b.store.data.tx.values()].map(t => t.payee)).toEqual(['First'])
  })
  it('uploads changes of a budget that was closed before the upload', async () => {
    const g = github(); let a = await device(g); const b = await device(g); await join(a); await join(b); g.online = false; put(a, '2026-12-a', { amount: 5 }); await a.b.list.rename('two', 'T'); a = await open(g, a, 'two'); expect(a.sync.state.offline).toBe(true)
    g.online = true; await a.sync.run(); await b.sync.run(); expect(b.store.data.tx.get('2026-12-a')!.amount).toBe(5); expect(a.store.data.tx.size).toBe(0)
  })
  it('finishes a running exchange without touching the next budget', async () => {
    const g = github(); let a = await device(g); const b = await device(g); await join(a); await join(b); put(b, '2026-12-b', { amount: 3 }); await b.sync.run(); await a.b.list.rename('two', 'T')
    put(a, '2026-12-a', { amount: 1 }); const old = a, running = a.sync.run(); a = await open(g, a, 'two'); await running; expect(a.store.data.tx.size).toBe(0); expect(old.b.store.data.tx.size).toBe(2); a = await open(g, a, HOME); expect(a.store.data.tx.size).toBe(2)
  })
  it('deletes a budget on all devices, also the first one', async () => {
    const g = github(); let a = await device(g), b = await device(g); put(a, '2026-12-a', { amount: 1 }); await join(a); await join(b); await a.b.list.rename('two', 'T'); a = await open(g, a, 'two'); put(a, '2026-12-b', { amount: 2 }); await a.sync.run(); let gone = 0; b.sync.onGone = () => { gone++ }
    await a.b.list.remove(HOME); await a.sync.run(); expect(files(g).filter(f => /^(data|photos)/.test(f))).toEqual([]); expect(a.store.data.tx.size).toBe(1); expect((await Backend.peek(a.name, HOME)).filled).toBe(false)
    await b.sync.run(); expect(gone).toBe(1); b = await open(g, b, HOME); expect(b.b.id).toBe('two'); expect(b.store.data.tx.size).toBe(1); expect((await Backend.peek(b.name, HOME)).filled).toBe(false); expect(b.sync.state.error).toBe('')
    let c = await device(g), away = 0; c.sync.onGone = () => { away++ }; await join(c); expect(away).toBeGreaterThan(0); c = await open(g, c, HOME); expect(c.b.id).toBe('two'); expect(state(c)).toBe(state(b))
  })
  it('connects a device that has several budgets of its own', async () => {
    const g = github(); let a = await device(g); main(a, 'DKK'); put(a, '2026-12-a', { amount: 1 }); await a.b.list.rename('two', 'T'); a = await open(g, a, 'two'); main(a, 'CHF'); put(a, '2026-12-b', { amount: 2 }); await join(a)
    expect(files(g).filter(f => f.endsWith('.bin'))).toHaveLength(5); const c = await device(g); put(c, '2026-12-c', { amount: 9 }); await expect(join(c)).rejects.toThrow(/both/); await c.sync.connect('o/data', 'good', 'correct horse battery', 'replace'); expect(c.b.list.items()).toHaveLength(2); expect([...c.store.data.tx.keys()]).toEqual(['2026-12-a'])
  })
})

describe('weekly backup', () => {
  it('keeps twelve weeks and then the last copy of each month without limit', () => {
    let kept: string[] = [], day = '2027-01-04'
    for (let i = 0; i < 520; i++) { kept.push(day); const gone = expired(kept, day); kept = kept.filter(d => !gone.includes(d)); day = addDays(day, 7) }
    const now = kept.at(-1)!, old = kept.filter(d => d <= addDays(now, -84)), months = old.map(d => d.slice(0, 7))
    expect(kept.filter(d => d > addDays(now, -84))).toHaveLength(12); expect(new Set(months).size).toBe(months.length); expect(months[0]).toBe('2027-01'); expect(months).toEqual(monthRange('2027-01', months.at(-1)!)); expect(old.every(d => addDays(d, 7).slice(0, 7) !== d.slice(0, 7))).toBe(true)
    // A single copy of a month stays, also after a long break
    expect(expired(['2027-01-04', '2027-03-01', '2027-03-08'], '2028-06-01')).toEqual(['2027-03-01'])
  })
  afterEach(() => { vi.useRealTimers() })
  it('copies all budgets once a week, thins them out to one per month and restores them', async () => {
    vi.useFakeTimers({ toFake: ['Date'] }); const at = (d: string) => vi.setSystemTime(new Date(`${d}T12:00:00`)), g = github(), copies = () => [...g.trees.get(g.commits.get(g.head)!.tree)!.keys()].filter(p => p.startsWith('backups/')).sort()
    at('2027-01-06'); const a = await device(g), b = await device(g); put(a, '2027-01-a', { amount: 1 }); await join(a); await join(b); expect(copies()).toEqual(['backups/2027-01-06/data/2027-01.bin', 'backups/2027-01-06/data/core.bin'].filter(p => copies().includes(p))); expect(a.sync.copied).toBe('2027-01-06')
    // Sunday belongs to the same week, both devices together make one copy on Monday
    at('2027-01-10'); let w = g.writes; await a.sync.run(); expect(g.writes).toBe(w); at('2027-01-11'); g.beforePatch = () => b.sync.run(); await a.sync.run(); expect(g.writes).toBe(w + 1); await b.sync.run(); expect(g.writes).toBe(w + 1); expect(b.sync.copied).toBe('2027-01-11')
    // A second budget is part of the copy although it is not open
    await a.b.list.rename('two', 'Second'); const two = await Backend.open(new Store(), a.name, 'two'); two.store.write([{ kind: 'tx', id: '2027-01-z', patch: { amount: 7 } }]); await two.settled(); await two.close(); put(a, '2027-01-a', { amount: 2 }); put(a, '2027-01-n', { amount: 3 }); await a.sync.run()
    at('2027-01-20'); await a.sync.run(); expect((await b.sync.backups()).map(x => [x.date, x.budgets.map(y => y.name)])).toEqual([['2027-01-20', ['My budget', 'Second']], ['2027-01-11', ['My budget']], ['2027-01-06', ['My budget']]])
    await b.sync.run(); await b.b.restore(await b.sync.readBackup('2027-01-11', HOME)); await b.sync.run(); await a.sync.run(); expect(a.store.data.tx.get('2027-01-a')!.amount).toBe(1); expect(a.store.data.tx.get('2027-01-n')!.deleted).toBe(true); expect(state(a)).toBe(state(b))
    // The copy of a deleted budget stays readable
    await a.b.list.remove('two'); await a.sync.run(); expect(Backend.changes(await b.sync.readBackup('2027-01-20', 'two'))).toEqual([{ kind: 'tx', id: '2027-01-z', patch: { deleted: false, amount: 7 } }])
    for (let i = 0; i < 14; i++) { vi.setSystemTime(Date.now() + 7 * 86400000); await a.sync.run() } const left = await a.sync.backups(); expect(left.map(x => x.date).reverse()).toEqual(['2027-01-27', '2027-02-10', '2027-02-17', '2027-02-24', '2027-03-03', '2027-03-10', '2027-03-17', '2027-03-24', '2027-03-31', '2027-04-07', '2027-04-14', '2027-04-21', '2027-04-28']); expect(Backend.changes(await a.sync.readBackup('2027-01-27', HOME)).length).toBeGreaterThan(0); expect(a.sync.state.error).toBe(''); await expect(a.sync.readBackup('2027-01-06', HOME)).rejects.toThrow(/not available/)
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
