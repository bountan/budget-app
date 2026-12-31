// Complete budget from the YNAB interface (https://api.ynab.com). Amounts there are thousandths of a unit.
import { memoTags } from './tags'
import { today } from './dates'
import { digits } from './money'
import { cleanPayee } from './payee'
import { AccountKind, Data, INCOME, Repeat, Split, Target, live } from './types'
import { YnabAccount, YnabResult } from './ynab'
import { Write } from './import'

interface Entity { id: string; deleted?: boolean }
interface Goal { goal_type?: string | null; goal_needs_whole_amount?: boolean | null; goal_day?: number | null; goal_cadence?: number | null; goal_cadence_frequency?: number | null; goal_target?: number | null; goal_target_month?: string | null; goal_target_date?: string | null }
interface PlanCategory extends Entity, Goal { category_group_id: string; original_category_group_id?: string | null; name: string; hidden?: boolean; internal?: boolean; note?: string | null; budgeted: number }
// Memo without #words, which become tags
const tagged = (text?: string | null) => { const r = memoTags(text ?? ''); return { memo: r.memo, ...(r.tags.length ? { tags: r.tags } : {}) } }
interface Part extends Entity { amount: number; memo?: string | null; payee_id?: string | null; category_id?: string | null; transfer_account_id?: string | null }
interface PlanTx extends Part { date: string; approved: boolean; account_id: string; transfer_transaction_id?: string | null; import_payee_name?: string | null; import_payee_name_original?: string | null }
export interface PlanSummary { id: string; name: string; last_modified_on?: string }
export interface PlanDetail extends PlanSummary {
  currency_format?: { iso_code: string } | null
  accounts?: (Entity & { name: string; type: string; on_budget: boolean; closed: boolean; balance: number })[]
  payees?: (Entity & { name: string })[]
  category_groups?: (Entity & { name: string; hidden?: boolean; internal?: boolean })[]; categories?: PlanCategory[]
  months?: { month: string; note?: string | null; deleted?: boolean; categories: PlanCategory[] }[]
  transactions?: PlanTx[]; subtransactions?: (Part & { transaction_id: string; transfer_transaction_id?: string | null })[]
  scheduled_transactions?: (Part & { date_next: string; frequency: string; account_id: string })[]; scheduled_subtransactions?: (Part & { scheduled_transaction_id: string })[]
}

const REPEATS: Record<string, Repeat> = { never: 'once', weekly: 'week', everyOtherWeek: '2weeks', monthly: 'month', every3Months: 'quarter', yearly: 'year' }
// Goal of a category, or null when this app has no equal one
export function readGoal(g: Goal, currency: string, amount: number): Target | null {
  if (!g.goal_type || !amount) return null
  const base = { amount, currency }, due = (g.goal_target_date ?? g.goal_target_month)?.slice(0, 7), by = (every: number): Target | null => (due ? { type: 'bydate', ...base, due, every } : every ? null : { type: 'bydate', ...base, every })
  if (g.goal_type === 'MF') return { type: 'monthly', ...base }
  if (g.goal_type === 'TBD' || g.goal_type === 'TB') return by(0)
  if (g.goal_type !== 'NEED') return null
  const c = g.goal_cadence ?? 1, n = g.goal_cadence_frequency || 1
  if (c === 1 && n === 1) return { type: g.goal_needs_whole_amount === false ? 'refill' : 'monthly', ...base }
  if (c === 2) return n === 1 ? { type: 'weekly', ...base, weekday: g.goal_day || 7 } : null
  // 3 to 12 stand for every 2 to 11 months, 13 for years, 14 for two years
  return by(c === 0 ? 0 : c === 1 ? n : c === 13 ? 12 * n : c === 14 ? 24 : c - 1)
}

