import { describe, expect, it } from 'vitest'
import { budgetValue, computeBudget, monthResult } from '../src/core/budget'
import { addMonths, monthEnd, weekdayCount } from '../src/core/dates'
import { Rates } from '../src/core/fx'
import { guessMapping, importChanges, matchRows, readCamt, readCsv, readOfx, readQif } from '../src/core/import'
import { calculate, money, parseAmount, pressCents, sumOf, typeCents, typeSum } from '../src/core/money'
import { ageOfMoney, balanceHistory, incomeVsSpending, netWorth, runway, savingsRate, spending } from '../src/core/reports'
import { dates, dueChanges, continued, planOf, repeatId } from '../src/core/schedule'
import { plannedFor, spare } from '../src/core/planned'
import { autoAssign, isMuted, targetGap, toggleMuted } from '../src/core/targets'
import { INCOME, emptyData } from '../src/core/types'
import { readYnab } from '../src/core/ynab'
import { unzip } from '../src/core/zip'
import { measure } from '../src/ui/viewport'
import { zip } from './zip'
import { demoChanges, demoRates } from '../src/data/demo'
import { toCsv } from '../src/core/export'
import { repay } from '../src/core/loan'
import { Store, bulkAccount, bulkCategory, bulkDelete } from '../src/data/store'

const build = (rows: [any, string, any][]) => { const d = emptyData() as any; for (const [k, id, v] of rows) d[k].set(id, { id, sort: 0, ...v }); return d }
const base: [any, string, any][] = [['settings', 'main', { currency: 'DKK' }], ['account', 'a', { name: 'A', currency: 'DKK', kind: 'cash' }], ['account', 'b', { name: 'B', currency: 'CHF', kind: 'cash' }], ['account', 'p', { name: 'P', currency: 'DKK', kind: 'tracking' }], ['group', 'g', { name: 'G' }], ['category', 'c', { name: 'C', groupId: 'g' }], ['category', 'e', { name: 'E', groupId: 'g', sort: 1 }]]
const tx = (id: string, date: string, amount: number, categoryId: string | null, more = {}): [any, string, any] => ['tx', id, { accountId: 'a', date, amount, payee: id, categoryId, ...more }]
const as = (m: string, c: string, amount: number): [any, string, any] => ['assign', `${m}:${c}`, { amount, currency: 'DKK' }]
const rates = new Rates({ DKK: { '2026-01-01': 7.5, '2026-02-10': 7.5 }, CHF: { '2026-01-01': 1, '2026-01-20': 0.9375, '2026-02-10': 0.75 } })

describe('amounts', () => {
  it('reads common formats', () => {
    const cases: [string, number | null][] = [['1.234,56', 123456], ["1'234.50", 123450], ['1 234.56-', -123456], ['(12,50)', -1250], ['kr. 7 200.00', 720000], ['-kr. 12.5', -1250], ['kr.7200', 720000], ['1.234', 123400], ['1234.567', 123457], ['0.125', 13], ['.5', 50], ['1.234.567', 123456700], ['\u221245,10', -4510], ['', null], ['abc', null]]
    for (const [t, v] of cases) expect(parseAmount(t, 'DKK'), t).toBe(v)
    expect(parseAmount('1.500', 'JPY')).toBe(1500)
  })
  it('reads amounts with the symbols in use', () => { expect(parseAmount('SFr. 1 200.50', 'CHF')).toBe(120050); expect(parseAmount(money(-1234567, 'CHF'), 'CHF')).toBe(-1234567) })
  it('groups from 10 000 upward', () => { expect(money(999999, 'DKK')).toBe('kr.\u00a09999.99'); expect(money(-1000000, 'DKK')).toBe('-kr.\u00a010\u202f000.00'); expect(money(1500, 'JPY')).toBe('JPY\u00a01500') })
  it('handles calendar edges', () => { expect(addMonths('2026-01', -1)).toBe('2025-12'); expect(monthEnd('2028-02')).toBe('2028-02-29'); expect(weekdayCount('2026-12', 2)).toBe(5); expect(weekdayCount('2026-12', 1)).toBe(4) })
})

