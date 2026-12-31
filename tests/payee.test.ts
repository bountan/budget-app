import { describe, expect, it } from 'vitest'
import { bankChanges, BankData } from '../src/core/bank'
import { importChanges, matchRows } from '../src/core/import'
import { cleanPayee, findDuplicates, foreignAmount, mergePair, payeeCore, renameChanges, ruleId, similarPayee } from '../src/core/payee'
import { Account, Data, emptyData, live } from '../src/core/types'
import { readGoal, readPlan } from '../src/core/ynabapi'
import { addDays, today } from '../src/core/dates'
import { plan } from './plan'
import { guessLinks, keepBank, readYnab } from '../src/core/ynab'

const apply = (d: Data, l: { kind: string; id: string; patch: object }[]) => { for (const c of l) { const m = (d as any)[c.kind] as Map<string, any>; m.set(c.id, { ...(m.get(c.id) ?? { id: c.id }), ...c.patch }) } return d }
const acc = (id: string, more = {}) => ({ kind: 'account', id, patch: { name: id, currency: 'DKK', kind: 'cash', sort: 0, ...more } }), tx = (id: string, date: string, amount: number, payee: string, more = {}) => ({ kind: 'tx', id, patch: { accountId: 'a', date, amount, payee, categoryId: null, ...more } })
const row = (date: string, amount: number, payee: string, memo = '') => ({ date, amount, payee, memo }), a = (d: Data) => d.account.get('a') as Account
const delivery = (l: [string, string, string, string][]): BankData => ({ at: '', accounts: [{ id: 'b1', name: '', digits: '', currency: 'DKK', balance: null, transactions: l.map(([ref, date, amount, name]) => ({ ref, date, amount, currency: 'DKK', side: null, name, text: [] })) }] })