export interface PlanResult extends YnabResult { goals: number; schedules: number; notes: string[]; expected: Record<string, number> }
export function readPlan(plan: PlanDetail, newId: () => string, newTxId: (d: string) => string, chosen: Record<string, Partial<YnabAccount>> = {}): PlanResult {
  const currency = plan.currency_format?.iso_code ?? 'DKK', minor = (v: number, c: string) => Math.round((v / 1000) * 10 ** digits(c)) || 0, alive = <T extends { deleted?: boolean }>(l?: T[]) => (l ?? []).filter(x => !x.deleted), changes: Write[] = [], notes: string[] = [], expected: Record<string, number> = {}
  const accounts = new Map<string, { id: string; name: string; kind: AccountKind; currency: string; sum: number }>()
  // Two accounts with the same name would be mixed up on the overview page
  const taken = new Set<string>(), unique = (name: string) => { let v = name; for (let i = 2; taken.has(v); i++) v = `${name} ${i}`; taken.add(v); return v }
  alive(plan.accounts).forEach((a, sort) => {
    const name = unique(a.name), kind = chosen[name]?.kind ?? (!a.on_budget ? 'tracking' : /^(creditCard|lineOfCredit)$/.test(a.type) ? 'credit' : 'cash'), unit = chosen[name]?.currency ?? currency, id = newId()
    accounts.set(a.id, { id, name, kind, currency: unit, sum: 0 }); expected[name] = minor(a.balance, unit)
    changes.push({ kind: 'account', id, patch: { name, currency: unit, kind, sort, closed: !!a.closed } })
  })
  // Internal categories hold income and card payments, which exist in this app in another form
  const groups = new Map<string, string>(), cats = new Map<string, string | null>(), counts = new Map<string, number>(), all = alive(plan.category_groups), named = new Map(all.map(g => [g.id, g.name])), special = (id: string) => /^(internal master category|credit card payments)$/i.test(named.get(id) ?? ''), store = (id: string) => /^hidden categories$/i.test(named.get(id) ?? '')
  const group = (id: string) => { if (!groups.has(id)) { const g = all.find(x => x.id === id), n = newId(); groups.set(id, n); changes.push({ kind: 'group', id: n, patch: { name: g?.name ?? 'Hidden', sort: groups.size, hidden: !!g?.hidden || store(id) } }) } return groups.get(id)! }
  let goals = 0, lost = 0
  // Groups first, in the order of YNAB
  const list = alive(plan.categories), home = (c: PlanCategory) => (c.original_category_group_id && named.has(c.original_category_group_id) && store(c.category_group_id) ? c.original_category_group_id : c.category_group_id)
  for (const g of all) if (!special(g.id) && list.some(c => home(c) === g.id && !c.internal)) group(g.id)
  for (const c of list) {
    if (special(c.category_group_id) || c.internal) { cats.set(c.id, /inflow|ready to assign|to be budgeted|deferred income/i.test(c.name) ? INCOME : null); continue }
    const at = home(c), id = newId(), sort = counts.get(at) ?? 0, target = readGoal(c, currency, minor(c.goal_target ?? 0, currency))
    counts.set(at, sort + 1); cats.set(c.id, id)
    if (target) goals++; else if (c.goal_type) lost++
    changes.push({ kind: 'category', id, patch: { name: c.name, groupId: group(at), sort, target, hidden: !!c.hidden || store(c.category_group_id), note: c.note ?? '' } })
  }
  let assignments = 0
  for (const m of alive(plan.months)) {
    const month = m.month.slice(0, 7)
    if (m.note?.trim()) changes.push({ kind: 'settings', id: `note:${month}`, patch: { note: m.note.trim() } })
    for (const c of alive(m.categories)) { const id = cats.get(c.id); if (c.budgeted && id && id !== INCOME) { changes.push({ kind: 'assign', id: `${month}:${id}`, patch: { amount: minor(c.budgeted, currency), currency } }); assignments++ } }
  }
  const payees = new Map((plan.payees ?? []).map(p => [p.id, p.name])), payee = (p: Part) => (p.payee_id ? payees.get(p.payee_id) ?? '' : ''), category = (id?: string | null) => (id ? cats.get(id) ?? null : null)
  const parts = new Map<string, NonNullable<PlanDetail['subtransactions']>>()
  for (const x of alive(plan.subtransactions)) parts.set(x.transaction_id, [...(parts.get(x.transaction_id) ?? []), x])
  // A split with a transfer part becomes separate transactions, because each side of a transfer is a transaction here
  const rows = alive(plan.transactions).filter(t => accounts.has(t.account_id)).flatMap((t): (PlanTx & { splits?: NonNullable<PlanDetail['subtransactions']> })[] => { const p = parts.get(t.id); return !p?.length ? [t] : p.some(x => x.transfer_account_id) ? p.map(x => ({ ...t, id: x.id, amount: x.amount, memo: x.memo || t.memo, payee_id: x.payee_id ?? t.payee_id, category_id: x.category_id, transfer_account_id: x.transfer_account_id, transfer_transaction_id: x.transfer_transaction_id })) : [{ ...t, splits: p }] })
  const ids = new Map(rows.map(t => [t.id, newTxId(t.date)])), back = new Map(rows.filter(t => t.transfer_transaction_id).map(t => [t.transfer_transaction_id!, t.id]))
  let first = '', last = '', openTransfers = 0
  for (const t of rows) {
    const a = accounts.get(t.account_id)!, amount = minor(t.amount, a.currency), name = payee(t), raw = t.import_payee_name_original || t.import_payee_name, mate = t.transfer_account_id ? ids.get(t.transfer_transaction_id ?? '') ?? ids.get(back.get(t.id) ?? '') ?? null : null
    a.sum += amount
    if (!first || t.date < first) first = t.date
    if (t.date > last) last = t.date
    if (t.transfer_account_id && !mate) openTransfers++
    const splits: Split[] | null = t.splits && a.kind !== 'tracking' ? t.splits.map(x => ({ categoryId: category(x.category_id), amount: minor(x.amount, a.currency), ...(x.memo ? { memo: x.memo } : {}) })) : null
    changes.push({ kind: 'tx', id: ids.get(t.id)!, patch: { accountId: a.id, date: t.date, amount, payee: mate ? '' : name, ...tagged(t.memo), categoryId: splits || a.kind === 'tracking' ? null : category(t.category_id), splits, transferId: mate, review: !t.approved, ...(raw ? { imported: cleanPayee(raw) } : {}), ...(name === 'Starting Balance' ? { starting: true } : {}) } })
  }
  let schedules = 0, once = 0
  for (const x of alive(plan.scheduled_transactions)) {
    const a = accounts.get(x.account_id), other = x.transfer_account_id ? accounts.get(x.transfer_account_id) : undefined, own = alive(plan.scheduled_subtransactions).filter(p => p.scheduled_transaction_id === x.id)
    if (!a || (x.transfer_account_id && !other)) continue
    // Planned transfers are always stored from the paying account
    const from = other && x.amount > 0 ? other : a, to = other && (from === a ? other : a), amount = minor(x.amount, from.currency), splits = own.length && !other && a.kind !== 'tracking' && !own.some(p => p.transfer_account_id) ? own.map(p => ({ categoryId: category(p.category_id), amount: minor(p.amount, a.currency) })) : null
    if (!REPEATS[x.frequency]) once++
    schedules++
    changes.push({ kind: 'schedule', id: newId(), patch: { accountId: from.id, amount: to ? -Math.abs(amount) : amount, payee: to ? '' : payee(x), ...tagged(x.memo), categoryId: splits || from.kind === 'tracking' ? null : category(x.category_id), start: x.date_next < today() ? today() : x.date_next, every: REPEATS[x.frequency] ?? 'once', toAccountId: to?.id ?? null, currency: null, received: null, splits } })
  }
  if (lost) notes.push(`${lost} ${lost === 1 ? 'goal has' : 'goals have'} no equivalent in this app.`)
  if (once) notes.push(`${once} scheduled ${once === 1 ? 'transaction repeats' : 'transactions repeat'} in an interval that this app does not offer. Only the next date is entered.`)
  return { changes, balances: [...accounts.values()].map(a => ({ name: a.name, amount: a.sum, kind: a.kind, currency: a.currency })), transactions: rows.length, categories: [...cats.values()].filter(c => c && c !== INCOME).length, groups: groups.size, assignments, first, last, failed: 0, openTransfers, goals, schedules, notes, expected }
}