describe('envelopes', () => {
  it('carries positive balances and deducts overspending from the next month', () => {
    const d = build([...base, tx('i', '2026-01-02', 100000, INCOME), as('2026-01', 'c', 20000), as('2026-01', 'e', 30000), tx('x', '2026-01-10', -25000, 'c'), tx('y', '2026-01-11', -10000, 'e')]), b = computeBudget(d, rates, '2026-02-15')
    const jan = monthResult(b, '2026-01'), feb = monthResult(b, '2026-02')
    expect([jan.ready, jan.cats.get('c')!.available, jan.cats.get('e')!.available]).toEqual([50000, -5000, 20000])
    expect([feb.ready, feb.cats.get('c')!.available, feb.cats.get('e')!.available]).toEqual([45000, 0, 20000])
    expect(feb.ready + 20000).toBe(b.balances.get('a'))
  })
  it('reserves money assigned in later months', () => {
    const b = computeBudget(build([...base, tx('i', '2026-01-02', 100000, INCOME), as('2026-02', 'c', 30000)]), rates, '2026-01-15', '2026-02')
    expect([monthResult(b, '2026-01').ready, monthResult(b, '2026-02').ready]).toEqual([70000, 70000])
  })
  it('ignores transfers between budget accounts and counts transfers to tracking accounts', () => {
    const d = build([...base, ['account', 'a2', { name: 'A2', currency: 'DKK', kind: 'cash' }], tx('i', '2026-01-02', 100000, INCOME), tx('t1', '2026-01-03', -4000, null, { transferId: 't2' }), tx('t2', '2026-01-03', 4000, null, { accountId: 'a2', transferId: 't1' }), tx('u1', '2026-01-04', -7000, 'c', { transferId: 'u2' }), tx('u2', '2026-01-04', 7000, null, { accountId: 'p', transferId: 'u1' })])
    const r = monthResult(computeBudget(d, rates, '2026-01-31'), '2026-01')
    expect([r.ready, r.uncategorized, r.cats.get('c')!.activity]).toEqual([100000, 0, -7000])
  })
  it('shows exchange rate changes separately and keeps envelopes equal to account value', () => {
    const d = build([...base, tx('i', '2026-01-02', 10000, INCOME, { accountId: 'b' }), tx('x', '2026-01-21', -1000, 'c', { accountId: 'b' }), as('2026-01', 'c', 8000)]), b = computeBudget(d, rates, '2026-02-15'), jan = monthResult(b, '2026-01'), feb = monthResult(b, '2026-02')
    // 100 CHF at 7.5 received, 10 CHF at 8 spent, 90 CHF worth 720 at the end of January and 900 in February
    expect([jan.income, jan.cats.get('c')!.activity, jan.fx, jan.ready]).toEqual([75000, -8000, 5000, 72000])
    expect([feb.fx, feb.ready]).toEqual([18000, 90000])
  })
  it('uses the exact original amount and distributes splits without rounding loss', () => {
    const d = build([...base, tx('x', '2026-01-21', -1251, null, { accountId: 'b', origAmount: -10001, origCurrency: 'DKK', splits: [{ categoryId: 'c', amount: -417 }, { categoryId: 'e', amount: -834 }] })]), r = monthResult(computeBudget(d, rates, '2026-01-31'), '2026-01')
    expect(r.cats.get('c')!.activity + r.cats.get('e')!.activity).toBe(-10001)
  })
  it('reports currencies without a rate', () => { expect(computeBudget(build([...base, tx('i', '2026-01-02', 100, INCOME, { accountId: 'b' })]), new Rates(), '2026-01-31').missing).toContain('CHF') })
  it('holds in every month of the sample data and in every budget currency', () => {
    for (const currency of ['DKK', 'CHF', 'EUR']) {
      const s = new Store(); s.write(demoChanges()); s.setRates(demoRates()); s.write([{ kind: 'settings', id: 'main', patch: { currency } }])
      const b = s.budget()
      let ahead = 0
      for (const r of [...b.months.values()].reverse()) {
        const parts = r.carried + r.income + r.uncategorized + r.fx + r.overspentBefore - r.assigned - r.assignedAhead
        expect(r.ready).toBe(parts)
        ahead += r.assignedAhead
      }
      expect(ahead).toBeGreaterThanOrEqual(0)
      // Ready to Assign plus all envelopes equals the value of the budget accounts
      const now = b.months.get(b.today.slice(0, 7))!, value = ['a1', 'a2', 'a3'].reduce((n, a) => n + Math.round(b.balances.get(a)! * s.rates.rate(s.data.account.get(a)!.currency, currency, b.today)!), 0)
      expect(Math.abs(now.ready + [...now.cats.values()].reduce((n, c) => n + c.available, 0) - value)).toBeLessThanOrEqual(2)
    }
  })
})

