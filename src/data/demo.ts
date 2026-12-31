// Invented sample data for the preview. Exchange rates are rounded sample values, not published rates.
import { addDays, addMonths, dayNumber, daysInMonth, monthOf, monthRange, today } from '../core/dates'
import { RateSeries } from '../core/fx'
import { INCOME, Target } from '../core/types'
import { Change, setAssigned } from './store'

const PER_EURO: Record<string, number> = { DKK: 7.46, CHF: 0.93, USD: 1.16, GBP: 0.87, SEK: 11.0, NOK: 11.7 }

export function demoRates(): RateSeries {
  const out: RateSeries = {}, end = today(), start = addDays(end, -400)
  Object.entries(PER_EURO).forEach(([c, r], i) => {
    out[c] = {}
    for (let d = 0; d <= 400; d++) out[c][addDays(start, d)] = Number((r * (1 + (c === 'DKK' ? 0.0003 : 0.012) * Math.sin((d + i * 40) / 45))).toFixed(5))
  })
  return out
}

export function demoChanges(): Change[] {
  // Fixed seed, so every visit shows the same data
  let seed = 7
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const between = (a: number, b: number) => Math.round((a + rnd() * (b - a)) * 100)
  const now = today(), current = monthOf(now), first = addMonths(current, -11), out: Change[] = []
  const put = (kind: Change['kind'], id: string, patch: Record<string, unknown>) => out.push({ kind, id, patch })
  put('settings', 'main', { currency: 'DKK' })
  const accounts: [string, string, string, string][] = [['a1', 'Everyday account', 'DKK', 'cash'], ['a2', 'Savings', 'DKK', 'cash'], ['a3', 'Swiss account', 'CHF', 'cash'], ['a4', 'Pension', 'DKK', 'tracking']]
  accounts.forEach(([id, name, currency, kind], sort) => put('account', id, { name, currency, kind, sort }))
  const kr = (n: number) => n * 100
  const T = (type: Target['type'], amount: number, more: Partial<Target> = {}): Target => ({ type, amount: kr(amount), currency: 'DKK', ...more })
  // Name, monthly assignment, target
  const plan: [string, [string, number, Target | null][]][] = [
    ['Home', [['Rent', 6900, T('monthly', 6900)], ['Electricity', 420, T('refill', 450)], ['Internet and phone', 348, T('monthly', 348)], ['Insurance', 310, T('bydate', 3720, { due: addMonths(current, 4), every: 12 })]]],
    ['Food and drink', [['Groceries', 3100, T('refill', 3100)], ['Restaurant', 1100, null], ['Coffee', 380, T('weekly', 90, { weekday: 1 })]]],
    ['Getting around', [['Train', 690, T('monthly', 690)], ['Bicycle', 150, null]]],
    ['Leisure', [['Books', 200, null], ['Concerts', 170, null], ['Sports', 299, T('monthly', 299)]]],
    ['Later', [['Summer trip', 1200, T('bydate', 9000, { due: addMonths(current, 5), every: 0 })], ['Reserve', 1500, null]]],
  ]
  let n = 0
  const id: Record<string, string> = {}
  plan.forEach(([g, cats], gi) => {
    put('group', `g${gi}`, { name: g, sort: gi })
    cats.forEach(([name, , target], sort) => { id[name] = `c${n++}`; put('category', id[name], { name, groupId: `g${gi}`, sort, target }) })
  })
  const months = monthRange(first, current)
  for (const m of months) for (const [, cats] of plan) for (const [name, amount] of cats) {
    // A few envelopes stay open in the running month so that auto-assign has work to do
    const share = m === current && ['Train', 'Summer trip'].includes(name) ? 0.4 : 1
    // The opening balance goes into the reserve in the first month
    const extra = m === first && name === 'Reserve' ? kr(45500) : 0, monthly = name === 'Reserve' && m !== first ? kr(3200) : 0
    out.push(setAssigned(m, id[name], Math.round(kr(amount) * share) + extra + monthly, 'DKK'))
  }
  let k = 0
  const tx = (date: string, accountId: string, amount: number, payee: string, categoryId: string | null, more: Record<string, unknown> = {}) => {
    if (date > now) return ''
    const tid = `${monthOf(date)}-d${k++}`
    put('tx', tid, { accountId, date, amount, payee, categoryId, cleared: dayNumber(now) - dayNumber(date) > 3, ...more })
    return tid
  }
  tx(`${first}-01`, 'a1', kr(18400), 'Opening balance', INCOME, { starting: true })
  tx(`${first}-01`, 'a2', kr(22000), 'Opening balance', INCOME, { starting: true })
  tx(`${first}-01`, 'a3', 240000, 'Opening balance', INCOME, { starting: true })
  tx(`${first}-01`, 'a4', kr(61000), 'Opening balance', null, { starting: true })
  const day = (m: string, d: number) => `${m}-${String(Math.min(d, daysInMonth(m))).padStart(2, '0')}`
  for (const m of months) {
    const i = months.indexOf(m)
    tx(day(m, 1), 'a1', -kr(6900), 'Harbor Housing', id.Rent)
    tx(day(m, 1), 'a1', kr(i === 2 ? 24100 : i === 5 ? 19800 : 17600), 'Employer', INCOME)
    tx(day(m, 3), 'a1', -between(330, 470), 'Nordic Power', id.Electricity)
    tx(day(m, 4), 'a1', -kr(348), 'Fiber Direct', id['Internet and phone'])
    tx(day(m, 5), 'a1', -kr(299), 'City Gym', id.Sports)
    tx(day(m, 6), 'a1', -kr(690), 'Rail pass', id.Train)
    for (const d of [2, 7, 11, 15, 19, 23, 27, 30]) tx(day(m, d), 'a1', -between(210, 470), rnd() > 0.5 ? 'Corner Market' : 'Green Grocer', id.Groceries)
    for (const d of [5, 9, 14, 20, 26]) tx(day(m, d), 'a1', -between(38, 82), 'Roast House', id.Coffee)
    for (const d of [8, 17, 25]) tx(day(m, d), 'a1', -between(170, 460), rnd() > 0.5 ? 'Noodle Bar' : 'Trattoria Verde', id.Restaurant)
    if (i % 2) tx(day(m, 12), 'a1', -between(120, 320), 'Page and Spine', id.Books)
    if (i % 3 === 1) tx(day(m, 21), 'a1', -between(280, 540), 'Concert Hall', id.Concerts)
    if (i % 3 === 0) tx(day(m, 18), 'a1', -between(90, 260), 'Pedal Workshop', id.Bicycle)
    tx(day(m, 16), 'a3', -between(18, 42), 'Alpine Bakery', id.Restaurant)
    const a = `${m}-t1`, b = `${m}-t2`
    if (day(m, 2) <= now) {
      put('tx', a, { accountId: 'a1', date: day(m, 2), amount: -kr(1500), payee: '', categoryId: null, transferId: b, cleared: true })
      put('tx', b, { accountId: 'a2', date: day(m, 2), amount: kr(1500), payee: '', categoryId: null, transferId: a, cleared: true })
    }
    tx(day(m, 28), 'a4', kr(1400), 'Employer contribution', null)
  }
  tx(addDays(now, -1), 'a1', -18950, 'Museum Shop', null, { review: true })
  tx(addDays(now, -2), 'a1', -17158, 'Bookshop Berlin', id.Books, { origAmount: -2300, origCurrency: 'EUR', review: true })
  tx(addDays(now, -3), 'a1', -8900, 'Cinema Nord', id.Concerts, { review: true })
  // Planned transactions of the next weeks
  const next = addMonths(current, 1), plans: [string, number, string, string | null, string][] = [['Harbor Housing', -6900, `${next}-01`, id.Rent, 'month'], ['Employer', 17600, `${next}-01`, INCOME, 'month'], ['Fiber Direct', -348, `${next}-04`, id['Internet and phone'], 'month'], ['City Gym', -299, `${next}-05`, id.Sports, 'month'], ['Rail pass', -690, `${next}-06`, id.Train, 'month'], ['Home insurance', -1860, `${next}-15`, id.Insurance, 'year']]
  plans.forEach(([payee, amount, start, categoryId, every], i) => put('schedule', `p${i}`, { accountId: 'a1', payee, amount: kr(amount), start, categoryId, every }))
  return out
}