// Repeating and planned transactions of a YNAB budget for a budget that exists already. Accounts and categories are found by name.
// Plans that exist already are left out, and plans of unknown accounts are counted as skipped.
export function missingSchedules(result: PlanResult, data: Data, currency: string): { changes: Write[]; skipped: number; existing: number } {
  const key = (v: unknown) => String(v ?? '').trim().toLowerCase(), named = <T extends { id: string; name: string }>(l: T[]) => new Map([...l].reverse().map(x => [key(x.name), x])), accounts = named(live(data.account).filter(a => !a.closed)), categories = named(live(data.category))
  const names = new Map(result.changes.filter(c => c.kind === 'account' || c.kind === 'category').map(c => [c.id, key(c.patch.name)])), category = (id: unknown) => (!id || id === INCOME ? (id as string | null) ?? null : categories.get(names.get(id as string) ?? '')?.id ?? null)
  const same = (x: { accountId?: unknown; toAccountId?: unknown; amount?: unknown; payee?: unknown; every?: unknown }) => [x.accountId, x.toAccountId ?? '', x.amount, key(x.payee), x.every].join('|'), known = live(data.schedule).map(same), changes: Write[] = []
  let skipped = 0, existing = 0
  for (const c of result.changes.filter(c => c.kind === 'schedule')) {
    const from = accounts.get(names.get(c.patch.accountId as string) ?? ''), to = c.patch.toAccountId ? accounts.get(names.get(c.patch.toAccountId as string) ?? '') : null
    // The amount of a planned transfer is always in the currency of the paying account
    if (!from || to === undefined || (to && from.currency !== currency)) { skipped++; continue }
    const splits = c.patch.splits as Split[] | null, patch = { ...c.patch, accountId: from.id, toAccountId: to?.id ?? null, categoryId: from.kind === 'tracking' ? null : category(c.patch.categoryId), splits: splits?.map(x => ({ ...x, categoryId: category(x.categoryId) })) ?? null, currency: from.currency === currency ? null : currency }, at = known.indexOf(same(patch))
    if (at >= 0) { known.splice(at, 1); existing++ } else changes.push({ ...c, patch })
  }
  return { changes, skipped, existing }
}
