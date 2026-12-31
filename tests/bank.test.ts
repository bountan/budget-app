import 'fake-indexeddb/auto'
import { afterAll, describe, expect, it } from 'vitest'
import { bankRows, suggestSince } from '../src/core/bank'
import { addDays, today } from '../src/core/dates'
import { live } from '../src/core/types'
import { Backend } from '../src/data/backend'
import { GitHubRemote } from '../src/data/remote'
import { Store } from '../src/data/store'
import { Sync } from '../src/data/sync'
import { bank, booked, runJob } from './bank'
import { github } from './github'

const banks: ReturnType<typeof bank>[] = [], day = (n: number) => addDays(today(), -n)
afterAll(() => banks.forEach(b => b.close()))
let n = 0
const device = async (g: ReturnType<typeof github>) => { const store = new Store(), b = await Backend.open(store, `bank${n++}`), sync = new Sync(b, (r, t) => new GitHubRemote(r, t, g.get), 1000); await sync.start(); await sync.connect('o/data', 'good', 'correct horse battery'); return { store, b, sync, name: b.db.name } }
const txs = (d: any, account = 'a') => live<any>(d.store.data.tx).filter((t: any) => t.accountId === account).sort((x: any, y: any) => (x.date + x.payee + x.id < y.date + y.payee + y.id ? -1 : 1))
const account = (d: any, id: string, more = {}) => d.store.write([{ kind: 'account', id, patch: { name: id, currency: 'DKK', kind: 'cash', sort: 0, ...more } }])
const approve = async (g: ReturnType<typeof github>, api: ReturnType<typeof bank>, d: any) => {
  await d.sync.bank.connect('l\u00e5n & spar', 'DK', day(300), 'https://o.github.io/budget-app/'); await runJob(g, api); await d.sync.run()
  expect(d.sync.bank.status).toMatchObject({ step: 'login', url: 'https://bank.example/login' }); expect(api.state).toBe(d.sync.bank.link.state)
  await d.sync.bank.code(`${api.state}.code-1`); expect(d.sync.bank.waiting).toBe(true); const log = await runJob(g, api); await d.sync.run(); expect(d.sync.bank.error).toBe(''); expect(d.sync.bank.waiting).toBe(false)
  return log
}
const setup = async () => { const g = github(), api = bank(), a = await device(g); banks.push(api); return { g, api, a } }