describe('payee names', () => {
  it('shortens card texts', () => {
    expect(cleanPayee('CAFE Notanr 10101')).toBe('CAFE'); expect(cleanPayee('Music Q7XK2B9W1Z, Oslo Notanr 40404')).toBe('Music'); expect(cleanPayee('Rail Ticket, Genf, CHF 25,00 Kurs 800,00 Notanr 20202')).toBe('Rail Ticket')
    expect(cleanPayee('VIPPS MOBILEPAY, FILIAL AF VIPPS', 'MobilePay Book club')).toBe('Book club'); expect(cleanPayee('Smith, John')).toBe('Smith, John'); expect(cleanPayee('12345678')).toBe('12345678')
    expect(payeeCore('Café Ærø Notanr 1')).toBe('cafe aero')
    expect(foreignAmount('Rail, CHF 25,00 Kurs 800,00 Notanr 2', -20000, 'DKK')).toEqual({ origAmount: -2500, origCurrency: 'CHF' }); expect(foreignAmount('Rail, CHF 25,00 Kurs 800,00', -99999, 'DKK')).toBeNull()
  })
  it('compares names loosely', () => {
    for (const [x, y] of [['Netto', 'NETTO FREDERIKSB'], ['Uber Eats', 'UBER *EATS'], ['Spotify', 'Spotify Q7XK2B9W1Z, Oslo Notanr 1'], ['Blue Lamp', 'Blue Lamp Books, Aarhus C Notanr 3'], ['Rema 1000', 'REMA1000']]) expect(similarPayee(x, y), x).toBe(true)
    for (const [x, y] of [['Netto', 'Uber'], ['Rent', 'Salary'], ['', 'x'], ['Lidl', 'Irma']]) expect(similarPayee(x, y), x).toBe(false)
  })
  it('learns a changed name, applies it to waiting entries and to the next import', () => {
    const d = apply(emptyData(), [acc('a')]); apply(d, importChanges(matchRows([row('2026-12-01', -100, 'CAFE Notanr 1'), row('2026-12-02', -200, 'CAFE Notanr 2'), row('2026-12-02', -300, 'Other')], a(d), d), a(d), d, date => `${date}${d.tx.size}${Math.random()}`, false))
    const [t] = live(d.tx); expect(t).toMatchObject({ payee: 'CAFE', imported: 'CAFE', memo: 'CAFE Notanr 1' })
    apply(d, renameChanges(d, t, 'Morning coffee')); expect(live(d.tx).map(x => x.payee)).toEqual(['CAFE', 'Morning coffee', 'Other']); expect(d.rule.get(ruleId('cafe'))).toMatchObject({ exact: true, payee: 'Morning coffee' })
    const next = matchRows([row('2026-12-20', -900, 'CAFE Notanr 77'), row('2026-12-20', -901, 'CAFE CENTRAL Notanr 78')], a(d), d); expect(next.map(r => r.name)).toEqual(['Morning coffee', 'CAFE CENTRAL'])
    // Own rules look for a part of the text
    apply(d, [{ kind: 'rule', id: 'r', patch: { contains: 'central', payee: 'Station', sort: 1 } }]); expect(matchRows([row('2026-12-20', -901, 'CAFE CENTRAL Notanr 78')], a(d), d)[0].name).toBe('Station')
  })
  it('takes the names of matched entries over once they are confirmed repeatedly', () => {
    const d = apply(emptyData(), [acc('a'), tx('1', '2026-12-01', -100, 'Lunch', { imported: 'KAF' }), tx('2', '2026-12-02', -100, 'Lunch', { imported: 'KAF' }), tx('3', '2026-12-02', -100, 'Rent', { imported: 'XYZ' })])
    expect(matchRows([row('2026-12-09', -5, 'KAF Notanr 4'), row('2026-12-09', -6, 'XYZ')], a(d), d).map(r => r.name)).toEqual(['Lunch', 'XYZ'])
  })
})
describe('duplicates', () => {
  it('needs a similar payee or an unambiguous case when dates differ by more than three days', () => {
    const d = apply(emptyData(), [acc('a'), tx('1', '2026-12-01', -100, 'Netto'), tx('2', '2026-12-05', -100, 'Uber'), tx('3', '2026-12-10', -77, 'Gift')])
    const r = matchRows([row('2026-12-07', -100, 'NETTO CITY Notanr 1'), row('2026-12-01', -100, 'UBER *TRIP'), row('2026-12-16', -77, 'Something')], a(d), d); expect(r.map(x => x.txId)).toEqual(['1', '2', '3'])
  })
  it('finds pairs entered after the import, joins them or keeps them apart', () => {
    const d = apply(emptyData(), [acc('a'), tx('b', '2026-12-05', -100, 'NETTO', { importKey: 'k', imported: 'NETTO', review: true }), tx('o', '2026-12-03', -100, 'Netto', { categoryId: 'food' }), tx('x', '2026-12-20', -100, 'Uber')]), [p, ...rest] = findDuplicates(d)
    expect(rest).toEqual([]); expect(p.own.id).toBe('o')
    const e = apply(structuredClone(d), [{ kind: 'tx', id: 'o', patch: { apart: ['b'] } }]); expect(findDuplicates(e)).toEqual([])
    apply(d, mergePair(p)); expect(live(d.tx).map(t => t.id)).toEqual(['o', 'x']); expect(d.tx.get('o')).toMatchObject({ importKey: 'k', date: '2026-12-05', categoryId: 'food', payee: 'Netto' }); expect(findDuplicates(d)).toEqual([])
  })
  it('joins a YNAB budget with the existing bank entries', () => {
    const list: [string, string, string, string][] = [['1', '2026-12-01', '-50.00', 'Before'], ['2', '2026-12-10', '-1200.50', 'Shop Notanr 1'], ['3', '2026-12-11', '-20.00', 'Bakery Notanr 2'], ['4', '2026-12-12', '-9.00', 'Gone'], ['5', '2026-12-13', '-30.00', 'Kiosk']]
    const d = apply(emptyData(), [acc('a', { name: 'Main bank', bankId: 'b1', bankSince: '2026-11-01' }), { kind: 'category', id: 'old', patch: { name: 'groceries' } }]); apply(d, bankChanges(d, delivery(list)))
    const by = (p: string) => [...d.tx.values()].find(t => t.payee === p)!; apply(d, [{ kind: 'tx', id: by('Gone').id, patch: { deleted: true } }, { kind: 'tx', id: by('Kiosk').id, patch: { categoryId: 'old', review: false } }, { kind: 'rule', id: 'r', patch: { contains: 'x', payee: 'Y', categoryId: 'old', sort: 0 } }])
    const reg = '"Account","Date","Payee","Category Group","Category","Memo","Outflow","Inflow"\n"Main","2026-12-08","The shop","Food","Groceries","","1200.50","0"\n"Main","2026-12-20","Bakery","Food","Groceries","","20.00","0"\n"Main","2026-12-02","Starting Balance","Inflow","Ready to Assign","","0","5000"\n"Save","2026-12-02","Starting Balance","Inflow","Ready to Assign","","0","10"\n'
    let n = 0; const y = readYnab(reg, null, 'DKK', () => `n${n++}`, date => `${date.slice(0, 7)}-y${n++}`), links = guessLinks(y, d); expect(links).toEqual({ Main: 'a' })
    const k = keepBank(y, d, links); expect(k).toMatchObject({ merged: 1, added: 2 })
    apply(d, [...['account', 'category', 'tx'].flatMap(kind => live((d as any)[kind]).map((x: any) => ({ kind, id: x.id, patch: { deleted: true } }))), ...y.changes, ...k.changes])
    const main = live(d.account).find(x => x.name === 'Main')!, view = () => live(d.tx).filter(t => t.accountId === main.id).map(t => [t.date, t.payee, t.amount]).sort()
    const all = [['2026-12-02', 'Starting Balance', 500000], ['2026-12-10', 'The shop', -120050], ['2026-12-11', 'Bakery', -2000], ['2026-12-13', 'Kiosk', -3000], ['2026-12-20', 'Bakery', -2000]]; expect(view()).toEqual(all); expect(main.bankId).toBe('b1'); expect(main.bankSince).toBe('2026-12-03')
    const cat = live(d.category)[0].id; expect(d.rule.get('r')!.categoryId).toBe(cat); expect(live(d.tx).find(t => t.payee === 'Kiosk')).toMatchObject({ categoryId: cat, review: false })
    // The next delivery brings nothing back
    apply(d, bankChanges(d, delivery(list))); expect(view()).toEqual(all)
  })
  it('gives entries of the first version short names and keeps manual changes', () => {
    const d = apply(emptyData(), [acc('a', { bankId: 'b1', bankSince: '2026-11-01' })]), list: [string, string, string, string][] = [['1', '2026-12-01', '-50.00', 'CAFE Notanr 1'], ['2', '2026-12-02', '-60.00', 'Univ of X']]
    apply(d, bankChanges(d, delivery(list))); const [x, y] = live(d.tx).sort((p, q) => (p.date < q.date ? -1 : 1)); for (const t of [x, y]) delete (d.tx.get(t.id) as any).imported
    apply(d, [{ kind: 'tx', id: x.id, patch: { payee: 'CAFE Notanr 1', memo: '' } }, { kind: 'tx', id: y.id, patch: { payee: 'Work', review: false } }])
    apply(d, bankChanges(d, delivery(list))); expect(d.tx.get(x.id)).toMatchObject({ payee: 'CAFE', memo: 'CAFE Notanr 1' }); expect(d.tx.get(y.id)).toMatchObject({ payee: 'Work', imported: 'Univ of X' }); expect(d.rule.get(ruleId('univ of x'))).toMatchObject({ payee: 'Work', exact: true }); expect(bankChanges(d, delivery(list))).toEqual([])
  })
})

