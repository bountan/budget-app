import { describe, expect, it } from 'vitest'
import { bankChanges, BankData, separate } from '../src/core/bank'
import { importChanges, importedMemo, matchRows } from '../src/core/import'
import { cleanPayee, findDuplicates, foreignAmount, mergePair, payeeCore, renameChanges, ruleId, similarPayee } from '../src/core/payee'
import { byPayee, trend } from '../src/core/reports'
import { addTag, allTags, byCombo, byTag, comboName, isWord, joinMemo, memoParts, memoTags, readMemos, splitMemo, replaceTag } from '../src/core/tags'
import { Store, deleteAccount } from '../src/data/store'
import { Account, Data, INCOME, emptyData, live } from '../src/core/types'
import { missingSchedules, readGoal, readPlan } from '../src/core/ynabapi'
import { addDays, today } from '../src/core/dates'
import { plan } from './plan'
import { changeCurrency, covered } from '../src/core/currency'
import { readNote, readNotes, resultNotes } from '../src/core/fxnote'
import { Rates } from '../src/core/fx'
import { convertResult, guessLinks, keepBank, readYnab } from '../src/core/ynab'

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
    const [t] = live(d.tx); expect(t).toMatchObject({ payee: 'CAFE', imported: 'CAFE', memo: '' })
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
    apply(d, mergePair(p)); expect(live(d.tx).map(t => t.id)).toEqual(['o', 'x']); expect(d.tx.get('o')).toMatchObject({ importKey: 'k', date: '2026-12-03', categoryId: 'food', payee: 'Netto' }); expect(findDuplicates(d)).toEqual([])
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
    apply(d, bankChanges(d, delivery(list))); expect(d.tx.get(x.id)).toMatchObject({ payee: 'CAFE', memo: '' }); expect(d.tx.get(y.id)).toMatchObject({ payee: 'Work', imported: 'Univ of X' }); expect(d.rule.get(ruleId('univ of x'))).toMatchObject({ payee: 'Work', exact: true }); expect(bankChanges(d, delivery(list))).toEqual([])
  })
})

describe('bank import and existing entries', () => {
  it('neither doubles nor overwrites entries that match roughly', () => {
    const own = { categoryId: 'food', memo: 'With friends', tags: ['Trip'] }, d = apply(emptyData(), [acc('a', { bankId: 'b1', bankSince: '2026-11-01' }), tx('1', '2026-12-01', -12050, 'Corner bakery', own), tx('2', '2026-12-05', -9900, 'Groceries', own), tx('3', '2026-12-09', -20000, 'Train', { ...own, origAmount: -2500, origCurrency: 'CHF' }), tx('4', '2026-12-12', -5000, '', { splits: [{ categoryId: 'food', amount: -2000 }, { categoryId: 'fun', amount: -3000 }] }), tx('5', '2026-12-20', -7000, 'Museum', own)]), before = structuredClone(d.tx)
    const list: [string, string, string, string][] = [['1', '2026-12-04', '-120.50', 'CORNER BAKERY APS, Oslo Notanr C123'], ['2', '2026-12-06', '-99.00', 'SHOP 77'], ['3', '2026-12-11', '-203.40', 'Rail Ticket, Genf, CHF 25,00 Kurs 813,60 Notanr 2'], ['4', '2026-12-13', '-50.00', 'Club'], ['5', '2026-12-29', '-70.00', 'Garage']]
    apply(d, bankChanges(d, delivery(list))); const all = live(d.tx); expect(all).toHaveLength(6); expect(all.find(t => !before.has(t.id))).toMatchObject({ payee: 'Garage', review: true })
    for (const id of ['1', '2', '3', '5']) { const { importKey, imported, amount, review, matched, ...t } = d.tx.get(id)! as any, { amount: old, ...b } = before.get(id)! as any; expect(t).toEqual(b); expect(!!review).toBe(id !== '5'); if (id !== '3') expect(amount).toBe(old) }
    // Only an estimated foreign amount is replaced by the booked one
    expect(d.tx.get('3')!.amount).toBe(-20340); expect(d.tx.get('4')).toMatchObject({ payee: 'Club', date: '2026-12-12', splits: before.get('4')!.splits }); expect(bankChanges(d, delivery(list))).toEqual([])
  })
  it('leaves the memo empty when it repeats the payee, also in earlier imports', () => {
    expect(['CAFE, City Notanr C96', 'Kiosk app Notanr Qx1YC_', 'HALL 700 (404040) Notanr C9', 'Hall Cafe (8 Notanr C41', 'MOB.PAY*STORE, CITY V Notanr 7'].map(x => cleanPayee(x))).toEqual(['CAFE', 'Kiosk app', 'HALL 700', 'Hall Cafe', 'STORE']); expect(cleanPayee('MobilePay', 'MobilePay: MobilePay Kim Example')).toBe('Kim Example')
    expect([['CAFE, City Notanr 1', ''], ['CAFE', 'CAFE, City Notanr 1'], ['MobilePay', 'MobilePay: MobilePay Kim Example'], ['University of X', 'University'], ['Bank', 'Interest'], ['Kim', 'Kim invoice 7']].map(([payee, memo]) => importedMemo({ payee, memo }))).toEqual(['', '', '', '', 'Interest', 'Kim invoice 7'])
    const d = apply(emptyData(), [acc('a', { bankId: 'b1', bankSince: '2026-11-01' })]), list: [string, string, string, string][] = [['1', '2026-12-01', '-50.00', 'CAFE, City Notanr C1'], ['2', '2026-12-02', '-60.00', 'CAFE, City Notanr C2'], ['3', '2026-12-03', '-70.00', 'CAFE, City Notanr C3']]
    apply(d, bankChanges(d, delivery(list))); const [x, y, z] = live(d.tx).sort((p, q) => (p.date < q.date ? -1 : 1)), old = (t: any, i: number, more = {}) => ({ kind: 'tx', id: t.id, patch: { payee: `CAFE Notanr C${i}`, imported: `CAFE Notanr C${i}`, memo: `CAFE, City Notanr C${i}`, ...more } })
    apply(d, [old(x, 1), old(y, 2, { memo: 'Own text', review: false }), old(z, 3, { payee: 'Breakfast', review: false })]); apply(d, bankChanges(d, delivery(list)))
    expect(d.tx.get(x.id)).toMatchObject({ payee: 'CAFE', imported: 'CAFE', memo: '' }); expect(d.tx.get(y.id)).toMatchObject({ payee: 'CAFE', memo: 'Own text' }); expect(d.tx.get(z.id)).toMatchObject({ payee: 'Breakfast', memo: '' }); expect(d.rule.get(ruleId('cafe'))!.payee).toBe('Breakfast'); expect(bankChanges(d, delivery(list))).toEqual([])
  })
})

