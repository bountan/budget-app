// Lists of the reports on fixed costs, changes and goals.
import { useState } from 'react'
import { Against, Reason, changes } from '../core/changes'
import { MONTHS, addMonths, monthDiff, monthOf } from '../core/dates'
import { Goal } from '../core/goals'
import { money } from '../core/money'
import { EVERY, Recurring, choiceId } from '../core/recurring'
import { Cost } from '../core/types'
import { Icon, Segments, useStore, useUi } from './kit'

const short = (m: string) => `${MONTHS[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`
const signed = (v: number, cur: string) => `${v > 0 ? '+' : ''}${money(v, cur)}`
export const TYPES: [Cost, string][] = [['fixed', 'Fixed'], ['subscription', 'Subscription'], ['variable', 'Variable']]
const CHOICES: [Cost | 'ignored', string][] = [...TYPES, ['ignored', 'Ignore']]

// Recurring payments with the type of each one. New finds stand first, so the next one moves to the place of the one just answered.
export function Payments({ all, cur }: { all: Recurring[]; cur: string }) {
  const s = useStore(), ui = useUi(), now = all.filter(r => r.active), found = now.filter(r => !r.planned && !r.choice), known = now.filter(r => r.type), ignored = now.filter(r => r.choice === 'ignored')
  const set = (r: Recurring, v: Cost | 'ignored') => ui.toast(`${r.name}: ${v === 'ignored' ? 'Ignored' : CHOICES.find(c => c[0] === v)![1]}`, s.write([{ kind: 'settings', id: choiceId(r.key), patch: { recurring: v, deleted: false } }]))
  const detail = (r: Recurring) => { const { label, months } = EVERY[r.every]; return `${months === 1 ? label : `${money(r.amount, cur)} ${label.toLowerCase()}${r.every === 'year' && r.payments.length ? `, ${MONTHS[Number(r.payments.at(-1)!.month.slice(5)) - 1]}` : ''}`}${r.varies ? ', amount varies' : ''}` }
  const line = (r: Recurring) => <><span className="name">{r.name}</span><b className="num">{money(r.monthly, cur)}</b><small>{detail(r)}{r.before && <em className={r.before.change > 0 ? 'red' : 'green'}>{money(r.before.amount, r.before.currency)} until {short(r.before.until)}, {r.before.change > 0 ? '+' : ''}{(r.before.change * 100).toFixed(Math.abs(r.before.change) < 0.1 ? 1 : 0)}%</em>}</small></>
  const pick = (r: Recurring, value: string) => <select aria-label={`Type of ${r.name}`} value={value} onChange={e => set(r, e.target.value as Cost)}>{CHOICES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
  return <div className="payments">
    {found.length > 0 && <><h3>Possible recurring payments <em className="badge-text yellow">{found.length} new</em></h3><ul className="found">{found.map(r => <li key={r.key}>{line(r)}<Segments label={`Type of ${r.name}`} value={'' as Cost | 'ignored'} options={CHOICES} onChange={v => set(r, v)} /></li>)}</ul></>}
    <h3>Recurring payments</h3>{known.length ? <ul>{known.map(r => <li key={r.key}>{line(r)}{pick(r, r.type!)}</li>)}</ul> : <p className="sub">None selected.</p>}
    {ignored.length > 0 && <details className="section-box"><summary><Icon name="down" /><b>Ignored</b><small>{ignored.length}</small></summary><ul>{ignored.map(r => <li key={r.key}>{line(r)}{pick(r, 'ignored')}</li>)}</ul></details>}
  </div>
}

// Differences as bars to both sides of a line. Without details the list only shows the largest ones.
export function Differences({ result, cur, brief }: { result: ReturnType<typeof changes>; cur: string; brief?: boolean }) {
  const [open, setOpen] = useState<string | null>(null), rows = result.rows, high = Math.max(0, ...rows.map(r => r.change)), low = Math.max(0, ...rows.map(r => -r.change)), all = Math.max(1, high + low), zero = low / all * 100
  const n = (v: number) => String(Math.round(v * 10) / 10)
  const reason = (r: Reason): [string, string] => r.kind === 'count' ? [r.change > 0 ? 'More purchases' : 'Fewer purchases', `${n(r.now)} instead of ${n(r.before)}`] : [{ size: 'Amount per purchase', bills: 'Recurring payments', refunds: 'Refunds' }[r.kind], `${money(r.now, cur)} instead of ${money(r.before, cur)}`]
  const entry = (k: string, text: string, sub: string, v: number) => <li key={k}><span>{text}{sub && <small>{sub}</small>}</span><b className="num">{signed(v, cur)}</b></li>
  return <ul className={`differences ${brief ? 'brief' : ''}`}>{rows.slice(0, brief ? 12 : 40).map(r => { const at = open === r.id, wide = Math.abs(r.change) / all * 100, bar = <><span className="name">{r.name}</span><i className="span" aria-hidden="true"><u style={{ left: `${zero}%` }} /><em className={r.change > 0 ? 'more' : 'less'} style={{ left: `${r.change > 0 ? zero : zero - wide}%`, width: `${wide}%` }} /></i><b className="num">{signed(r.change, cur)}</b></>
    return <li key={r.id}>{brief ? <div>{bar}</div> : <button aria-expanded={at} onClick={() => setOpen(at ? null : r.id)}>{bar}</button>}
      {at && !brief && <div className="reasons"><small>{money(r.now, cur)} instead of {money(r.before, cur)}</small><ul>{r.reasons.map(x => entry(x.kind, ...reason(x), x.change))}</ul>{r.payees.length > 0 && <><small>Payees with the largest difference</small><ul>{r.payees.map(x => entry(x.name, x.name, '', x.change))}</ul></>}</div>}</li> })}</ul>
}
export const AGAINST: [Against, string][] = [['average', 'Average of 6 months'], ['year', 'Previous year']]

// A bar ends at the expected month, the mark is the wanted month
export function Progress({ list, cur, today, brief }: { list: Goal[]; cur: string; today: string; brief?: boolean }) {
  const now = monthOf(today), ends = list.flatMap(g => [g.expected, g.state === 'reached' ? null : g.due]).filter(m => m !== null).map(m => monthDiff(now, m) + 1), span = Math.min(60, Math.max(6, ...ends)), place = (m: string) => Math.min(100, Math.max(0, (monthDiff(now, m) + 1) / span * 100)), every = Math.ceil(span / 6), marks = Array.from({ length: Math.ceil(span / every) }, (_, i) => i * every)
  const label = (g: Goal): [string, string] => g.state === 'late' ? [`${g.late} ${g.late === 1 ? 'month' : 'months'} late`, 'yellow'] : g.state === 'ontime' ? ['On time', 'green'] : g.state === 'open' ? [short(g.expected!), ''] : g.state === 'paused' ? ['Paused', ''] : ['Reached', 'green']
  const axis = <p className="axis" aria-hidden="true">{marks.map(i => <span key={i} className={i && i / span > 0.88 ? 'end' : ''} style={{ left: `${(i + 0.5) / span * 100}%` }}>{`${MONTHS[Number(addMonths(now, i).slice(5)) - 1]} ${addMonths(now, i).slice(2, 4)}`}</span>)}</p>
  return <div className={`goals ${brief ? 'brief' : ''}`}><ul>{list.map(g => { const [text, tone] = label(g); return <li key={g.id}>
    <p><b>{g.name}</b><em className={`badge-text ${tone}`}>{text}</em></p><small>{money(g.saved, cur)} of {money(g.amount, cur)}, {Math.floor(g.saved / Math.max(1, g.amount) * 100)}%</small>
    {g.state !== 'reached' && <i className="track-line" aria-hidden="true">{g.expected && <em className={g.state === 'late' ? 'late' : ''} style={{ width: `${place(g.expected)}%` }} />}{g.due && <u style={{ left: `${place(g.due)}%` }} />}</i>}
    {!brief && g.state !== 'reached' && <small>{[g.due ? `Wanted ${short(g.due)}` : 'Without date', g.expected ? `expected ${short(g.expected)}` : 'nothing set aside in the last 3 months'].join(', ')}</small>}
    {!brief && g.needed !== null && <small className="yellow">{money(g.needed, cur)} per month instead of {money(g.pace, cur)} restores the date</small>}</li> })}</ul>{ends.length > 0 && axis}</div>
}