describe('targets and auto-assign', () => {
  const m = { carry: 1000, assigned: 500, activity: 0, available: 1500 }, gap = (t: any) => targetGap({ currency: 'DKK', ...t }, m, '2026-12', 'DKK', rates, '2026-12-01')
  it('calculates the missing amount', () => {
    expect(gap({ type: 'monthly', amount: 3000 })).toBe(2500); expect(gap({ type: 'refill', amount: 3000 })).toBe(1500); expect(gap({ type: 'weekly', amount: 1000, weekday: 2 })).toBe(4500)
    expect(gap({ type: 'bydate', amount: 7000, due: '2027-02' })).toBe(1500); expect(gap({ type: 'bydate', amount: 7000, due: '2026-01', every: 12 })).toBe(2500); expect(gap({ type: 'bydate', amount: 7000, due: '2026-01' })).toBe(0); expect(gap({ type: 'bydate', amount: 7000 })).toBe(0)
  })
  it('never assigns more than available for underfunded categories', () => {
    const d = build([...base, tx('i', '2026-01-02', 1000, INCOME)]); d.category.get('c').target = { type: 'monthly', amount: 700, currency: 'DKK' }; d.category.get('e').target = { type: 'monthly', amount: 700, currency: 'DKK' }
    const p = autoAssign('underfunded', d, computeBudget(d, rates, '2026-01-15'), '2026-01', rates)
    expect([p.total, p.delta, p.changes.get('c'), p.changes.get('e')]).toEqual([1400, 1000, 700, 300])
  })
  it('counts planned payments of a month as money needed', () => {
    const d = build([...base, tx('i', '2026-01-02', 5000, INCOME), as('2026-01', 'c', 1000), as('2026-01', 'e', 500), tx('x', '2026-01-03', -200, 'c')])
    const plan = (id: string, v: any) => d.schedule.set(id, { id, accountId: 'a', payee: id, every: 'month', ...v })
    plan('rent', { amount: -900, start: '2026-01-20', categoryId: 'c' }); plan('split', { amount: -400, start: '2026-01-25', every: 'once', categoryId: null, splits: [{ categoryId: 'c', amount: -100 }, { categoryId: 'e', amount: -300 }] })
    plan('pay', { amount: 9000, start: '2026-01-28', categoryId: INCOME }); plan('move', { amount: -700, start: '2026-01-28', categoryId: 'e', toAccountId: 'b' }); plan('invest', { amount: -50, start: '2026-01-29', categoryId: 'e', toAccountId: 'p' })
    const b = computeBudget(d, rates, '2026-01-15', '2026-02'), jan = plannedFor(d, b, '2026-01', rates), feb = plannedFor(d, b, '2026-02', rates), m = monthResult(b, '2026-01').cats
    expect([jan.get('c')!.amount, jan.get('e')!.amount]).toEqual([1000, 350])
    // 800 available and 1000 planned leave 200 to budget, the other category keeps 150
    expect(autoAssign('underfunded', d, b, '2026-01', rates).changes).toEqual(new Map([['c', 1200]])); expect([spare(m.get('c')!.available, jan.get('c')!), spare(m.get('e')!.available, jan.get('e')!)]).toEqual([0, 150])
    // In February the money that January still needs is not counted as carried over
    expect([feb.get('c')!.amount, feb.get('c')!.held, feb.get('e')!.amount, feb.get('e')!.held]).toEqual([900, 800, 50, 350]); expect(autoAssign('underfunded', d, b, '2026-02', rates).total).toBe(900)
    // A goal and planned payments overlap, the larger need counts
    d.category.get('c').target = { type: 'monthly', amount: 1100, currency: 'DKK' }; expect(autoAssign('underfunded', d, b, '2026-01', rates).changes.get('c')).toBe(1200)
    d.category.get('c').target.amount = 1500; expect(autoAssign('underfunded', d, b, '2026-01', rates).changes.get('c')).toBe(1500)
  })
  it('asks for no goal money in a muted month only', () => {
    const d = build([...base, tx('i', '2026-01-02', 5000, INCOME), tx('x', '2026-01-03', -200, 'c')]), c = d.category.get('c'), total = (m: string) => autoAssign('underfunded', d, computeBudget(d, rates, '2026-01-15', '2026-02'), m, rates, new Set(['c'])).total
    c.target = { type: 'monthly', amount: 700, currency: 'DKK' }; expect([total('2026-01'), total('2026-02')]).toEqual([700, 700])
    // Overspending still counts
    c.muted = toggleMuted(c, '2026-01'); expect(isMuted(c, '2026-01')).toBe(true); expect([total('2026-01'), total('2026-02')]).toEqual([200, 700])
    c.muted = toggleMuted(c, '2026-01'); expect(c.muted).toEqual([]); expect(total('2026-01')).toBe(700)
    // Planned payments still count
    c.muted = ['2026-02']; d.schedule.set('p', { id: 'p', accountId: 'a', payee: 'p', every: 'once', amount: -300, start: '2026-02-20', categoryId: 'c' } as any); expect(total('2026-02')).toBe(300)
  })
  it('averages from the first used month', () => {
    const d = build([...base, as('2026-02', 'c', 900), as('2026-03', 'c', 300), tx('x', '2026-03-02', -500, 'c')]), b = computeBudget(d, rates, '2026-04-10')
    expect([autoAssign('avgAssigned', d, b, '2026-04', rates).total, autoAssign('avgSpent', d, b, '2026-04', rates).total, autoAssign('assignedLast', d, b, '2026-04', rates).total]).toEqual([600, 250, 300])
  })
})

