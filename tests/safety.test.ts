import 'fake-indexeddb/auto'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { today } from '../src/core/dates'
import { Cell } from '../src/core/export'
import { budgetTables, toWorkbook } from '../src/core/workbook'
import { unzip } from '../src/core/zip'
import { Backend } from '../src/data/backend'
import { HOME } from '../src/data/budgets'
import { demoChanges, demoRates } from '../src/data/demo'
import { keepRates, updateRates } from '../src/data/rates'
import { GitHubRemote } from '../src/data/remote'
import { Store } from '../src/data/store'
import { Sync } from '../src/data/sync'
import { github } from './github'

let n = 0
const PASS = 'correct horse battery', device = async (g = github()) => { const store = new Store(), b = await Backend.open(store, `safe${n++}`), sync = new Sync(b, (r, t) => new GitHubRemote(r, t, g.get), 1000); await sync.start(); return { store, b, sync } }
// Everything the app calculates: every category in every month, balances and converted entries
const result = (s: Store) => { const b = s.budget(); expect(b.missing).toEqual([]); return JSON.stringify([[...b.months.values()].map(m => ({ ...m, cats: [...m.cats].sort() })), [...b.balances].sort(), b.flows.map(f => [f.tx.id, f.categoryId, f.amount]).sort()]) }
const filled = async (g?: ReturnType<typeof github>) => {
  const d = await device(g); await keepRates(d.b.shared, demoRates()); await d.b.takeRates(demoRates()); d.store.setRates(demoRates()); d.store.write(demoChanges())
  const a = [...d.store.data.account.values()].find(x => x.currency === 'CHF') ?? [...d.store.data.account.values()][0]
  d.store.write([{ kind: 'tx', id: `${today().slice(0, 7)}-orig`, patch: { accountId: a.id, date: today(), amount: -1234, payee: 'Æ & <Ø> "Å"', categoryId: null, origAmount: -2000, origCurrency: 'CAD', photos: ['p1'] } }, { kind: 'settings', id: `note:${today().slice(0, 7)}`, patch: { note: 'Note of the month' } }])
  await d.b.photos.put('p1', 'data:image/jpeg;base64,AAAA'); await d.b.settled(); return d
}