describe('FX notes', () => {
  const note = 'locker | FX[-12.00CHF>-96.00DKK#261204]', rates = new Rates({ DKK: { '2026-12-01': 7.5 }, CHF: { '2026-12-01': 0.9375 }, CAD: { '2026-12-01': 1.5 } })
  const setup = (currency: string, amount: number, patch = {}) => { const s = new Store(); s.setRates(rates.series); s.write([{ kind: 'settings', id: 'main', patch: { currency: 'DKK' } }, acc('a', { currency }), { kind: 'group', id: 'g', patch: { name: 'G' } }, { kind: 'category', id: 'c', patch: { name: 'C', groupId: 'g' } }, tx('1', '2026-12-05', amount, 'P', { memo: note, categoryId: 'c', ...patch })] as any); return s }
  const run = (s: Store) => { const r = readNotes(s.data, s.rates); return { r, undo: s.write(r.changes), t: s.data.tx.get('1')!, spent: s.budget('2026-12').months.get('2026-12')!.cats.get('c')!.activity } }
  it('become original amounts', () => {
    expect(readNote(note)).toMatchObject({ amount: -1200, currency: 'CHF', value: -9600, into: 'DKK', memo: 'locker' }); expect(readNote('FX[-12.00CHF>-96.00DKK#261204] FX[-1.00CHF>-8.00DKK#261204]')).toBeNull(); expect(readNote('FX[12]')).toBeNull()
    const s = setup('DKK', -9600), x = run(s); expect(x.t).toMatchObject({ amount: -9600, origAmount: -1200, origCurrency: 'CHF', memo: 'locker' }); expect(x.spent).toBe(-9600); expect(readNotes(s.data, s.rates).changes).toEqual([]); s.write(x.undo); expect(s.data.tx.get('1')).toMatchObject({ memo: note, origAmount: null })
  })
  it('keep the budget exact in converted accounts', () => {
    // 19.23 CAD are worth 96.15 DKK at the daily rate, while the budget contains 96.00
    const s = setup('CAD', -1923, { origAmount: -9600, origCurrency: 'DKK' }), x = run(s); expect(x.t).toMatchObject({ amount: -1923, origAmount: -1200, origCurrency: 'CHF' }); expect(x.spent).toBe(-9600)
    s.write([{ kind: 'tx', id: '1', patch: { amount: -2000 } }]); expect(s.budget('2026-12').months.get('2026-12')!.cats.get('c')!.activity).toBe(-10000)
    s.write([{ kind: 'tx', id: '1', patch: { amount: -1923 } }]); s.write(changeCurrency(s.data, 'a', 'DKK', 'convert', s.rates).changes); expect(s.data.tx.get('1')).toMatchObject({ amount: -9600, origAmount: -1200, origCurrency: 'CHF' })
    s.write(changeCurrency(s.data, 'a', 'CAD', 'convert', s.rates).changes); expect(s.data.tx.get('1')).toMatchObject({ amount: -1923, origAmount: -1200, origCurrency: 'CHF' }); expect(s.budget('2026-12').months.get('2026-12')!.cats.get('c')!.activity).toBe(-9600)
  })
  it('correct the booking in an account of the original currency', () => { const x = run(setup('CHF', -1203, { origAmount: -9600, origCurrency: 'DKK', splits: [{ categoryId: 'c', amount: -1203 }] })); expect(x.t).toMatchObject({ amount: -1200, origCurrency: null, splits: [{ amount: -1200 }] }); expect(x.spent).toBe(-9600) })
  it('stay in the memo when they do not fit', () => { for (const s of [setup('DKK', -5000), setup('DKK', 9600), setup('EUR', -9600)]) expect(run(s).r).toEqual({ changes: [], skipped: 1 }) })
  it('are read during a YNAB import', () => {
    const csv = `"Account","Flag","Date","Payee","Category Group/Category","Category Group","Category","Memo","Outflow","Inflow","Cleared"\n"Card","","05/12/2026","Shop","G: C","G","C","${note} #trip","96.00","0.00","Cleared"\n"Card","","25/12/2026","Shop","G: C","G","C","","5.00","0.00","Cleared"\n`
    let n = 0; const plain = readYnab(csv, null, 'DKK', () => `n${n++}`, d => `${d}-${n++}`), at = (to?: string) => resultNotes(to ? convertResult(plain, 'DKK', { Card: { currency: to, how: 'convert' } }, rates) : plain, rates), first = (r: any) => r.result.changes.find((c: any) => c.kind === 'tx' && c.patch.memo === 'locker')?.patch
    expect(at().count).toBe(1); expect(first(at())).toMatchObject({ amount: -9600, origAmount: -1200, origCurrency: 'CHF', tags: ['trip'] }); expect(at().result.balances[0].amount).toBe(-10100)
    expect(first(at('CAD'))).toMatchObject({ amount: -1920, origAmount: -1200, origCurrency: 'CHF', value: { amount: -9600, currency: 'DKK' } }); expect(first(at('CHF'))).toMatchObject({ amount: -1200, origCurrency: null })
  })
})

