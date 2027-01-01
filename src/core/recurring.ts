// Recurring payments: planned ones and those found in past entries, with their costs per month.
import { Budget, convert } from './budget'
import { addDays, addMonths, dayNumber, monthOf } from './dates'
import { Rates } from './fx'
import { payeeCore } from './payee'
import { incomeVsSpending, runway } from './reports'
import { planOf } from './schedule'
import { Cost, Data, INCOME, Schedule, Tx, live } from './types'

export type Every = 'week' | '2weeks' | 'month' | '2months' | 'quarter' | 'half' | 'year'
// days and slack describe the distance between two payments, least is the number of payments needed for a find
export const EVERY: Record<Every, { label: string; days: number; slack: number; least: number; months: number }> = {
  week: { label: 'Weekly', days: 7, slack: 1, least: 4, months: 12 * 7 / 365.25 }, '2weeks': { label: 'Every 2 weeks', days: 14, slack: 2, least: 4, months: 12 * 14 / 365.25 }, month: { label: 'Monthly', days: 30.5, slack: 5.5, least: 3, months: 1 },
  '2months': { label: 'Every 2 months', days: 61, slack: 8, least: 3, months: 2 }, quarter: { label: 'Every 3 months', days: 91, slack: 12, least: 3, months: 3 }, half: { label: 'Every 6 months', days: 182.5, slack: 18, least: 3, months: 6 }, year: { label: 'Yearly', days: 365, slack: 25, least: 2, months: 12 },
}
// amount is the value in the budget currency, own the amount in the currency of the payment. Both are positive.
export interface Payment { tx: Tx; date: string; month: string; amount: number; own: number; currency: string }
export interface Recurring {
  key: string; name: string; every: Every; payments: Payment[]; planned: boolean
  // Selected type. Planned payments count as fixed until another type is selected, others are only a suggestion.
  choice: Cost | 'ignored' | null; type: Cost | null
  // False once the payments have stopped
  active: boolean
  // Costs of one payment and of one month in the budget currency
  amount: number; monthly: number; varies: boolean
  // Price before the last change, with the last month in which it was paid
  before: { amount: number; currency: string; until: string; change: number } | null
}

export const choiceId = (key: string) => `recurring:${key}`
const choiceOf = (data: Data, key: string) => { const r = data.settings.get(choiceId(key)); return (!r?.deleted && r?.recurring) || null }
const near = (a: number, b: number, share: number) => Math.abs(a / b - 1) <= share

// Distance in which the payments return. A few payments must all fit, in longer lists some may be missing or late.
function rhythm(all: Payment[]): Every | null {
  const p = all.slice(-13), gaps = p.slice(1).map((x, i) => dayNumber(x.date) - dayNumber(p[i].date))
  for (const [k, e] of Object.entries(EVERY) as [Every, typeof EVERY[Every]][]) {
    const good = gaps.filter(g => Math.abs(g - e.days) <= e.slack).length
    if (p.length >= e.least && good >= (gaps.length < 4 ? gaps.length : gaps.length * 0.75)) return k
  }
  return null
}
// Comparable amounts: in the currency of the payments when it is always the same
const sizes = (p: Payment[]) => (p.every(x => x.currency === p[0].currency) ? p.map(x => x.own) : p.map(x => x.amount))
function similar(all: Payment[]) {
  const v = sizes(all.slice(-13)), middle = [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)]
  return v.length === 2 ? near(v[1], v[0], 0.25) : v.filter(x => x >= middle * 0.55 && x <= middle * 1.6).length >= v.length * 0.8
}
const steady = (p: Payment[]) => p.slice(1).filter((x, i) => x.currency === p[i].currency && near(x.own, p[i].own, 0.01)).length >= (p.length - 1) * 0.6
// Payments with a nearly constant amount among other purchases at the same payee
function constant(all: Payment[]): Payment[][] {
  const sets: Payment[][] = []
  for (const p of all) { const s = sets.find(x => x.at(-1)!.currency === p.currency && near(p.own, x.at(-1)!.own, 0.12)); if (s) s.push(p); else sets.push([p]) }
  return sets.filter(s => s.length > 2 && steady(s))
}
// Price of one payment: the last one, or the average of a year when the amounts always differ
function price(p: Payment[], every: Every, today: string): Pick<Recurring, 'amount' | 'varies' | 'before'> {
  const last = p.at(-1)!, year = p.filter(x => x.date > addDays(last.date, -360)), v = sizes(year), steps = v.slice(1).filter((x, i) => !near(x, v[i], 0.01)).length, varies = every !== 'year' && steps > 1 && steps > (v.length - 1) * 0.4
  if (varies) return { amount: Math.round(year.reduce((n, x) => n + x.amount, 0) / year.length), varies, before: null }
  let i = p.length - 1
  while (i > 0 && p[i].currency === p[i - 1].currency && near(p[i].own, p[i - 1].own, 0.01)) i--
  const old = i > 0 && p[i].currency === p[i - 1].currency && p[i].date > addDays(today, -366) ? p[i - 1] : null
  return { amount: last.amount, varies, before: old && { amount: old.own, currency: old.currency, until: old.month, change: last.own / old.own - 1 } }
}