describe('YNAB interface', () => {
  it('reads a complete budget', () => {
    let n = 0; const r = readPlan(plan(k => addDays(today(), -k)) as any, () => `n${n++}`, d => `${d.slice(0, 7)}-${n++}`), d = apply(emptyData(), r.changes), at = (name: string) => live(d.account).find(x => x.name === name)!, cat = (name: string) => live(d.category).find(x => x.name === name)!
    expect(live(d.account).map(x => [x.name, x.kind, x.closed])).toEqual([['Everyday', 'cash', false], ['Card', 'credit', false], ['Fund', 'tracking', true]]); for (const b of r.balances) expect(b.amount).toBe(r.expected[b.name])
    expect(live(d.group).map(g => g.name)).toEqual(['Living', 'Saving']); expect(cat('Hobby')).toMatchObject({ hidden: true, groupId: cat('Food').groupId }); expect(cat('Food')).toMatchObject({ note: 'Weekly', target: { type: 'weekly', amount: 50000, weekday: 6 } }); expect(cat('Trip').target).toEqual({ type: 'bydate', amount: 900000, currency: 'DKK', due: '2027-06', every: 0 }); expect(cat('Buffer').target).toBeNull()
    expect([...d.assign.values()].map(x => x.amount)).toEqual([75025, 1000]); expect(d.settings.get(`note:${today().slice(0, 7)}`)!.note).toBe('First month')
    const main = live(d.tx).filter(t => t.accountId === at('Everyday').id), into = live(d.tx).find(t => t.accountId === at('Fund').id)!, out = main.find(t => t.id === into.transferId)!
    expect(main).toHaveLength(5); expect(out).toMatchObject({ amount: -30000, transferId: into.id, categoryId: cat('Trip').id, payee: '' }); expect(main.find(t => t.memo === 'Dinner')).toMatchObject({ payee: 'Supermarket', imported: 'NETTO CITY', review: false }); expect(main.filter(t => t.review)).toHaveLength(1); expect(main.filter(t => t.starting)).toHaveLength(1)
    expect(live(d.schedule)).toMatchObject([{ payee: 'Landlord', every: 'month', amount: -400000, categoryId: cat('Rent').id }, { every: 'once', amount: -10000, accountId: at('Everyday').id, toAccountId: at('Fund').id }]); expect(r).toMatchObject({ goals: 3, schedules: 2, openTransfers: 0 }); expect(r.notes).toHaveLength(2)
  })
  it('converts goal intervals', () => {
    const g = (goal_cadence: number, goal_cadence_frequency = 1, more = {}) => readGoal({ goal_type: 'NEED', goal_cadence, goal_cadence_frequency, goal_target_date: '2027-03-31', ...more }, 'DKK', 100)
    expect(g(1)).toMatchObject({ type: 'monthly' }); expect(g(1, 1, { goal_needs_whole_amount: false })).toMatchObject({ type: 'refill' }); expect(g(1, 2)).toMatchObject({ type: 'bydate', every: 2 }); expect(g(4)).toMatchObject({ every: 3 }); expect(g(13)).toMatchObject({ every: 12, due: '2027-03' }); expect(g(14)).toMatchObject({ every: 24 }); expect(g(0)).toMatchObject({ every: 0 }); expect(g(2, 1, { goal_day: 0 })).toMatchObject({ weekday: 7 }); expect(readGoal({ goal_type: 'DEBT' }, 'DKK', 5)).toBeNull()
  })
})