describe('reports', () => {
  it('reports spending, income, net worth and age of money', () => {
    const d = build([...base, tx('s', '2026-01-01', 5000, INCOME, { starting: true }), tx('i', '2026-01-11', 100000, INCOME), ...Array.from({ length: 10 }, (_, i) => tx(`x${i}`, '2026-01-21', -1000, 'c')), tx('r', '2026-01-22', 300, 'c'), tx('p', '2026-01-05', 9000, null, { accountId: 'p' })]), b = computeBudget(d, rates, '2026-01-31')
    expect(spending(d, b, '2026-01', '2026-01')).toEqual([{ id: 'c', name: 'C', amount: 9700 }]); expect(incomeVsSpending(b, ['2026-01'])).toEqual([{ month: '2026-01', income: 100000, spending: 9700 }]); expect(netWorth(d, b, rates, ['2026-01'])[0].net).toBe(104300)
    // Five outflows use money that is 20 days old, five use money that is 10 days old
    expect(ageOfMoney(b, ['2025-12-31', '2026-01-31'])).toEqual([{ date: '2025-12-31', days: null }, { date: '2026-01-31', days: 15 }])
  })
  it('divides the money of each month end by the average spending before it', () => {
    const d = build([...base, tx('s', '2025-09-01', 10000, INCOME, { starting: true }), ...['09', '10', '11', '12'].map(m => tx(`x${m}`, `2025-${m}-15`, -1000, 'c')), tx('n', '2026-01-10', -3000, 'c'), tx('p', '2025-09-05', 9000, null, { accountId: 'p' })]), r = runway(d, computeBudget(d, rates, '2026-01-20'), rates, ['2025-10', '2025-11', '2025-12', '2026-01'])
    // Two full months are not enough for the past, tracking accounts and the unfinished month do not count
    expect(r.map(x => x.length)).toEqual([null, 7, 6, 3]); expect(r[3]).toMatchObject({ cash: 3000, average: 1000 })
  })
  it('leaves out balances from before the first transaction of an account', () => {
    const d = build([...base, tx('s', '2025-10-05', 500, INCOME, { starting: true }), tx('p', '2025-12-05', 900, null, { accountId: 'p' }), tx('q', '2025-12-20', -900, null, { accountId: 'p' })]), h = balanceHistory(d, computeBudget(d, rates, '2026-01-20'), rates, ['2025-10', '2025-11', '2025-12', '2026-01']), at = (id: string) => h.find(x => x.account.id === id)!.values
    // An emptied account keeps its line, an account without transactions has none
    expect(at('a')).toEqual([500, 500, 500, 500]); expect(at('p')).toEqual([null, null, 0, 0]); expect(at('b')).toEqual([null, null, null, null])
  })
  it('counts money moved to tracking accounts as saved', () => {
    const d = build([...base, tx('s', '2025-10-01', 10000, INCOME, { starting: true }), ...['10', '11', '12'].flatMap(m => [tx(`i${m}`, `2025-${m}-01`, 5000, INCOME), tx(`x${m}`, `2025-${m}-15`, -3000, 'c')]), tx('t', '2025-12-20', -1000, 'e', { transferId: 'u' }), tx('u', '2025-12-20', 1000, null, { accountId: 'p', transferId: 't' })]), r = savingsRate(d, computeBudget(d, rates, '2026-01-20'), ['2025-10', '2025-11', '2025-12'])
    // The opening balance is no income, and fewer than three months give no rate
    expect(r.map(x => x.rate)).toEqual([null, null, 0.4]); expect(r[2]).toMatchObject({ income: 15000, spent: 9000 })
    // The period can be shorter
    expect(savingsRate(d, computeBudget(d, rates, '2026-01-20'), ['2025-11', '2025-12'], 2)[1]).toMatchObject({ months: ['2025-11', '2025-12'], income: 10000, spent: 6000, rate: 0.4 })
  })
})

