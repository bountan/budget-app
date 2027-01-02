import { describe, expect, it } from 'vitest'
import { computeBudget } from '../src/core/budget'
import { changes } from '../src/core/changes'
import { addMonths } from '../src/core/dates'
import { Rates } from '../src/core/fx'
import { goals } from '../src/core/goals'
import { bills, costTypes, costs } from '../src/core/costs'
import { choiceId, recurring } from '../src/core/recurring'
import { INCOME, emptyData } from '../src/core/types'

type Row = [any, string, any]
const build = (rows: Row[]) => { const d = emptyData() as any; for (const [k, id, v] of rows) d[k].set(id, { id, sort: 0, ...v }); return d }
const base: Row[] = [['settings', 'main', { currency: 'DKK' }], ['account', 'a', { name: 'A', currency: 'DKK', kind: 'cash' }], ['account', 'u', { name: 'U', currency: 'USD', kind: 'cash' }], ['account', 'p', { name: 'Pension', currency: 'DKK', kind: 'tracking' }], ['group', 'g', { name: 'G' }], ...['home', 'food', 'fun', 'trip'].map((c, sort): Row => ['category', c, { name: c, groupId: 'g', sort }])]
let n = 0
const pay = (date: string, payee: string, amount: number, categoryId: string | null = 'home', more = {}): Row => ['tx', `${date.slice(0, 7)}-${n++}`, { accountId: 'a', date, amount: -amount, payee, categoryId, ...more }]
const year = Array.from({ length: 12 }, (_, i) => addMonths('2026-01', i)), monthly = (payee: string, amount: (i: number) => number, day = '05', more = {}) => year.map((m, i) => pay(`${m}-${day}`, payee, amount(i), 'home', more))
const rates = new Rates({ DKK: { '2025-01-01': 7.5 }, USD: { '2025-01-01': 1.25, '2026-06-01': 1.2 } }), now = '2026-12-20'
const find = (rows: Row[], today = now) => { const d = build([...base, ...rows]), b = computeBudget(d, rates, today); return { d, b, all: recurring(d, b, rates) } }
const choose = (key: string, recurring: string): Row => ['settings', choiceId(key), { recurring }]