const results = new WeakMap<Budget, Recurring[]>()
export function recurring(data: Data, b: Budget, rates: Rates): Recurring[] {
  const known = results.get(b)
  if (known) return known
  const sums = new Map<string, Payment>(), groups = new Map<string, Payment[]>(), out: Recurring[] = []
  for (const f of b.flows) {
    if (f.categoryId === INCOME || f.tx.starting || f.date > b.today) continue
    const e = sums.get(f.tx.id)
    if (e) { e.amount -= f.amount; continue }
    const foreign = f.tx.origCurrency && f.tx.origAmount, own = foreign ? f.tx.origAmount! : f.tx.amount
    sums.set(f.tx.id, { tx: f.tx, date: f.date, month: f.month, amount: -f.amount, own: -own, currency: foreign ? f.tx.origCurrency! : data.account.get(f.tx.accountId)!.currency })
  }
  // Transfers to tracking accounts have no payee and are grouped by the receiving account
  const target = (t: Tx) => (t.transferId ? data.tx.get(t.transferId)?.accountId : undefined), coreOf = (payee: string, account?: string | null) => (account ? `to-${account}` : payeeCore(payee) || payee.trim().toLowerCase())
  for (const p of sums.values()) { const k = coreOf(p.tx.payee, target(p.tx)); if (k && p.amount > 0 && p.own > 0) groups.set(k, [...(groups.get(k) ?? []), p]) }
  for (const g of groups.values()) g.sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0))
  const label = (payee: string, account?: string | null) => (account ? data.account.get(account)?.name : payee.trim()) || 'Without payee'
  const add = (key: string, name: string, every: Every, payments: Payment[], plan: Schedule | null, choice: Recurring['choice']) => {
    const e = EVERY[every], value = payments.length ? price(payments, every, b.today) : { amount: convert(-plan!.amount, plan!.currency ?? data.account.get(plan!.accountId)!.currency, b.currency, b.today, rates), varies: false, before: null }
    const active = !!plan || dayNumber(b.today) <= dayNumber(payments.at(-1)!.date) + Math.max(e.days + 10, Math.min(e.days * 1.5, e.days + 60))
    out.push({ key, name, every, payments, planned: !!plan, choice, type: choice === 'ignored' ? null : choice ?? (plan ? 'fixed' : null), active, ...value, monthly: Math.round(value.amount / e.months) })
  }
  // Planned payments, together with entries of the same payee and a similar amount
  const plans = new Map<string, Schedule[]>()
  for (const s of live(data.schedule)) {
    const from = data.account.get(s.accountId), to = s.toAccountId ? data.account.get(s.toAccountId) : undefined
    if (s.every === 'once' || s.amount >= 0 || s.categoryId === INCOME || !from || from.deleted || from.kind === 'tracking' || (s.toAccountId && to?.kind !== 'tracking')) continue
    const k = coreOf(s.payee, s.toAccountId) || `plan-${s.id}`; plans.set(k, [...(plans.get(k) ?? []), s])
  }
  for (const [core, list] of plans) {
    const own = new Map<string, Payment[]>(list.map(s => [s.id, []])), rest: Payment[] = []
    for (const p of groups.get(core) ?? []) {
      const plan = planOf(data, p.tx), off = (s: Schedule) => Math.abs((p.currency === (s.currency ?? data.account.get(s.accountId)!.currency) ? p.own / -s.amount : p.amount / Math.max(1, convert(-s.amount, s.currency ?? data.account.get(s.accountId)!.currency, b.currency, p.date, rates))) - 1)
      const fit = list.find(s => s.id === plan?.id) ?? list.map(s => ({ s, d: off(s) })).filter(x => x.d <= 0.5).sort((x, y) => x.d - y.d)[0]?.s
      if (fit) own.get(fit.id)!.push(p); else rest.push(p)
    }
    for (const s of list) { const key = list.length > 1 ? `${core}#${s.id}` : core; add(key, label(s.payee, s.toAccountId), s.every as Every, own.get(s.id)!, s, choiceOf(data, key) ?? choiceOf(data, core)) }
    groups.set(core, rest)
  }
  for (const [core, list] of groups) {
    const name = (p: Payment[]) => label(p.at(-1)!.tx.payee, target(p.at(-1)!.tx)), every = plans.has(core) ? null : rhythm(list)
    // Weekly purchases are common, so only those with a constant amount are taken
    if (every && similar(list) && (EVERY[every].months >= 1 || steady(list.slice(-13)))) { add(core, name(list), every, list, null, choiceOf(data, core)); continue }
    for (const set of constant(list)) { const e = rhythm(set), key = `${core}#${set[0].own}`; if (e && EVERY[e].months >= 1) add(key, name(set), e, set, null, choiceOf(data, key)) }
  }
  out.sort((x, y) => y.monthly - x.monthly || x.name.localeCompare(y.name)); results.set(b, out)
  return out
}