describe('bank files', () => {
  const acc = (d: any) => d.account.get('a')
  it('reads a Danish export', () => {
    const t = 'Dato;Tekst;Beløb;Saldo\n31.12.2026;"Netto; Nørrebro";-1.234,50;10,00\n30.12.2026;Løn;25.000,00;11,00\n', r = readCsv(t, guessMapping(t), 'DKK')
    expect(r).toEqual({ failed: 0, rows: [{ date: '2026-12-31', amount: -123450, payee: 'Netto; Nørrebro', memo: '', bankId: undefined }, { date: '2026-12-30', amount: 2500000, payee: 'Løn', memo: '', bankId: undefined }] })
  })
  it('skips account details and reads debit and credit columns', () => {
    const t = 'Account number:;0000\nFrom:;2026-12-01\n\nTrade date;Booking date;Currency;Debit;Credit;Balance;Transaction no.;Description1;Description2\n2026-12-30;2026-12-30;CHF;-12.50;;100;N1;Coop;Bern\n2026-12-29;2026-12-29;CHF;;1\'000.00;112;N2;Salary;\n', r = readCsv(t, guessMapping(t), 'CHF').rows
    expect(r.map(x => [x.date, x.amount, x.payee, x.bankId])).toEqual([['2026-12-30', -1250, 'Coop', 'N1'], ['2026-12-29', 100000, 'Salary', 'N2']])
  })
  it('reads OFX, QIF and CAMT', () => {
    expect(readOfx('<OFX><STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261231120000[0:GMT]<TRNAMT>-5.00<FITID>9<NAME>A &amp; B</STMTTRN></OFX>', 'DKK')).toEqual([{ date: '2026-12-31', amount: -500, payee: 'A & B', memo: '', bankId: '9' }])
    expect(readQif("!Type:Bank\nD31/12'26\nT-1,234.50\nPShop\nMnote\n^\n", 'DKK')).toEqual([{ date: '2026-12-31', amount: -123450, payee: 'Shop', memo: 'note' }])
    const c = '<ns:Ntry><ns:Amt Ccy="CHF">12.50</ns:Amt><ns:CdtDbtInd>DBIT</ns:CdtDbtInd><ns:Sts>BOOK</ns:Sts><ns:BookgDt><ns:Dt>2026-12-30</ns:Dt></ns:BookgDt><ns:AcctSvcrRef>R1</ns:AcctSvcrRef><ns:NtryDtls><ns:TxDtls><ns:RltdPties><ns:Dbtr><ns:Nm>Me</ns:Nm></ns:Dbtr><ns:Cdtr><ns:Nm>Coop</ns:Nm></ns:Cdtr></ns:RltdPties></ns:TxDtls></ns:NtryDtls></ns:Ntry>'
    expect(readCamt(c, 'CHF')).toMatchObject([{ date: '2026-12-30', amount: -1250, payee: 'Coop', bankId: 'R1', currency: 'CHF' }])
  })
  it('merges manual entries, keeps equal purchases apart and imports nothing twice', () => {
    const d = build([...base, tx('manual', '2026-01-08', -3500, 'c', { payee: 'Cafe' }), tx('far', '2025-12-01', -3500, 'e')]), row = (date: string) => ({ date, amount: -3500, payee: 'CAFE', memo: '' }), rows = [row('2026-01-10'), row('2026-01-10'), row('2026-01-11')]
    let m = matchRows(rows, acc(d), d), n = 0
    expect(m.map(r => r.state)).toEqual(['match', 'new', 'new']); expect(m[1].categoryId).toBe('c')
    for (const w of importChanges(m, acc(d), d, () => `n${n++}`, false)) d.tx.set(w.id, { ...(d.tx.get(w.id) ?? { id: w.id }), ...w.patch })
    expect(d.tx.get('manual')).toMatchObject({ date: '2026-01-08', payee: 'Cafe' })
    m = matchRows(rows, acc(d), d); expect(m.map(r => r.state)).toEqual(['known', 'known', 'known'])
    d.tx.get('n0').deleted = true
    expect(matchRows(rows, acc(d), d).filter(r => r.state === 'new').length).toBe(0); expect(matchRows(rows, acc(d), d, true).filter(r => r.state === 'new').length).toBe(1)
  })
  it('keeps the current balance when history is imported before the opening balance', () => {
    const d = build([...base, tx('s', '2026-01-20', 10000, INCOME, { starting: true })]), w = importChanges(matchRows([{ date: '2026-01-10', amount: -3000, payee: 'x', memo: '' }], acc(d), d), acc(d), d, () => 'n', true)
    expect(w[1]).toEqual({ kind: 'tx', id: 's', patch: { amount: 13000, date: '2026-01-09' } })
  })
  it('migrates a YNAB export', () => {
    const reg = '"Account","Flag","Date","Payee","Category Group/Category","Category Group","Category","Memo","Outflow","Inflow","Cleared"\n"Main","","31/12/2026","Shop","Food: Groceries","Food","Groceries","","kr. 1 200.50","kr. 0.00","Cleared"\n"Main","","30/12/2026","Transfer : Save","","","","","kr. 100.00","kr. 0.00","Cleared"\n"Save","","30/12/2026","Transfer : Main","","","","","kr. 0.00","kr. 100.00","Cleared"\n"Main","","01/12/2026","Starting Balance","Inflow: Ready to Assign","Inflow","Ready to Assign","","kr. 0.00","kr. 5 000.00","Reconciled"\n"Save","","01/12/2026","Starting Balance","Inflow: Ready to Assign","Inflow","Ready to Assign","","kr. 0.00","kr. 10.00","Reconciled"\n'
    const plan = '"Month","Category Group/Category","Category Group","Category","Assigned","Activity","Available"\n"Dec 2026","Food: Groceries","Food","Groceries","kr. 1 500.00","-kr. 1 200.50","kr. 299.50"\n'
    let n = 0
    const r = readYnab(reg, plan, 'DKK', () => `i${n++}`, d => `${d.slice(0, 7)}-${n++}`), s = new Store(); s.write([{ kind: 'settings', id: 'main', patch: { currency: 'DKK' } }, ...r.changes])
    expect(r).toMatchObject({ failed: 0, transactions: 5, categories: 1, openTransfers: 0, balances: [{ name: 'Main', amount: 369950 }, { name: 'Save', amount: 11000 }] })
    const m = computeBudget(s.data, rates, '2026-12-31').months.get('2026-12')!
    expect([[...m.cats.values()][0].available, m.ready]).toEqual([29950, 351000])
  })
  it('sets type and currency of accounts and recognizes credit cards', () => {
    const reg = '"Account","Date","Payee","Category Group","Category","Memo","Outflow","Inflow"\n"Card","31/12/2026","Shop","Food","Groceries","","20.00","0.00"\n"Swiss","30/12/2026","Shop","Food","Groceries","","5.00","0.00"\n', plan = '"Month","Category Group","Category","Assigned"\n"Dec 2026","Credit Card Payments","Card","0.00"\n'
    let n = 0
    const r = readYnab(reg, plan, 'DKK', () => `i${n++}`, d => `${d.slice(0, 7)}-${n++}`, { Swiss: { currency: 'CHF' } })
    expect(r.balances).toEqual([{ name: 'Card', amount: -2000, kind: 'credit', currency: 'DKK' }, { name: 'Swiss', amount: -500, kind: 'cash', currency: 'CHF' }])
  })
  it('reads compressed and stored files of a ZIP archive', async () => {
    const files = await unzip(new Uint8Array(zip({ 'My Budget - Register.csv': 'æ'.repeat(500), 'folder/': '', 'Plan.csv': 'x' })))
    expect(files.map(f => [f.name, new TextDecoder().decode(f.bytes)])).toEqual([['My Budget - Register.csv', 'æ'.repeat(500)], ['Plan.csv', 'x']])
  })
})