describe('recurring payments', () => {
  it('finds regular payments and their rhythm', () => {
    const { all } = find([...monthly('Rent', () => 690000), ...monthly('Power', i => 33000 + (i * 7 % 5) * 3000), ...['2025-05-04', '2026-05-06'].map(d => pay(d, 'Contents insurance', 372000)), ...['2026-03-02', '2026-06-01', '2026-09-02', '2026-12-01'].map(d => pay(d, 'Water', 54000))])
    expect(all.map(r => [r.name, r.every, r.monthly, r.varies, r.type])).toEqual([['Rent', 'month', 690000, false, null], ['Power', 'month', 38500, true, null], ['Contents insurance', 'year', 31000, false, null], ['Water', 'quarter', 18000, false, null]])
  })
  it('does not take ordinary purchases for recurring ones', () => {
    const shop = year.flatMap((m, i) => ['03', '09', '14', '22', '27'].map((d, k) => pay(`${m}-${d}`, 'Market', 15000 + (i * 31 + k * 977) % 9000, 'food')))
    expect(find([...shop, pay('2026-02-03', 'Bar', 9000), pay('2026-04-19', 'Bar', 12000), pay('2026-10-02', 'Bar', 8000), pay('2026-01-10', 'Books', 9900), pay('2026-02-10', 'Books', 29900), pay('2026-03-11', 'Books', 4900)]).all).toEqual([])
  })
  it('shows price changes of the last year in the currency of the payment', () => {
    const { all } = find([...monthly('Film', i => (i < 2 ? 12900 : 14900)), ...year.map((m, i) => pay(`${m}-08`, 'Cloud', i < 8 ? 1000 : 1100, 'fun', { accountId: 'u' })), ...year.map(m => pay(`${m}-09`, 'Mail', m < '2026-06' ? 3000 : 3125, 'fun', { origAmount: -500, origCurrency: 'USD' }))])
    const at = (x: string) => all.find(r => r.name === x)!
    expect(at('Film').before).toMatchObject({ amount: 12900, currency: 'DKK', until: '2026-02' }); expect(at('Film').before!.change).toBeCloseTo(0.155, 2)
    expect(at('Cloud').before).toMatchObject({ amount: 1000, currency: 'USD', until: '2026-08' }); expect(at('Cloud').amount).toBe(6875)
    // Only the exchange rate has changed
    expect(at('Mail').before).toBeNull()
  })
  it('separates a subscription from other purchases at the same payee', () => {
    const { all } = find([...monthly('Apps', () => 3900), pay('2026-02-11', 'Apps', 22900), pay('2026-02-26', 'Apps', 1500), pay('2026-07-19', 'Apps', 7900), pay('2026-07-22', 'Apps', 64900), pay('2026-09-23', 'Apps', 12900)])
    expect(all.map(r => [r.key, r.every, r.payments.length])).toEqual([['apps#3900', 'month', 12]])
  })
  it('recognizes stopped payments', () => {
    const { all } = find(year.slice(0, 6).map(m => pay(`${m}-05`, 'Gym', 29900)))
    expect(all.map(r => r.active)).toEqual([false])
  })
  it('joins plans with earlier entries and keeps the selection of the payee', () => {
    const plan = (id: string, more: object): Row => ['schedule', id, { accountId: 'a', start: '2027-01-05', every: 'month', categoryId: 'home', ...more }]
    const { all } = find([...monthly('Gym', () => 29900), choose('gym', 'subscription'), plan('s1', { payee: 'Gym', amount: -29900 }), plan('s2', { payee: 'Lease', amount: -120000, every: 'quarter' }), plan('s3', { payee: '', amount: -140000, toAccountId: 'p' }), plan('s4', { payee: 'Employer', amount: 1000000, categoryId: INCOME }), plan('s5', { payee: 'Once', amount: -5, every: 'once' })])
    expect(all.map(r => [r.name, r.type, r.monthly, r.payments.length, r.planned])).toEqual([['Pension', 'fixed', 140000, 0, true], ['Lease', 'fixed', 40000, 0, true], ['Gym', 'subscription', 29900, 12, true]])
  })
})

describe('fixed costs by category', () => {
  const open: Row = ['tx', '2026-01-open', { accountId: 'a', date: '2026-01-01', amount: 20000000, payee: 'Opening balance', categoryId: INCOME, starting: true }], shop = year.flatMap((m, i) => ['04', '11', '19', '26'].map(d => pay(`${m}-${d}`, 'Shop', 50000 + i * 100, 'food'))), type = (id: string, cost: string): Row => ['category', id, { name: id, groupId: 'g', cost }]
  it('takes the whole spending of a category and agrees with the months', () => {
    const { d, b } = find([open, ...monthly('Rent', () => 690000), ...shop, pay('2026-05-08', 'Repair', 120000), pay('2026-03-03', 'Film', 11000, 'fun'), pay('2026-04-03', 'Cash', 22000, null), type('home', 'fixed'), type('fun', 'subscription')]), f = costs(d, b, rates, year)
    // Eleven months are complete, December is not, and the budget starts in January
    expect([f.fixed, f.subscription, f.variable]).toEqual([690000 + Math.round(120000 / 11), 1000, 202000 + 2000])
    expect([f.months[4].fixed, f.months[2].subscription, f.months[3].variable]).toEqual([810000, 11000, 201200 + 22000])
    expect(f.rows.map(r => [r.name, r.type])).toEqual([['home', 'fixed'], ['food', 'variable'], ['Without category', 'variable'], ['fun', 'subscription']])
    expect(f.share).toBeCloseTo((f.fixed + f.subscription) / (f.fixed + f.subscription + f.variable), 6); expect(f.fixedLength!).toBeGreaterThan(f.length!)
  })
  it('starts with a type that follows from the payments', () => {
    const types = (rows: Row[]) => { const { d, b } = find(rows); return Object.fromEntries(costTypes(d, b, rates)) }
    // The payee of the rent differs every month, only the total stays the same
    expect(types([...year.map((m, i) => pay(`${m}-0${1 + i % 9}`, `Transfer ${'abcdefghijkl'[i]}`, 690000 + i * 1000)), ...shop, pay('2026-03-03', 'Book', 9000, 'fun')])).toEqual({ home: 'fixed', food: 'variable', fun: 'variable' })
    // An earlier selection for the payee gives the type, a selection for the category comes first
    const film = year.map(m => pay(`${m}-09`, 'Film', 14900, 'fun'))
    expect(types([...film, choose('film', 'subscription')])).toEqual({ fun: 'subscription' }); expect(types([...film, choose('film', 'subscription'), type('fun', 'variable')])).toEqual({ fun: 'variable' })
  })
  it('counts nothing as fixed when all categories are variable', () => {
    const { d, b } = find([...monthly('Rent', () => 690000), type('home', 'variable')]), f = costs(d, b, rates, year)
    expect([f.fixed, f.subscription, f.variable, f.fixedLength]).toEqual([0, 0, 690000, null]); expect(bills(d, b, rates).map(r => r.type)).toEqual([null])
  })
})