describe('tags', () => {
  it('are single words and are read from memos', () => {
    expect(addTag([], 'summer trip', [])).toEqual(['summertrip']); expect(memoTags('#lake26 | FX[-10.00USD>-70.00DKK#250101]')).toEqual({ memo: 'FX[-10.00USD>-70.00DKK#250101]', tags: ['lake26'] })
    expect(memoTags('Lunch #work, with Kim #Work #lake2026')).toEqual({ memo: 'Lunch , with Kim'.replace(' ,', ','), tags: ['work', 'lake2026'] }); expect(memoTags('Invoice #4711 a#b')).toEqual({ memo: 'Invoice #4711 a#b', tags: [] }); expect(memoTags('#trip')).toEqual({ memo: '', tags: ['trip'] })
    const s = new Store(); s.write([acc('a'), tx('1', '2026-12-05', -5, 'P', { memo: 'Bus #trip', tags: ['work'] }), tx('2', '2026-12-05', -5, 'P', { memo: 'Bus' })] as any); s.write(readMemos(s.data)); expect(s.data.tx.get('1')).toMatchObject({ memo: 'Bus', tags: ['work', 'trip'] }); expect(readMemos(s.data)).toEqual([])
  })
  it('are found after punctuation, but not in references or links', () => {
    expect(memoTags('#ham27 | FX[-19.00EUR>-141.00DKK#261231]')).toEqual({ memo: 'FX[-19.00EUR>-141.00DKK#261231]', tags: ['ham27'] })
    expect(memoTags('Bus (#trip) ferry/#sea #sun! |#lake')).toEqual({ memo: 'Bus ferry/#sea !', tags: ['trip', 'sun', 'lake'] }); expect(memoTags('#trip: dinner')).toEqual({ memo: 'dinner', tags: ['trip'] }); expect(memoTags('DKK#abc https://a.b/#c &#x20;').tags).toEqual([])
  })
  it('stand in the memo as #words', () => {
    expect(joinMemo('Dinner', ['trip', 'two words'])).toBe('Dinner #trip'); expect(joinMemo('', ['trip'])).toBe('#trip'); expect([isWord('trip'), isWord('two words'), isWord('2026')]).toEqual([true, false, false])
    expect(splitMemo(' Dinner #TRIP #new ', ['trip'])).toEqual({ memo: 'Dinner', tags: ['trip', 'new'] }); expect(splitMemo('Invoice #4711')).toEqual({ memo: 'Invoice #4711', tags: [] })
    expect(memoParts('A #b, #4 #c')).toEqual([{ text: 'A ', tag: false }, { text: '#b', tag: true }, { text: ', #4 ', tag: false }, { text: '#c', tag: true }])
  })
  it('count every entry once per month, with several tags as an own part', () => {
    const s = new Store(), c = (id: string, date: string, amount: number, tags: string[], payee = 'P') => tx(id, date, amount, payee, { tags }); s.write([acc('a'), c('1', '2026-11-05', -100, ['Trip', 'Food']), c('2', '2026-12-05', -50, ['food', 'trip']), c('3', '2026-12-06', -30, ['Trip']), c('4', '2026-12-07', 10, ['trip']), c('5', '2026-12-08', -7, [], ''), c('6', '2026-12-09', 5, [], 'Shop')] as any)
    const b = s.budget(), name = comboName(b), t = trend(['2026-11', '2026-12'], (from, to) => byCombo(b, from, to, name), name)
    expect(t.total).toBe(170); expect(t.series.map(x => [x.name, x.values])).toEqual([['Food + Trip', [100, 50]], ['Trip', [0, 20]]]); expect(t.other).toEqual([0, 0])
    // Refunds and entries without a payee belong to the total
    const rows = byPayee(b, '2026-11', '2026-12', 'spending'); expect(rows.map(r => [r.name, r.amount])).toEqual([['P', 170], ['Without payee', 7], ['Shop', -5]])
  })
  it('adds, renames, counts and sums tags', () => {
    expect(addTag(['Trip'], ' #trip', [])).toEqual(['Trip']); expect(addTag([], 'WORK', ['Work'])).toEqual(['Work'])
    const s = new Store(), c = (id: string, amount: number, tags: string[]) => tx(id, '2026-12-05', amount, 'P', { tags }); s.write([acc('a'), c('1', -100, ['Trip', 'Food']), c('2', -50, ['trip']), c('3', -7, [])] as any)
    expect(allTags(s.data)).toEqual([{ name: 'Food', count: 1 }, { name: 'Trip', count: 2 }]); expect(byTag(s.budget(), '2026-12', '2026-12')).toEqual({ total: 150, rows: [{ id: 'trip', name: 'Trip', amount: 150 }, { id: 'food', name: 'Food', amount: 100 }] })
    s.write(replaceTag(s.data, 'Trip', 'Food')); expect(s.data.tx.get('1')!.tags).toEqual(['Food']); expect(s.data.tx.get('2')!.tags).toEqual(['Food']); s.write(replaceTag(s.data, 'food')); expect(allTags(s.data)).toEqual([])
  })
})