describe('planning and editing', () => {
  it('calculates in the amount keypad', () => { expect(calculate('3100+250', 'DKK')).toBe(335000); expect(calculate('2+3*4', 'DKK')).toBe(1400) })
  it('reads typed digits as cents', () => {
    expect(['3', '0.030', '0.300', '300', '-1250', '-', ''].map(x => typeCents(x, 'DKK'))).toEqual(['0.03', '0.30', '3.00', '3.00', '-12.50', '-', '']); expect(typeCents('300', 'JPY')).toBe('300')
    expect(['300', '3.00+', '3.00+5', '3.00+0.050', '3.00+-', '3.00-+', '-3.00-2'].map(x => typeSum(x, 'DKK'))).toEqual(['3.00', '3.00+', '3.00+0.05', '3.00+0.50', '3.00-', '3.00+', '-3.00-0.02']); expect([typeSum('3.00+0.0', 'DKK', true), typeSum('3.0', 'DKK', true)]).toEqual(['3.00+', '0.30'])
    expect(['3.00+0.50', '3.00-5.00', '3.00+', '4.00', '', '1.00+2.00-0.50'].map(x => sumOf(x, 'DKK'))).toEqual([350, -200, 300, 400, null, 250])
    expect([typeCents('3.0', 'DKK', true), typeCents('0.0', 'DKK', true)]).toEqual(['0.30', ''])
    const keys = (l: string) => [...l].reduce((x, k) => pressCents(x, k === '<' ? 'back' : k, 'DKK'), ''), sum = (x: string, l: string) => [...l].reduce((y, k) => pressCents(y, k, 'DKK'), x)
    expect(keys('30.0')).toBe('3.00'); expect(keys('300<')).toBe('0.30'); expect(keys('3<')).toBe('')
    expect(calculate(sum('3.00+', '250'), 'DKK')).toBe(550); expect(calculate(sum('3.00*', '1.5'), 'DKK')).toBe(450); expect(calculate(sum('12.00/', '12'), 'DKK')).toBe(100)
  })
  it('separates a height that iOS did not restore from an open keyboard', () => {
    const seen = new Map<number, number>(); expect(measure(seen, 390, 844)).toEqual({ full: 844, short: 0 }); expect(measure(seen, 390, 776)).toEqual({ full: 844, short: 68 }); expect(measure(seen, 390, 500)).toEqual({ full: 844, short: 0 }); expect(measure(seen, 844, 390)).toEqual({ full: 390, short: 0 })
  })
  it('keeps month-end dates in shorter months', () => {
    expect(dates({ id: 's', start: '2026-01-31', every: 'month' } as never, '2026-04-30')).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30'])
  })
  it('records due occurrences once', () => {
    const s = new Store()
    s.write([{ kind: 'account', id: 'a', patch: { name: 'A', currency: 'DKK', kind: 'cash' } }, { kind: 'schedule', id: 's', patch: { accountId: 'a', payee: 'Rent', amount: -100, start: '2026-01-01', categoryId: null, every: 'month' } }])
    const first = dueChanges(s.data, '2026-02-15', s.rates); expect(first).toHaveLength(2)
    s.write(first); expect(dueChanges(s.data, '2026-02-15', s.rates)).toHaveLength(0)
  })
  it('undoes and redoes a change', () => {
    const s = new Store(), name = () => s.data.account.get('a')?.name
    s.write([{ kind: 'account', id: 'a', patch: { name: 'A', currency: 'DKK', kind: 'cash' } }]); s.write([{ kind: 'account', id: 'a', patch: { name: 'B' } }])
    s.undo(); expect(name()).toBe('A'); s.redo(); expect(name()).toBe('B')
  })
})