describe('changes of a month', () => {
  const before = year.slice(5, 11).flatMap(m => [...Array.from({ length: 6 }, (_, i) => pay(`${m}-${10 + i}`, 'Bistro', 18000, 'food')), pay(`${m}-02`, 'Rent', 690000)]), rest = [choose('rent', 'fixed')]
  it('splits a difference into number and amount of the purchases', () => {
    const { d, b, all } = find([...before, ...rest, pay('2026-12-02', 'Rent', 690000), ...Array.from({ length: 9 }, (_, i) => pay(`2026-12-${10 + i}`, i < 7 ? 'Bistro' : 'Pizzeria', 20000, 'food'))], '2026-12-31')
    const r = changes(d, b, all, '2026-12', 'average')
    expect([r.now, r.before, r.rows.length]).toEqual([870000, 798000, 1])
    expect(r.rows[0]).toMatchObject({ id: 'food', change: 72000, reasons: [{ kind: 'count', change: 54000, now: 9 }, { kind: 'size', change: 18000, now: 20000, before: 18000 }], payees: [{ name: 'Pizzeria', change: 40000 }, { name: 'Bistro', change: 32000 }] })
  })
  it('compares a running month up to the same day', () => {
    const { d, b, all } = find([...before, ...rest, pay('2026-12-02', 'Rent', 690000), ...[10, 11].map(i => pay(`2026-12-${i}`, 'Bistro', 18000, 'food')), pay('2026-12-28', 'Later', 99000, 'fun')], '2026-12-11')
    expect(changes(d, b, all, '2026-12', 'average')).toMatchObject({ running: true, now: 726000, before: 726000, rows: [] })
  })
  it('expects known bills and shows only their change', () => {
    const { d, b, all } = find([pay('2025-12-09', 'Insurance', 120000), pay('2026-12-09', 'Insurance', 126000), choose('insurance', 'fixed'), ...before, ...rest, pay('2026-12-02', 'Rent', 700000), pay('2026-12-31', 'Rent', 700000), ...Array.from({ length: 6 }, (_, i) => pay(`2026-12-${10 + i}`, 'Bistro', 18000, 'food'))], '2026-12-31')
    expect(changes(d, b, all, '2026-12', 'average').rows.map(r => [r.id, r.change, r.reasons.map(x => x.kind)])).toEqual([['home', 26000, ['bills']]])
  })
  it('leaves out small differences and categories without payments in the month', () => {
    const { d, b, all } = find([...before, ...rest, pay('2026-12-02', 'Rent', 690000), pay('2026-11-04', 'Coat', 300000, 'fun'), pay('2026-11-05', 'Deposit', 600000), ...Array.from({ length: 6 }, (_, i) => pay(`2026-12-${10 + i}`, 'Bistro', 18500, 'food'))], '2026-12-31'), r = changes(d, b, all, '2026-12', 'average', 74600)
    // Rent has no single purchase in the month, so their number is no reason. The sum still contains everything.
    expect(r.rows).toMatchObject([{ id: 'home', change: -100000, reasons: [], payees: [{ name: 'Deposit', change: -100000 }] }]); expect(r.now - r.before).toBe(3000 - 50000 - 100000)
  })
  it('shows a saving when a payment has stopped', () => {
    const { d, b, all } = find([...year.slice(0, 9).map(m => pay(`${m}-05`, 'Gym', 30000, 'fun')), choose('gym', 'subscription'), pay('2026-11-01', 'Shop', 1000, 'fun')], '2026-12-31')
    expect(changes(d, b, all, '2026-11', 'average').rows[0]).toMatchObject({ id: 'fun', change: -24000, payees: [{ name: 'Gym', change: -25000 }, { name: 'Shop', change: 1000 }] })
  })
  it('takes refunds as their own reason and handles a missing comparison', () => {
    const { d, b, all } = find([pay('2026-11-05', 'Shop', 50000, 'fun'), pay('2026-12-05', 'Shop', 50000, 'fun'), pay('2026-12-07', 'Shop', -20000, 'fun')], '2026-12-31')
    expect(changes(d, b, all, '2026-12', 'average').rows[0]).toMatchObject({ change: -20000, reasons: [{ kind: 'refunds', change: -20000 }] })
    expect(changes(d, b, all, '2026-12', 'year')).toMatchObject({ base: [], before: 0 })
  })
})