describe('long-term safety', () => {
  it('restores the same amounts and conversions on an empty device without the rate service', async () => {
    const a = await filled(), b = await device(), file = await a.b.backup(); expect(new Set([...a.store.data.account.values()].map(x => x.currency)).size).toBeGreaterThan(1)
    await b.b.restore(file); expect(result(b.store)).toBe(result(a.store)); expect(await b.b.photos.get('p1')).toBe('data:image/jpeg;base64,AAAA'); expect(b.store.data.tx.size).toBe(a.store.data.tx.size)
    // Backup files from before rates were part of them, and damaged rates, leave the stored rates as they are
    const old = JSON.parse(file); delete old.rates; await b.b.restore(JSON.stringify(old)); await b.b.takeRates({ DKK: { '2026-01-01': 'x' } }); expect(result(b.store)).toBe(result(a.store))
  })
  it('delivers rates to a new device through the encrypted repository and keeps them in weekly copies', async () => {
    const g = github(), a = await filled(g), b = await device(g); await a.sync.connect('o/data', 'good', PASS); await b.sync.connect('o/data', 'good', PASS)
    expect(result(b.store)).toBe(result(a.store)); const w = g.writes; await a.sync.run(); await b.sync.run(); expect(g.writes).toBe(w)
    const c = await device(), copy = await a.sync.readBackup(today(), HOME); await c.b.restore(copy); expect(result(c.store)).toBe(result(a.store))
  })
  it('opens the repository with the separate program and only the passphrase', async () => {
    const g = github(), a = await filled(g); await a.sync.connect('o/data', 'good', PASS)
    const folder = mkdtempSync('/tmp/data-'), out = mkdtempSync('/tmp/out-'), tool = join(import.meta.dirname, '../tools/decrypt.mjs')
    for (const [p, id] of g.trees.get(g.commits.get(g.head)!.tree)!) { mkdirSync(dirname(join(folder, p)), { recursive: true }); writeFileSync(join(folder, p), g.blobs.get(id)!) }
    const run = (pass: string, ...more: string[]) => execFileSync('node', [tool, folder, ...more], { cwd: out, input: `${pass}\n`, encoding: 'utf8', stdio: 'pipe' })
    expect(() => run('wrong passphrase')).toThrow(/does not match/); run(PASS); run(PASS, today()); const files = readdirSync(out).sort(); expect(files).toHaveLength(2)
    for (const f of files) { const c = await device(); await c.b.restore(readFileSync(join(out, f), 'utf8')); expect(result(c.store)).toBe(result(a.store)); expect(await c.b.photos.get('p1')).toBe(f.includes('latest') ? 'data:image/jpeg;base64,AAAA' : undefined) }
  }, 20000)
  it('writes a workbook whose transactions add up to the budget and the balances', async () => {
    const a = await filled(), t = budgetTables(a.store.data, a.store.rates, today(), 'Test'), rows = (name: string) => t.find(x => x.name === name)!.rows, minor = (c: Cell) => (c && typeof c === 'object' && 'minor' in c ? c.minor : 0)
    const head = rows('Transactions')[0] as string[], at = (r: Cell[], c: string) => r[head.indexOf(c)], sum = new Map<string, number>(), balance = new Map<string, number>()
    for (const r of rows('Transactions').slice(1)) { const month = (at(r, 'Date') as { date: string }).date.slice(0, 7), k = `${month}|${at(r, 'Category group')}|${at(r, 'Category')}`; sum.set(k, (sum.get(k) ?? 0) + minor(at(r, 'Amount in budget currency'))); balance.set(String(at(r, 'Account')), (balance.get(String(at(r, 'Account'))) ?? 0) + minor(at(r, 'Amount')))
      // Amount times rate gives the converted amount
      const rate = at(r, 'Exchange rate'), v = minor(at(r, 'Amount in budget currency')); if (typeof rate === 'number' && String(at(r, 'Rate source')).startsWith('ECB')) expect(Math.abs(minor(at(r, 'Amount')) * rate - v)).toBeLessThanOrEqual(0.51) }
    for (const r of rows('Budget').slice(1)) expect(minor(r[5]), `${r[0]} ${r[2]}`).toBe(sum.get(`${r[0]}|${r[1]}|${r[2]}`) ?? 0)
    for (const r of rows('Accounts').slice(1)) expect(minor(r[3])).toBe(balance.get(String(r[0])) ?? 0)
    const file = await toWorkbook(t); writeFileSync('/tmp/budget-test.xlsx', file); const parts = await unzip(file), text = (name: string) => new TextDecoder().decode(parts.find(p => p.name === name)!.bytes)
    expect(parts).toHaveLength(5 + t.length); expect(text('xl/worksheets/sheet1.xml')).toContain('Æ &amp; &lt;Ø&gt; &quot;Å&quot;')
  })
  it('loads the gap between rates of a backup and rates of the device again', async () => {
    const d = await device(), day = (x: string) => ({ CHF: { [x]: 0.9 } }); await keepRates(d.b.shared, day('2026-06-01')); await keepRates(d.b.shared, day('2020-01-01')); expect((await d.b.shared.get('rates', 'CHF'))!.from).toBe('2026-06-01')
    await keepRates(d.b.shared, day('2026-06-05')); expect(await d.b.shared.get('rates', 'CHF')).toMatchObject({ from: '2026-06-01' }); expect(await keepRates(d.b.shared, { CHF: { '2020-01-01': 5 } })).toBe(false); expect((await d.b.shared.get('rates', 'CHF'))!.days['2020-01-01']).toBe(0.9)
    d.store.write([{ kind: 'settings', id: 'main', patch: { currency: 'DKK' } }, { kind: 'account', id: 'c', patch: { name: 'C', currency: 'CHF', kind: 'cash', sort: 0 } }, { kind: 'tx', id: '2020-02-x', patch: { accountId: 'c', date: '2020-02-01', amount: 1 } }])
    const urls: string[] = []; await updateRates(d.b, [], false, (async (u: any) => { urls.push(new URL(u).searchParams.get('from')!); return new Response('[]') }) as any); expect(urls).toEqual(['2020-01-22'])
  })
})