describe('recurring transfers, foreign currencies and splits', () => {
  const setup = (plan: object, series: any = { DKK: { '2026-03-02': 7.5 }, CHF: { '2026-03-02': 0.9375 } }) => {
    const s = new Store(); s.setRates(series)
    s.write([{ kind: 'account', id: 'a', patch: { name: 'A', currency: 'DKK', kind: 'cash' } }, { kind: 'account', id: 'c', patch: { name: 'C', currency: 'CHF', kind: 'cash' } }, { kind: 'schedule', id: 's', patch: { accountId: 'a', payee: 'P', memo: '', start: '2026-03-03', categoryId: null, every: 'month', ...plan } }])
    s.enter(dueChanges(s.data, '2026-03-03', s.rates)); return s
  }
  it('enters both sides of a transfer and converts the received amount', () => {
    const s = setup({ amount: -80000, toAccountId: 'c' }), t = [...s.data.tx.values()]
    expect(t.map(x => [x.accountId, x.amount])).toEqual([['a', -80000], ['c', 10000]]); expect(t[0].transferId).toBe(t[1].id); expect(t[1].transferId).toBe(t[0].id); expect(s.past).toHaveLength(1)
    expect([...setup({ amount: -80000, toAccountId: 'c', received: 9900 }).data.tx.values()][1].amount).toBe(9900)
  })
  it('converts a foreign amount at the rate of the date and scales split parts', () => {
    const t = [...setup({ amount: -1000, currency: 'CHF', splits: [{ categoryId: 'x', amount: -3000 }, { categoryId: 'y', amount: -6001 }] }).data.tx.values()][0]
    expect(t).toMatchObject({ amount: -8000, origAmount: -1000, origCurrency: 'CHF' }); expect(t.splits!.map(p => p.amount)).toEqual([-2666, -5334])
  })
  it('waits for a current exchange rate', () => { expect(setup({ amount: -1000, currency: 'CHF' }, { DKK: { '2026-02-02': 7.5 }, CHF: { '2026-02-02': 1 } }).data.tx.size).toBe(0) })
})

describe('several transactions at once', () => {
  const s = new Store(), tx = (id: string, accountId: string, p: object = {}) => ({ kind: 'tx' as const, id, patch: { accountId, date: '2026-03-01', amount: -100, payee: id, categoryId: 'x', ...p } })
  s.write([...[['a', 'DKK', 'cash'], ['b', 'DKK', 'cash'], ['c', 'CHF', 'cash'], ['t', 'DKK', 'tracking']].map(([id, currency, kind]) => ({ kind: 'account' as const, id, patch: { name: id, currency, kind } })), tx('1', 'a', { review: true }), tx('2', 'c'), tx('3', 'a', { transferId: '4' }), tx('4', 'b', { transferId: '3', amount: 100 }), tx('5', 't', { categoryId: null }), tx('6', 'a', { splits: [{ categoryId: 'x', amount: -100 }] })])
  const all = [...s.data.tx.values()]
  it('leaves out entries to which a change does not apply', () => {
    expect(bulkCategory(s.data, all, 'y')).toMatchObject({ skipped: 3 }); expect(bulkCategory(s.data, all, 'y').changes.map(c => c.id)).toEqual(['1', '2', '6'])
    expect(bulkAccount(s.data, all, 'b').changes.map(c => c.id)).toEqual(['1', '5', '6']); expect(bulkAccount(s.data, all, 't').changes[0].patch).toMatchObject({ accountId: 't', categoryId: null })
  })
  it('deletes both sides of a transfer once', () => { expect(bulkDelete(s.data, all.filter(t => t.transferId)).changes).toHaveLength(2) })
})