describe('goal progress', () => {
  const as = (m: string, c: string, amount: number): Row => ['assign', `${m}:${c}`, { amount, currency: 'DKK' }], goal = (c: string, amount: number, due?: string, every = 0): Row => ['category', c, { name: c, groupId: 'g', target: { type: 'bydate', amount, currency: 'DKK', due, every } }]
  const at = (rows: Row[]) => { const d = build([...base, ...rows]), b = computeBudget(d, rates, now); return goals(d, b, rates) }, months = ['2026-09', '2026-10', '2026-11']
  it('calculates the expected month and the amount that restores the date', () => {
    const [g] = at([goal('trip', 900000, '2027-06'), as('2026-08', 'trip', 180000), ...months.map(m => as(m, 'trip', 60000)), as('2026-12', 'trip', 0)])
    // 3600 are saved. 600 of the running month and eight more months are needed.
    expect(g).toMatchObject({ state: 'late', saved: 360000, pace: 60000, expected: '2027-08', late: 2, needed: Math.ceil(540000 / 7) })
    const [h] = at([goal('trip', 900000, '2027-06'), as('2026-08', 'trip', 120000), ...[...months, '2026-12'].map(m => as(m, 'trip', 60000))])
    expect(h).toMatchObject({ state: 'late', saved: 360000, expected: '2027-09', late: 3, needed: 85715 })
  })
  it('orders late goals first and names paused and reached ones', () => {
    const l = at([goal('home', 100000), as('2026-10', 'home', 100000), goal('food', 1200000, '2027-11'), ...[...months, '2026-12'].map(m => as(m, 'food', 100000)), goal('fun', 50000), goal('trip', 900000, '2027-01'), as('2026-11', 'trip', 50000)])
    expect(l.map(g => [g.id, g.state, g.expected])).toEqual([['trip', 'late', '2028-04'], ['food', 'ontime', '2027-08'], ['fun', 'paused', null], ['home', 'reached', null]])
  })
  it('works with a goal that started this month and one that repeats', () => {
    const l = at([goal('fun', 50000), as('2026-12', 'fun', 10000), goal('trip', 372000, '2026-05', 12), ...[...months, '2026-12'].map(m => as(m, 'trip', 62000))])
    expect(l.map(g => [g.id, g.state, g.due, g.expected])).toEqual([['trip', 'ontime', '2027-05', '2027-02'], ['fun', 'open', null, '2027-04']])
  })
})