// Spending per month in three parts. Payments for several months are spread over the months they pay for, beginning with the month of the payment.
export function fixedCosts(data: Data, b: Budget, rates: Rates, months: string[]) {
  const all = recurring(data, b, rates), now = monthOf(b.today), run = runway(data, b, rates, [now])[0], span = [...new Set([...months, ...run.months, now])].sort(), parts = new Map(incomeVsSpending(b, span).map(x => [x.month, { fixed: 0, subscription: 0, variable: x.spending }]))
  for (const r of all) if (r.type === 'fixed' || r.type === 'subscription') for (const p of r.payments) {
    const n = Math.max(1, Math.round(EVERY[r.every].months)), at = parts.get(p.month)
    if (at) at.variable -= p.amount
    for (let i = 0; i < n; i++) { const m = parts.get(addMonths(p.month, i)); if (m) m[r.type] += Math.round(p.amount * (i + 1) / n) - Math.round(p.amount * i / n) }
  }
  const sum = (t: Cost) => all.filter(r => r.active && r.type === t).reduce((n, r) => n + r.monthly, 0), fixed = sum('fixed'), subscription = sum('subscription'), base = run.months.length ? run.months : [now], variable = Math.round(base.reduce((n, m) => n + parts.get(m)!.variable, 0) / base.length)
  return { all, months: months.map(m => parts.get(m)!), fixed, subscription, variable, share: fixed + subscription + variable > 0 ? (fixed + subscription) / (fixed + subscription + variable) : null, length: run.length, fixedLength: fixed > 0 ? Math.max(0, run.cash / fixed) : null }
}