describe('account deletion', () => {
  it('removes the transactions and keeps the other side of transfers', () => {
    const s = new Store(); s.write([acc('a'), acc('b', { bankId: 'x', closed: true }), acc('t', { kind: 'tracking' }), { kind: 'group', id: 'g', patch: { name: 'G' } }, { kind: 'category', id: 'c', patch: { name: 'C', groupId: 'g' } }, tx('1', '2026-12-01', 1000, 'Pay', { accountId: 'b', categoryId: INCOME }), tx('2', '2026-12-02', -300, 'Shop', { accountId: 'b', categoryId: 'c' }), tx('3', '2026-12-03', -700, '', { accountId: 'b', transferId: '4' }), tx('4', '2026-12-03', 700, '', { transferId: '3' }), { kind: 'schedule', id: 's', patch: { accountId: 'a', toAccountId: 'b', amount: -1, start: '2030-01-01', every: 'once' } }] as any)
    const r = deleteAccount(s.data, 'b'), undo = s.write(r.changes), b = s.budget('2026-12'), m = b.months.get('2026-12')!; expect(r).toMatchObject({ transactions: 3, transfers: 1 }); expect(live(s.data.tx).map(t => t.id)).toEqual(['4']); expect(s.data.tx.get('4')).toMatchObject({ payee: 'Transfer from b', categoryId: INCOME, transferId: null, amount: 700 }); expect(live(s.data.schedule)).toEqual([]); expect(m.ready).toBe(700); expect(b.balances.get('a')).toBe(700)
    s.write(undo); expect(live(s.data.tx)).toHaveLength(4); expect(s.data.tx.get('4')!.transferId).toBe('3')
  })
})