describe('export', () => {
  it('writes both number formats, splits, original amounts and harmless text', () => {
    const s = new Store(); s.setRates({ DKK: { '2026-01-01': 7.5 }, CHF: { '2026-01-01': 0.9375 } })
    s.write([{ kind: 'account', id: 'c', patch: { name: 'Swiss; "main"', currency: 'CHF', kind: 'cash' } }, { kind: 'group', id: 'g', patch: { name: 'Daily' } }, { kind: 'category', id: 'x', patch: { name: 'Food', groupId: 'g' } }, { kind: 'tx', id: '1', patch: { accountId: 'c', date: '2026-01-02', amount: -1000, payee: '=SUM(A1)', memo: 'm', origAmount: -8001, origCurrency: 'DKK', splits: [{ categoryId: 'x', amount: -250 }, { categoryId: null, amount: -750 }] } }])
    const l = toCsv(s.data, s.rates, [...s.data.tx.values()], 'local').split('\r\n')
    expect(l[1]).toBe(`2026-01-02;"Swiss; ""main""";'=SUM(A1);Daily;Food;m;-2,50;CHF;-20,00;DKK;-20,00;DKK;;;CHF;8,001;Stored amounts;1`); expect(l[2]).toContain('-7,50;CHF;-60,01;DKK'); expect(l).toHaveLength(4)
    expect(toCsv(s.data, s.rates, [...s.data.tx.values()], 'plain')).toContain(',-2.50,CHF,-20.00,DKK,')
  })
})

describe('loan', () => {
  it('calculates term and interest', () => {
    expect(repay(120000, { rate: 0, payment: 10000, extra: 0 })).toMatchObject({ months: 12, interest: 0 })
    // Reference: annuity formula n = -ln(1 - P r / A) / ln(1 + r) for 100 000.00 at 6 percent and 1000.00 per month
    const r = repay(10000000, { rate: 6, payment: 100000, extra: 0 }); expect(r.months).toBe(Math.ceil(-Math.log(1 - 100000 * 0.005 / 1000) / Math.log(1.005))); expect(r.balances.at(-1)).toBe(0)
    expect(repay(10000000, { rate: 6, payment: 50000, extra: 0 }).months).toBeNull(); expect(repay(10000000, { rate: 6, payment: 100000, extra: 50000 }).interest).toBeLessThan(r.interest)
  })
})

describe('value in the budget currency', () => {
  const at = { rate: () => 5 } as any, tx = (x: object) => ({ id: 't', accountId: 'a', date: '2026-12-01', amount: -2000, ...x }) as any
  it('uses exact amounts before the rate of the date', () => {
    expect(budgetValue(tx({}), 'CAD', 'DKK', at)).toBe(-10000)
    expect(budgetValue(tx({ origCurrency: 'DKK', origAmount: -9900 }), 'CAD', 'DKK', at)).toBe(-9900)
    expect(budgetValue(tx({ origCurrency: 'CHF', origAmount: -1200, value: { amount: -9700, currency: 'DKK', of: -2000 } }), 'CAD', 'DKK', at)).toBe(-9700)
  })
})

describe('repeating an existing entry', () => {
  it('plans only dates after the entry and after today', () => {
    expect(continued('2026-12-24', 'month', '2027-01-01')).toEqual({ start: '2027-01-24', day: null })
    expect(continued('2026-09-10', 'month', '2027-01-10')).toEqual({ start: '2027-02-10', day: null })
    expect(continued('2026-12-24', 'week', '2027-01-01').start).toBe('2027-01-07')
    expect(continued('2027-03-05', 'year', '2027-01-01').start).toBe('2028-03-05')
  })
  it('keeps the end of the month', () => {
    const c = continued('2027-01-31', 'month', '2027-02-01'); expect(c).toEqual({ start: '2027-02-28', day: 31 })
    expect(dates({ id: 's', every: 'month', ...c } as never, '2027-04-30')).toEqual(['2027-02-28', '2027-03-31', '2027-04-30'])
  })
  it('finds the plan behind an entry', () => {
    const plan = (id: string, x = {}) => [id, { id, every: 'month', ...x }] as const, d = { schedule: new Map<string, any>([plan('p1'), plan('2026-12-a-repeat'), plan('gone', { deleted: true })]) } as any, t = (id: string) => ({ id }) as any
    expect(planOf(d, t('2027-01-plan-p1-2027-01-05'))?.id).toBe('p1'); expect(planOf(d, t('2026-12-a'))?.id).toBe(repeatId(t('2026-12-a')))
    expect(planOf(d, t('2027-01-plan-gone-2027-01-05'))).toBeUndefined(); expect(planOf(d, t('2026-12-b'))).toBeUndefined()
  })
})