describe('bank connection', () => {
  it('connects, assigns and imports on two devices without duplicates', async () => {
    const { g, api, a } = await setup(), b = await device(g)
    api.accounts.one = [booked('r1', day(200), '-50.00', 'Old shop'), booked('r2', day(5), '-120.50', 'Netto', ['Dankort-k\u00f8b']), booked('r3', day(4), '1000.00', 'Employer'), booked(null, day(3), '-20.00', '', ['Bus']), booked(null, day(3), '-20.00', '', ['Bus']), booked('p1', day(1), '-7.00', 'Pending', [], { status: 'PDNG' })]
    account(a, 'a'); a.store.write([{ kind: 'tx', id: `${day(6).slice(0, 7)}-own`, patch: { accountId: 'a', date: day(6), amount: -12050, payee: 'Groceries', categoryId: 'food', review: false } }])
    const log = await approve(g, api, a)
    expect(log).not.toMatch(/Netto|1111|120/)
    expect(a.sync.bank.data!.accounts).toMatchObject([{ id: 'hash-one', name: 'L\u00f8nkonto', digits: '1111', balance: '900.50' }, { id: 'hash-two', digits: '2222' }])
    // Nothing is imported before the assignment
    expect(txs(a)).toHaveLength(1)
    a.store.write([{ kind: 'account', id: 'a', patch: { bankId: 'hash-one', bankSince: day(30) } }]); await a.sync.run()
    expect(txs(a).map((t: any) => [t.payee, t.amount, !!t.review])).toEqual([['Groceries', -12050, false], ['Employer', 100000, true], ['Bus', -2000, true], ['Bus', -2000, true]])
    await a.sync.run(); await b.sync.run(); expect(txs(b)).toEqual(txs(a))
    // Files are readable only with the key of the app
    const text = [...g.blobs.values()].join(); expect(text).not.toMatch(/Netto|Employer|DK0000|nkonto|Opsparing|1111/)
    // Both devices process the next delivery at the same time
    api.accounts.one.push(booked('r4', day(0), '-9.95', 'Kiosk')); await runJob(g, api); await Promise.all([a.sync.run(), b.sync.run()]); await a.sync.run(); await b.sync.run(); await a.sync.run()
    expect(txs(a)).toHaveLength(5); expect(txs(b)).toEqual(txs(a))
    // Deleted and edited entries stay as they are
    const bus = txs(a)[2], kiosk = txs(a)[4]; a.store.write([{ kind: 'tx', id: bus.id, patch: { deleted: true } }, { kind: 'tx', id: kiosk.id, patch: { payee: 'Snack', review: false } }]); await a.sync.run(); await runJob(g, api); await b.sync.run(); await a.sync.run()
    expect(txs(b)).toHaveLength(4); expect(txs(b).at(-1)).toMatchObject({ payee: 'Snack', review: false }); expect(txs(a)).toEqual(txs(b))
  })
  it('keeps entries after renewal with changed references, and after a restart', async () => {
    const { g, api, a } = await setup()
    api.accounts.one = [booked('r1', day(9), '-1.00', 'A'), booked('r2', day(8), '-2.00', 'B')]; account(a, 'a', { bankId: 'hash-one', bankSince: day(30) }); await approve(g, api, a); expect(txs(a)).toHaveLength(2)
    api.accounts.one = [booked('x1', day(9), '-1.00', 'A'), booked('x2', day(8), '-2.00', 'B'), booked('x3', day(7), '-2.00', 'C')]; await approve(g, api, a); expect(txs(a).map((t: any) => t.payee)).toEqual(['A', 'B', 'C'])
    await a.b.settled(); const store = new Store(), b = await Backend.open(store, a.name), sync = new Sync(b, (r, t) => new GitHubRemote(r, t, g.get), 1000); await sync.start()
    expect(sync.bank.data!.accounts).toHaveLength(2); expect(txs({ store })).toHaveLength(3)
  })
  it('joins both sides of a transfer between two connected accounts', async () => {
    const { g, api, a } = await setup()
    api.accounts.one = [booked('r1', day(2), '-500.00', 'Opsparing'), booked('r2', day(2), '-3.00', 'Shop')]; api.accounts.two = [booked('q1', day(2), '500.00', 'L\u00f8nkonto')]
    account(a, 'a', { bankId: 'hash-one', bankSince: day(30) }); account(a, 'c', { bankId: 'hash-two', bankSince: day(30) }); await approve(g, api, a)
    const [out] = txs(a), [into] = txs(a, 'c'); expect(out.transferId).toBe(into.id); expect(into.transferId).toBe(out.id); expect(out).toMatchObject({ categoryId: null, amount: -50000 }); expect(txs(a)[1].transferId).toBeUndefined()
  })
  it('reports failures, limits and the end of the approval', async () => {
    const { g, api, a } = await setup()
    await a.sync.bank.connect('Unknown', 'DK', day(9), 'https://x/'); await runJob(g, api); await a.sync.run(); expect(a.sync.bank.status!.error).toMatch(/Danske Bank, L\u00e5n & Spar Bank/)
    await a.sync.bank.fetchNow(); await runJob(g, api, { APP_ID: '', APP_KEY: '' }); await a.sync.run(); expect(a.sync.bank.status!.error).toMatch(/secrets/); expect(a.sync.bank.expired).toBe(false)
    await expect(a.sync.bank.code('wrong.code')).rejects.toThrow(/does not belong/)
    await approve(g, api, a); expect(a.sync.bank.daysLeft).toBe(89)
    api.fail = { status: 429, error: 'ASPSP_RATE_LIMIT_EXCEEDED' }; await runJob(g, api); await a.sync.run(); expect(a.sync.bank.status).toMatchObject({ step: 'error', limit: true, expired: false }); expect(a.sync.bank.data!.accounts).toHaveLength(2)
    api.fail = null; api.session = 'other'; await runJob(g, api); await a.sync.run(); expect(a.sync.bank.expired).toBe(true)
    await approve(g, api, a); expect(a.sync.bank.expired).toBe(false)
  })
  it('stays out of backups and ends completely', async () => {
    const { g, api, a } = await setup(), link = () => a.store.data.settings.get('bank')?.link
    account(a, 'a', { bankId: 'hash-one', bankSince: day(30) }); await approve(g, api, a)
    const file = await a.b.backup(); expect(file).not.toMatch(/privateKey/); await a.b.restore(file); expect(link()).toBeTruthy()
    await a.sync.bank.stop(); expect(link()).toBeNull(); expect(a.store.data.account.get('a')!.bankId).toBeNull(); await runJob(g, api); await a.sync.run()
    expect(api.session).toBe(''); expect([...g.trees.get(g.commits.get(g.head)!.tree)!.keys()].filter(p => p.startsWith('bank/')).sort()).toEqual(['bank/request.json', 'bank/state.json', 'bank/status.json'])
  })
  it('suggests the first day and ignores references that repeat', () => {
    const s = new Store(); s.write([{ kind: 'account', id: 'a', patch: { currency: 'DKK' } }]); expect(suggestSince(s.data, 'a')).toBe(day(30))
    s.write([{ kind: 'tx', id: '1', patch: { accountId: 'a', date: day(3), amount: 1, starting: true } }]); expect(suggestSince(s.data, 'a')).toBe(day(2))
    s.write([{ kind: 'tx', id: '2', patch: { accountId: 'a', date: day(1), amount: 1 } }]); expect(suggestSince(s.data, 'a')).toBe(day(1))
    const t = { amount: '1', currency: 'DKK', side: null, date: '2026-01-01', name: 'X', text: [] }; expect(bankRows({ id: '', name: '', digits: '', currency: 'DKK', balance: null, transactions: [{ ...t, ref: 'a' }, { ...t, ref: 'a' }, { ...t, ref: 'b', currency: 'EUR' }] }, 'DKK', '2026-01-01').map(r => r.bankId)).toEqual([undefined, undefined])
  })
})