describe('currency of an account', () => {
  const rates = new Rates({ DKK: { '2026-11-30': 7.5, '2026-12-10': 7.5 }, CHF: { '2026-11-30': 0.9375, '2026-12-10': 0.75 } }), cat = [{ kind: 'group', id: 'g', patch: { name: 'G' } }, { kind: 'category', id: 'c', patch: { name: 'C', groupId: 'g' } }, { kind: 'settings', id: 'main', patch: { currency: 'DKK' } }]
  const list = () => [acc('a'), acc('b'), ...cat, tx('1', '2026-12-01', 80000, 'Pay', { categoryId: INCOME }), tx('2', '2026-12-11', -10000, 'Shop', { splits: [{ categoryId: 'c', amount: -2500 }, { categoryId: 'c', amount: -7500 }] }), tx('3', '2026-12-11', -20001, 'Train', { categoryId: 'c', origAmount: -2000, origCurrency: 'CHF' }), tx('4', '2026-12-12', -10000, '', { transferId: '5' }), tx('5', '2026-12-12', 10000, '', { accountId: 'b', transferId: '4' }), { kind: 'schedule', id: 's', patch: { accountId: 'a', amount: -800, start: '2030-01-01', every: 'month', payee: 'P', categoryId: 'c' } }]
  it('converts at the rate of each date and keeps the values of the categories', () => {
    const s = new Store(); s.write(list() as any); s.setRates(rates.series); const before = s.budget('2026-12').months.get('2026-12')!.cats.get('c')!.activity, r = changeCurrency(s.data, 'a', 'CHF', 'convert', s.rates), undo = s.write(r.changes), t = (id: string) => s.data.tx.get(id)!
    expect(s.data.account.get('a')!.currency).toBe('CHF'); expect(t('1')).toMatchObject({ amount: 10000, origAmount: 80000, origCurrency: 'DKK' }); expect(t('2')).toMatchObject({ amount: -1000, splits: [{ amount: -250 }, { amount: -750 }] }); expect(t('3')).toMatchObject({ amount: -2000, origAmount: -20001, origCurrency: 'DKK' }); expect(t('4')).toMatchObject({ amount: -1000, origAmount: null }); expect(t('5').amount).toBe(10000); expect(s.data.schedule.get('s')).toMatchObject({ amount: -800, currency: 'DKK' })
    expect(r.balance).toBe(6000); expect(s.budget('2026-12').balances.get('a')).toBe(6000); expect(s.budget('2026-12').months.get('2026-12')!.cats.get('c')!.activity).toBe(before)
    // Back to the former currency, which restores the same amounts
    s.write(changeCurrency(s.data, 'a', 'DKK', 'convert', s.rates).changes); expect(['1', '2', '3'].map(id => t(id).amount)).toEqual([80000, -10000, -20001]); s.undo(); s.write(undo); expect(s.data.account.get('a')!.currency).toBe('DKK'); expect(t('3')).toMatchObject({ amount: -20001, origAmount: -2000 })
  })
  it('keeps the numbers when only the unit was wrong', () => {
    const s = new Store(); s.write(list() as any); s.setRates(rates.series); const r = changeCurrency(s.data, 'a', 'CHF', 'keep', s.rates); s.write(r.changes); expect(r.balance).toBe(39999); expect(s.data.tx.get('1')).toMatchObject({ amount: 80000 }); expect(s.data.tx.get('3')).toMatchObject({ amount: -20001, origAmount: null }); expect(covered(rates, ['DKK', 'EUR', 'CHF'], '2026-12-01')).toBe(true); expect(covered(rates, ['CHF'], '2020-01-01')).toBe(false)
  })
  // Entries of an account in francs: a purchase, one from Canada, a transfer, an entry with parts, a plan for a transfer and a loan
  const chain = new Rates({ DKK: { '2026-11-30': 7.4613, '2026-12-10': 7.4702 }, CHF: { '2026-11-30': 0.9371, '2026-12-10': 0.9283 }, CAD: { '2026-11-30': 1.6127, '2026-12-10': 1.6189 } })
  const swiss = () => { const s = new Store(); s.write([acc('a', { currency: 'CHF', loan: { rate: 2, payment: 50001, extra: 1003 } }), acc('b'), ...cat, tx('1', '2026-12-01', -1234, 'Shop', { categoryId: 'c' }), tx('2', '2026-12-02', -1000, 'Maple', { categoryId: 'c', origAmount: -1700, origCurrency: 'CAD' }), tx('3', '2026-12-11', -99999, '', { transferId: '4' }), tx('4', '2026-12-11', 804000, '', { accountId: 'b', transferId: '3' }),
    tx('5', '2026-12-12', -1001, 'Market', { splits: [{ categoryId: 'c', amount: -334 }, { categoryId: 'c', amount: -667 }] }), tx('6', '2026-12-12', -777, 'Note', { value: { amount: -6250, currency: 'DKK', of: -777 } }), { kind: 'schedule', id: 's', patch: { accountId: 'a', toAccountId: 'b', amount: -100003, received: 805000, start: '2030-01-01', every: 'month', payee: '', categoryId: null } }] as any); s.setRates(chain.series); return s }
  const view = (s: Store) => ({ loan: s.data.account.get('a')!.loan, plan: [s.data.schedule.get('s')!.amount, s.data.schedule.get('s')!.received], txs: ['1', '2', '3', '5', '6'].map(id => { const t = s.data.tx.get(id)!; return [t.amount, t.origAmount ?? null, t.origCurrency ?? null, t.value?.amount ?? null, t.splits?.map(p => p.amount)] }) })
  const go = (s: Store, to: string, how: 'convert' | 'keep' = 'convert') => s.write(changeCurrency(s.data, 'a', to, how, s.rates).changes)
  it('returns the same amounts after several changes, also for transfers, parts, plans and loans', () => {
    const s = swiss(), before = view(s), spent = () => s.budget('2026-12').months.get('2026-12')!.cats.get('c')!.activity, t = (id: string) => s.data.tx.get(id)!
    go(s, 'EUR'); expect(t('1')).toMatchObject({ origAmount: -1234, origCurrency: 'CHF' }); expect(t('2')).toMatchObject({ origAmount: -1700, origCurrency: 'CAD' }); expect(t('3')).toMatchObject({ origAmount: null }); expect(t('6').value!.amount).toBe(-6250)
    // The real original amounts stay visible, never the converted ones in euros
    go(s, 'CAD'); expect(t('1')).toMatchObject({ origAmount: -1234, origCurrency: 'CHF' }); expect(t('2')).toMatchObject({ amount: -1700, origAmount: -1000, origCurrency: 'CHF' }); expect(t('1').amount).toBe(Math.round(-1234 * chain.rate('CHF', 'CAD', '2026-12-01')!))
    go(s, 'CHF'); expect(view(s)).toEqual(before); expect(t('1').former).toBeNull()
    for (const c of ['DKK', 'EUR', 'DKK', 'CAD', 'CHF']) go(s, c); expect(view(s)).toEqual(before); expect(spent()).toBe(swiss().budget('2026-12').months.get('2026-12')!.cats.get('c')!.activity)
  })
  it('takes edited amounts and parts as new originals', () => {
    const s = swiss(); go(s, 'EUR'); s.write([{ kind: 'tx', id: '1', patch: { amount: -2000, origAmount: null, origCurrency: null } }, { kind: 'tx', id: '5', patch: { splits: s.data.tx.get('5')!.splits!.map((p, i) => ({ ...p, categoryId: i ? null : 'c' })) } }]); go(s, 'CHF')
    expect(s.data.tx.get('1')!.amount).not.toBe(-1234); expect(s.data.tx.get('5')!.splits).toMatchObject([{ amount: -334, categoryId: 'c' }, { amount: -667, categoryId: null }]); go(s, 'EUR'); expect(s.data.tx.get('1')!.amount).toBe(-2000)
  })
  it('keeps the original when only the unit was wrong, and converts without a rate for the first currency', () => {
    const s = swiss(), before = view(s); go(s, 'CAD', 'keep'); expect(s.data.tx.get('2')).toMatchObject({ amount: -1000, origAmount: null }); go(s, 'EUR', 'keep'); go(s, 'CHF', 'keep'); expect(view(s)).toEqual(before)
    // A conversion between two corrections of the unit returns step by step
    go(s, 'CAD', 'keep'); go(s, 'EUR'); go(s, 'CAD'); go(s, 'CHF', 'keep'); expect(view(s)).toEqual(before)
    go(s, 'EUR'); const euros = s.data.tx.get('3')!.amount; s.setRates({ DKK: chain.series.DKK, CAD: chain.series.CAD }); const r = changeCurrency(s.data, 'a', 'CAD', 'convert', new Rates({ CAD: chain.series.CAD })); expect(r.changes.find(c => c.id === '3')!.patch.amount).toBe(Math.round(euros * 1.6189))
  })
  it('converts accounts of a YNAB budget before the import', () => {
    let n = 0; const p = readPlan(plan(k => addDays('2026-12-31', -k)) as any, () => `n${n++}`, d => `${d.slice(0, 7)}-${n++}`), r = convertResult(p, 'DKK', { Everyday: { currency: 'CHF', how: 'convert' }, Fund: { currency: 'EUR', how: 'keep' } }, rates), d = apply(emptyData(), r.changes)
    expect(r.changes).toHaveLength(p.changes.length); expect(r.balances.map(b => b.currency)).toEqual(['CHF', 'DKK', 'EUR']); expect(r.balances[2].amount).toBe(p.balances[2].amount); const a = live(d.account).find(x => x.name === 'Everyday')!; expect(live(d.tx).filter(t => t.accountId === a.id).reduce((x, t) => x + t.amount, 0)).toBe(r.balances[0].amount); expect(live(d.tx).find(t => t.memo === 'Dinner')).toMatchObject({ amount: -995, origAmount: -9950, origCurrency: 'DKK' })
  })
})

