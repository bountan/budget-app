// Calendar with past and planned transactions as a timeline.
import { useState } from 'react'
import { convert } from '../core/budget'
import { addDays, addMonths, dayNumber, daysInMonth, monthLabel, monthOf, today } from '../core/dates'
import { money } from '../core/money'
import { REPEAT, upcoming } from '../core/schedule'
import { INCOME, Schedule, Tx, live } from '../core/types'
import { isTransfer } from '../data/store'
import { Icon, useStore } from './kit'
import { TxRow, longDate } from './Transactions'

export function Calendar({ onTx, onPlan }: { onTx: (t: Tx) => void; onPlan: (s: Schedule) => void }) {
  const s = useStore(), now = today(), [day, setDay] = useState(now), [full, setFull] = useState(false), b = s.budget(), month = monthOf(day), cur = b.currency
  const weekday = (d: string) => (dayNumber(d) + 3) % 7, first = `${month}-01`, start = full ? addDays(first, -weekday(first)) : addDays(day, -weekday(day)), cells = Array.from({ length: full ? Math.ceil((weekday(first) + daysInMonth(month)) / 7) * 7 : 7 }, (_, i) => addDays(start, i))
  const end = addDays(day > now ? day : now, 45), plans = upcoming(s.data, now, end), txs = live(s.data.tx).filter(t => s.data.account.get(t.accountId) && !s.data.account.get(t.accountId)!.deleted), has = new Set(txs.map(t => t.date)), planned = new Set(upcoming(s.data, now, addDays(cells.at(-1)!, 1)).map(p => p.date))
  const flow = txs.filter(t => monthOf(t.date) === month && !isTransfer(s.data, t) && !t.starting && s.data.account.get(t.accountId)!.kind !== 'tracking').map(t => convert(t.amount, s.data.account.get(t.accountId)!.currency, cur, t.date, s.rates))
  const value = (p: { s: Schedule; date: string }) => convert(p.s.amount, s.data.account.get(p.s.accountId)!.currency, cur, p.date, s.rates), rest = upcoming(s.data, now, `${month}-31`).filter(p => monthOf(p.date) === month).reduce((n, p) => n + value(p), 0)
  const days = day < now ? [day] : [...new Set([day, ...plans.map(p => p.date).filter(d => d > day)])], move = (by: number) => { const m = addMonths(month, by); setDay(m === monthOf(now) ? now : `${m}-01`) }
  let shown = month
  return (
    <main className="calendar">
      <div className="budget-top"><div className="month"><button className="icon-button" aria-label="Previous month" onClick={() => move(-1)}><Icon name="left" /></button><button className="icon-button" aria-label="Next month" onClick={() => move(1)}><Icon name="right" /></button><h1>{monthLabel(month)}</h1></div>
        <button className="tool text tint" onClick={() => setDay(now)}>Today</button><button className="tool" aria-label={full ? 'Show week' : 'Show month'} onClick={() => setFull(!full)}><Icon name={full ? 'up' : 'down'} /></button></div>
      <div className="days">{['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map(d => <small key={d}>{d}</small>)}{cells.map(d => <button key={d} aria-label={longDate(d)} aria-pressed={d === day} className={`${d === now ? 'now' : ''} ${monthOf(d) === month ? '' : 'other'}`} onClick={() => setDay(d)}><span>{Number(d.slice(8))}</span><i className={planned.has(d) ? 'planned' : has.has(d) ? 'has' : ''} /></button>)}</div>
      <div className="stats"><div><small>In</small><b className="num">{money(flow.filter(v => v > 0).reduce((n, v) => n + v, 0), cur)}</b></div><div><small>Out</small><b className="num">{money(-flow.filter(v => v < 0).reduce((n, v) => n + v, 0), cur)}</b></div><div><small>To come</small><b className="num">{money(rest, cur)}</b></div></div>
      <div className="timeline">{days.map(d => {
        const list = txs.filter(t => t.date === d), todo = plans.filter(p => p.date === d), total = todo.reduce((n, p) => n + value(p), 0), gap = dayNumber(d) - dayNumber(now), title = monthOf(d) !== shown ? ((shown = monthOf(d)), <h2>{monthLabel(d)}</h2>) : null
        return <div key={d}>{title}<section className={d === now ? 'now' : ''}><h3><span>{longDate(d)}<small>{gap === 0 ? 'Today' : gap === 1 ? 'Tomorrow' : gap > 1 ? `in ${gap} days` : ''}</small></span>{total !== 0 && <span className="num">{money(total, cur)}</span>}</h3>
          {!list.length && !todo.length && <p className="empty">No transactions.</p>}{list.map(t => <TxRow key={t.id} t={t} onOpen={onTx} />)}
          {todo.map(p => { const a = s.data.account.get(p.s.accountId)!; return <div className="tx planned" key={p.s.id}><button className="tx-main" onClick={() => onPlan(p.s)}><span className="payee">{p.s.payee || 'Without payee'}</span><span className={`num amount-cell ${p.s.amount > 0 ? 'plus' : ''}`}>{money(p.s.amount, a.currency)}</span><span className="meta"><Icon name="repeat" /><span className="acc">{REPEAT[p.s.every]}</span>{p.s.categoryId && <span className="chip">{p.s.categoryId === INCOME ? 'Ready to budget' : s.data.category.get(p.s.categoryId)?.name}</span>}<span className="acc">{a.name}</span></span></button></div> })}</section></div>
      })}</div>
      {!live(s.data.schedule).length && <p className="empty">A repeated transaction or one with a future date appears here in advance.</p>}
    </main>
  )
}