describe('recognized bank entries', () => {
  it('wait for approval and can be separated', () => {
    const d = apply(emptyData(), [acc('a'), tx('own', '2026-12-05', -5000, 'Green Shop', { categoryId: 'food' })]), a = d.account.get('a')!, row = { date: '2026-12-06', amount: -5000, payee: 'GREEN SHOP 12', memo: '', bankId: 'r1' }
    apply(d, importChanges(matchRows([row], a, d), a, d, () => 'x', false)); expect(live(d.tx)).toHaveLength(1); expect(d.tx.get('own')).toMatchObject({ review: true, date: '2026-12-05', payee: 'Green Shop', matched: { entry: { date: '2026-12-06', amount: -5000 } } })
    apply(d, separate(d.tx.get('own')!)); const [own, bank] = live(d.tx); expect(live(d.tx)).toHaveLength(2); expect(own).toMatchObject({ importKey: null, review: false, matched: null, payee: 'Green Shop' }); expect(bank).toMatchObject({ date: '2026-12-06', review: true })
    // The next import knows the row, and the pair is no longer offered as a duplicate
    expect(matchRows([row], a, d)[0].state).toBe('known'); expect(findDuplicates(d)).toEqual([])
  })
})

describe('YNAB interface', () => {
  it('adds only missing repeating transactions to a budget that exists', () => {
    let n = 0; const r = readPlan(plan(k => addDays(today(), -k)) as any, () => `n${n++}`, d => `${d.slice(0, 7)}-${n++}`), d = apply(emptyData(), [acc('a', { name: 'everyday ' }), { kind: 'group', id: 'g', patch: { name: 'G' } }, { kind: 'category', id: 'c', patch: { name: 'Rent', groupId: 'g' } }])
    const m = missingSchedules(r, d, 'DKK'); expect(m).toMatchObject({ skipped: 1, existing: 0, changes: [{ kind: 'schedule', patch: { accountId: 'a', categoryId: 'c', payee: 'Landlord', every: 'month', amount: -400000, currency: null } }] })
    apply(d, m.changes); expect(missingSchedules(r, d, 'DKK')).toMatchObject({ skipped: 1, existing: 1, changes: [] })
    // An account in another currency keeps the amount of YNAB as the original one
    expect(missingSchedules(r, apply(emptyData(), [acc('a', { name: 'Everyday', currency: 'CHF' })]), 'DKK').changes[0].patch).toMatchObject({ currency: 'DKK', amount: -400000, categoryId: null })
  })
  it('reads a complete budget', () => {
    let n = 0; const r = readPlan(plan(k => addDays(today(), -k)) as any, () => `n${n++}`, d => `${d.slice(0, 7)}-${n++}`), d = apply(emptyData(), r.changes), at = (name: string) => live(d.account).find(x => x.name === name)!, cat = (name: string) => live(d.category).find(x => x.name === name)!
    expect(live(d.account).map(x => [x.name, x.kind, x.closed])).toEqual([['Everyday', 'cash', false], ['Card', 'credit', false], ['Fund', 'tracking', true]]); for (const b of r.balances) expect(b.amount).toBe(r.expected[b.name])
    expect(live(d.group).map(g => g.name)).toEqual(['Living', 'Saving']); expect(cat('Hobby')).toMatchObject({ hidden: true, groupId: cat('Food').groupId }); expect(cat('Food')).toMatchObject({ note: 'Weekly', target: { type: 'weekly', amount: 50000, weekday: 6 } }); expect(cat('Trip').target).toEqual({ type: 'bydate', amount: 900000, currency: 'DKK', due: '2027-06', every: 0 }); expect(cat('Buffer').target).toEqual({ type: 'bydate', amount: 100000, currency: 'DKK', every: 0 })
    expect([...d.assign.values()].map(x => x.amount)).toEqual([75025, 1000]); expect(d.settings.get(`note:${today().slice(0, 7)}`)!.note).toBe('First month')
    const main = live(d.tx).filter(t => t.accountId === at('Everyday').id), into = live(d.tx).find(t => t.accountId === at('Fund').id)!, out = main.find(t => t.id === into.transferId)!
    expect(main).toHaveLength(5); expect(out).toMatchObject({ amount: -30000, transferId: into.id, categoryId: cat('Trip').id, payee: '' }); expect(main.find(t => t.memo === 'Dinner')).toMatchObject({ payee: 'Supermarket', imported: 'NETTO CITY', review: false }); expect(main.filter(t => t.review)).toHaveLength(1); expect(main.filter(t => t.starting)).toHaveLength(1)
    // Flags are not imported, #words of the memo become tags
    expect(allTags(d)).toEqual([{ name: 'lake26', count: 1 }]); expect(main.find(t => t.tags?.length)!.memo).toBe('FX[-10.00USD>-70.00DKK#250101]')
    expect(live(d.schedule)).toMatchObject([{ payee: 'Landlord', every: 'month', amount: -400000, categoryId: cat('Rent').id }, { every: 'once', amount: -10000, accountId: at('Everyday').id, toAccountId: at('Fund').id }]); expect(r).toMatchObject({ goals: 4, schedules: 2, openTransfers: 0 }); expect(r.notes).toHaveLength(1)
  })
  it('converts goal intervals', () => {
    const g = (goal_cadence: number, goal_cadence_frequency = 1, more = {}) => readGoal({ goal_type: 'NEED', goal_cadence, goal_cadence_frequency, goal_target_date: '2027-03-31', ...more }, 'DKK', 100)
    expect(g(1)).toMatchObject({ type: 'monthly' }); expect(g(1, 1, { goal_needs_whole_amount: false })).toMatchObject({ type: 'refill' }); expect(g(1, 2)).toMatchObject({ type: 'bydate', every: 2 }); expect(g(4)).toMatchObject({ every: 3 }); expect(g(13)).toMatchObject({ every: 12, due: '2027-03' }); expect(g(14)).toMatchObject({ every: 24 }); expect(g(0)).toMatchObject({ every: 0 }); expect(g(2, 1, { goal_day: 0 })).toMatchObject({ weekday: 7 }); expect(readGoal({ goal_type: 'DEBT' }, 'DKK', 5)).toBeNull()
  })
})
it('proposes the YNAB account of a bank account across the turn of a month', () => {
  const d = emptyData(); d.account.set('a', { id: 'a', name: 'Salary', currency: 'DKK', kind: 'cash', sort: 0 } as any)
  for (const [id, date, amount] of [['t1', '2027-01-01', -2000], ['t2', '2026-12-30', -9950]] as const) d.tx.set(id, { id, accountId: 'a', date, amount, payee: 'Shop', importKey: `id:${id}` } as any)
  const ynab = (shift: string) => ({ balances: [{ name: 'Everyday', currency: 'DKK', kind: 'cash', amount: 0 }], changes: [{ kind: 'account', id: 'x', patch: { name: 'Everyday', currency: 'DKK' } }, { kind: 'tx', id: 'y1', patch: { accountId: 'x', date: shift, amount: -2000 } }, { kind: 'tx', id: 'y2', patch: { accountId: 'x', date: '2026-12-29', amount: -9950 } }] }) as any
  expect(guessLinks(ynab('2026-12-30'), d)).toEqual({ Everyday: 'a' }); expect(guessLinks(ynab('2026-12-20'), d)).toEqual({})
})
