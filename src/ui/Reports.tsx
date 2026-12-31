// Reports, chosen from a list. Each shows one figure, one chart and the values behind it.
import { ReactNode, useEffect, useRef, useState } from 'react'
import { MONTHS, addMonths, monthLabel, monthOf, monthRange, today } from '../core/dates'
import { digits, money, symbol } from '../core/money'
import { SpendingRow, ageOfMoney, balanceHistory, byPayee, incomeVsSpending, netWorth, savingsRate, spending, spendingTrend } from '../core/reports'
import { Icon, Segments, useStore } from './kit'

const short = (m: string) => `${MONTHS[Number(m.slice(5)) - 1]} ${m.slice(2, 4)}`
interface Series { name: string; color: string; values: (number | null)[] }
interface ChartProps { months: string[]; bars?: Series[]; lines?: Series[]; area?: boolean; reference?: number; axis: (v: number) => string; tip: (v: number) => string }

// Rounded axis steps that cover the range with four to six lines
const scale = (low: number, high: number) => { const span = Math.max(high - low, 1e-9), raw = span / 4, p = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map(k => k * p).find(x => x >= raw)!; const from = Math.floor(low / step + 1e-9), to = Math.max(from + 1, Math.ceil(high / step - 1e-9)); return Array.from({ length: to - from + 1 }, (_, i) => (from + i) * step) }

// Bars are stacked upward and downward from zero, lines lie on top
function Chart({ months, bars = [], lines = [], area, reference, axis, tip }: ChartProps) {
  const ref = useRef<HTMLDivElement>(null), [w, setW] = useState(320), [at, setAt] = useState<number | null>(null)
  useEffect(() => { const ro = new ResizeObserver(e => setW(Math.max(220, e[0].contentRect.width))); ro.observe(ref.current!); return () => ro.disconnect() }, [])
  const side = (i: number, s: 1 | -1) => bars.reduce((n, b) => n + Math.max(0, s * (b.values[i] ?? 0)), 0), dots = lines.flatMap(l => l.values).filter((v): v is number => v !== null)
  const ticks = scale(Math.min(0, ...dots, ...months.map((_, i) => -side(i, -1))), Math.max(0, ...dots, ...months.map((_, i) => side(i, 1)))), min = ticks[0], max = ticks.at(-1)!
  const h = w > 560 ? 360 : 290, left = 58, top = 12, bottom = 28, band = (w - left) / months.length, y = (v: number) => top + (h - top - bottom) * (1 - (v - min) / (max - min)), cx = (i: number) => left + band * (i + 0.5), thick = Math.min(28, band * 0.6), every = Math.ceil(months.length / Math.max(2, Math.floor((w - left) / 74)))
  const series = [...bars, ...lines]
  return (
    <div className="chart" ref={ref} onPointerLeave={() => setAt(null)}>
      <svg width={w} height={h} role="img" aria-label={`${series.map(s => s.name).join(', ')} by month`}>
        {ticks.map(t => <g key={t}><line x1={left} x2={w} y1={y(t)} y2={y(t)} className={t === 0 ? 'grid zero' : 'grid'} /><text x={left - 8} y={y(t) + 4} textAnchor="end">{axis(t)}</text></g>)}
        {at !== null && <rect x={left + band * at} y={top} width={band} height={h - top - bottom} className="hot" />}
        {months.map((m, i) => { let up = 0, down = 0; return <g key={m}>{bars.map(s => { const v = s.values[i] ?? 0; if (!v) return null; const a = v > 0 ? up : down, z = a + v; if (v > 0) up = z; else down = z; const height = Math.abs(y(a) - y(z)); return height < 0.6 ? null : <rect key={s.name} x={cx(i) - thick / 2} y={Math.min(y(a), y(z))} width={thick} height={Math.max(1, height - (bars.length > 1 ? 1.5 : 0))} rx={Math.min(3, height / 2)} fill={s.color} /> })}</g> })}
        {reference !== undefined && <g><line x1={left} x2={w} y1={y(reference)} y2={y(reference)} className="reference" /><text x={w - 2} y={y(reference) - 6} textAnchor="end">Average</text></g>}
        {lines.map(s => { const p = s.values.map((v, i) => (v === null ? null : [cx(i), y(v)] as const)).filter(q => q !== null), d = `M${p.map(q => q.join(' ')).join('L')}`; return <g key={s.name}>{area && p.length > 1 && <path d={`${d}L${p.at(-1)![0]} ${y(0)}L${p[0][0]} ${y(0)}Z`} fill={s.color} opacity={0.1} />}{p.length > 1 && <path d={d} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" />}{p.map((q, i) => <circle key={i} cx={q[0]} cy={q[1]} r={months.length > 14 ? 2.5 : 4} fill="var(--card)" stroke={s.color} strokeWidth={2} />)}</g> })}
        {months.map((m, i) => (months.length - 1 - i) % every === 0 && <text key={m} x={i === months.length - 1 ? w : cx(i)} y={h - 6} textAnchor={i === months.length - 1 ? 'end' : 'middle'}>{short(m)}</text>)}
        {months.map((m, i) => <rect key={m} x={left + band * i} y={0} width={band} height={h} fill="transparent" onPointerEnter={() => setAt(i)} onPointerDown={() => setAt(i)} />)}
      </svg>
      {at !== null && <div className="tip" style={{ left: Math.min(Math.max(cx(at), 110), w - 110) }}><b>{monthLabel(months[at])}</b>{series.filter(s => s.values[at] !== null && (lines.includes(s) || s.values[at] !== 0)).map(s => <span key={s.name}><i style={{ background: s.color }} />{s.name}<em className="num">{tip(s.values[at]!)}</em></span>)}</div>}
    </div>
  )
}

const REPORTS = { worth: ['Net worth', 'wallet'], flow: ['Cash flow', 'swap'], trends: ['Spending trends', 'trend'], category: ['By category', 'tag'], payee: ['By payee', 'user'], income: ['Income flow', 'receipt'], versus: ['Income vs expense', 'scale'], balances: ['Balances', 'bank'], savings: ['Savings rate', 'pig'], runway: ['Runway', 'glass'], age: ['Money age', 'clock'] } as const
type Report = keyof typeof REPORTS
const color = (i: number) => (i < 7 ? `var(--s${i + 1})` : 'var(--other)')

export function Reports() {
  const s = useStore(), b = s.budget(), cur = b.currency, now = monthOf(today()), [report, setReport] = useState<Report>('worth'), [open, setOpen] = useState(false), [span, setSpan] = useState(12), [month, setMonth] = useState(now), [by, setBy] = useState<'category' | 'group'>('group'), [view, setView] = useState('bars'), list = useRef<HTMLDivElement>(null)
  useEffect(() => { if (!open) return; const off = (e: Event) => { if (e instanceof KeyboardEvent ? e.key === 'Escape' : !list.current?.contains(e.target as Node)) setOpen(false) }; document.addEventListener('pointerdown', off); document.addEventListener('keydown', off); return () => { document.removeEventListener('pointerdown', off); document.removeEventListener('keydown', off) } }, [open])
  const months = monthRange(addMonths(now, 1 - span), now), from = months[0], live = months.filter(m => m >= b.first), full = live.filter(m => m < now), tip = (v: number) => money(v, cur)
  const axis = (v: number) => { const u = v / 10 ** digits(cur), a = Math.abs(u), t = a >= 10000 ? `${+(a / 1000).toFixed(1)}K` : String(+a.toFixed(1)); return `${u < 0 ? '-' : ''}${symbol(cur)} ${t}` }
  const views = (...o: [string, string, string][]) => <div className="views" role="group" aria-label="View">{o.map(([v, label, icon]) => <button key={v} aria-pressed={v === view} aria-label={label} title={label} onClick={() => setView(v)}><Icon name={icon} /></button>)}</div>
  const head = (title: string, figure: string, sub: string, extra?: ReactNode, tone = '') => <div className="report-head"><div className="report-title"><h2>{title}</h2>{extra}</div><p className={`figure num ${tone}`}>{figure}</p><p className="sub">{sub}</p></div>, period = `${monthLabel(from)} to ${monthLabel(now)}`
  const rows = (title: string, r: SpendingRow[], tone = '') => { const most = Math.max(1, ...r.map(x => x.amount)); return <><h3>{title}</h3><ul className="shares">{r.map((x, i) => <li key={x.id}><i style={{ background: color(i) }} /><span>{x.name}</span><b className={`num ${tone}`}>{money(x.amount, cur)}</b><u><em style={{ width: `${Math.max(0, x.amount) / most * 100}%`, background: color(i) }} /></u></li>)}</ul></> }
  const monthly = (values: (number | null)[], show: (v: number) => string, change = true) => <><h3>Monthly</h3><ul className="monthly">{months.map((m, i) => ({ m, v: values[i], p: i ? values[i - 1] : null })).filter(x => x.v !== null).reverse().map(({ m, v, p }) => <li key={m}><span>{monthLabel(m)}{change && p !== null && p !== undefined && <small className={v! - p < 0 ? 'red' : v! - p > 0 ? 'green' : ''}>{v! - p > 0 ? '+' : ''}{show(v! - p)}{p > 0 ? ` (${((v! - p) / p * 100).toFixed(1)}%)` : ''} from previous month</small>}</span><b className="num">{show(v!)}</b></li>)}</ul></>
  const stats = (...x: [string, string, string?][]) => <div className="stat-grid">{x.map(([k, v, t]) => <div key={k}><small>{k}</small><b className={`num ${t ?? ''}`}>{v}</b></div>)}</div>
  const grouping = <Segments label="Group by" value={by} onChange={setBy} options={[['group', 'Groups'], ['category', 'Categories']]} />, stepper = <div className="stepper"><button className="icon-button" aria-label="Previous month" onClick={() => setMonth(addMonths(month, -1))}><Icon name="left" /></button><b>{monthLabel(month)}</b><button className="icon-button" aria-label="Next month" disabled={month >= now} onClick={() => setMonth(addMonths(month, 1))}><Icon name="right" /></button></div>
  const horizontal = (r: SpendingRow[]) => { const most = Math.max(1, ...r.map(x => x.amount)); return <div className="hbars" aria-hidden="true">{r.slice(0, 10).map((x, i) => <div key={x.id}><i style={{ width: `${x.amount / most * 100}%`, background: color(i) }} /><span>{x.name}</span></div>)}</div> }
  const flow = incomeVsSpending(b, months), total = (k: 'income' | 'spending') => flow.reduce((n, f) => n + f[k], 0), per = Math.max(1, live.length), left = total('income') - total('spending')
  let main: ReactNode, side: ReactNode
  if (report === 'worth') {
    const w = netWorth(s.data, b, s.rates, months).map(x => (x.month < b.first ? null : x)), v = w.map(x => x?.net ?? null), change = v.map((x, i) => (x === null || !i || v[i - 1] === null ? null : x - v[i - 1]!)), mode = ['bars', 'line', 'change'].includes(view) ? view : 'bars', l = w.at(-1)!
    main = <>{head('Net worth', tip(l.net), period, views(['bars', 'Bars', 'bars'], ['line', 'Line', 'trend'], ['change', 'Change', 'delta']))}<Chart months={months} axis={axis} tip={tip} area={mode === 'line'} bars={mode === 'bars' ? [{ name: 'Assets', color: 'var(--blue)', values: w.map(x => x?.assets ?? null) }, { name: 'Debts', color: 'var(--out)', values: w.map(x => (x ? -x.debts : null)) }] : mode === 'change' ? [{ name: 'Increase', color: 'var(--in)', values: change.map(x => (x && x > 0 ? x : 0)) }, { name: 'Decrease', color: 'var(--out)', values: change.map(x => (x && x < 0 ? x : 0)) }] : []} lines={mode === 'change' ? [] : [{ name: 'Net worth', color: 'var(--ink)', values: v }]} /></>
    side = <>{stats(['Assets', tip(l.assets)], ['Debts', tip(l.debts)])}{monthly(v, tip)}</>
  } else if (report === 'flow') {
    main = <>{head('Cash flow', `${left > 0 ? '+' : ''}${tip(left)}`, period, undefined, left < 0 ? 'red' : 'green')}{stats(['Total inflow', tip(total('income')), 'green'], ['Total outflow', tip(total('spending'))], ['Average inflow per month', tip(Math.round(total('income') / per))], ['Average outflow per month', tip(Math.round(total('spending') / per))])}
      <Chart months={months} axis={axis} tip={tip} bars={[{ name: 'Inflow', color: 'var(--in)', values: flow.map(f => f.income) }, { name: 'Outflow', color: 'var(--out)', values: flow.map(f => -f.spending) }]} lines={[{ name: 'Net', color: 'var(--ink)', values: flow.map(f => (f.month < b.first ? null : f.income - f.spending)) }]} /></>
    side = monthly(flow.map(f => (f.month < b.first ? null : f.income - f.spending)), tip, false)
  } else if (report === 'trends') {
    const t = spendingTrend(s.data, b, months, by), rest = t.rows.length > t.series.length, line = view === 'line', set = [...t.series.map((x, i) => ({ name: x.name, color: color(i), values: x.values as (number | null)[] })), ...(rest ? [{ name: 'All others', color: 'var(--other)', values: t.other }] : [])]
    main = <>{head('Spending trends', tip(t.total), period, <>{grouping}{views(['bars', 'Stacked', 'layers'], ['line', 'Lines', 'trend'])}</>)}<Chart months={months} axis={axis} tip={tip} bars={line ? [] : set} lines={line ? set : []} /></>
    side = <>{stats(['Average per month', tip(Math.round(t.total / per))])}{rows(by === 'group' ? 'Category groups' : 'Categories', t.rows)}</>
  } else if (report === 'category') {
    const r = spending(s.data, b, month, month, by), good = r.filter(x => x.amount > 0), rest = good.slice(7).reduce((n, x) => n + x.amount, 0)
    main = <>{head('Spending by category', tip(r.reduce((n, x) => n + x.amount, 0)), monthLabel(month), grouping)}{stepper}{good.length ? <div className="stack" aria-hidden="true">{good.slice(0, 7).map((x, i) => <i key={x.id} style={{ flexGrow: x.amount, background: color(i) }} />)}{rest > 0 && <i style={{ flexGrow: rest, background: 'var(--other)' }} />}</div> : <p className="empty">No spending in this month.</p>}{rows(by === 'group' ? 'Category groups' : 'Categories', r)}</>
  } else if (report === 'payee' || report === 'income') {
    const income = report === 'income', r = byPayee(b, from, now, income ? 'income' : 'spending'), sum = r.reduce((n, x) => n + x.amount, 0)
    main = <>{head(income ? 'Income flow' : 'Spending by payee', tip(sum), period, undefined, income ? 'green' : '')}{r.length ? horizontal(r) : <p className="empty">Nothing recorded in this period.</p>}</>
    side = rows(income ? 'Income sources' : 'Payees', r.slice(0, 40), income ? 'green' : '')
  } else if (report === 'versus') {
    const f = incomeVsSpending(b, [month])[0], net = f.income - f.spending, cats = spending(s.data, b, month, month), inc = byPayee(b, month, month, 'income')
    main = <>{head('Income vs expense', tip(net), month === now ? 'Month in progress' : monthLabel(month), undefined, net < 0 ? 'red' : 'green')}{stepper}{stats(['Income', tip(f.income), f.income ? 'green' : ''], ['Expenses', tip(f.spending)], ['Net income', tip(net), net < 0 ? 'red' : 'green'], ['Savings rate', f.income > 0 ? `${Math.round(net / f.income * 100)}%` : 'No income'])}<Chart months={months} axis={axis} tip={tip} bars={[{ name: 'Surplus', color: 'var(--in)', values: flow.map(x => Math.max(0, x.income - x.spending)) }, { name: 'Shortfall', color: 'var(--out)', values: flow.map(x => Math.min(0, x.income - x.spending)) }]} /></>
    side = <>{rows('Income', inc, 'green')}{rows('Expenses', cats)}</>
  } else if (report === 'balances') {
    const h = balanceHistory(s.data, b, s.rates, months), sum = h.reduce((n, x) => n + x.values.at(-1)!, 0)
    main = <>{head('Balance history', tip(sum), period)}<Chart months={months} axis={axis} tip={tip} lines={h.slice(0, 8).map((x, i) => ({ name: x.account.name, color: color(i), values: x.values.map((v, k) => (months[k] < b.first ? null : v)) }))} /></>
    side = rows('Accounts', h.map(x => ({ id: x.account.id, name: x.account.name, amount: x.values.at(-1)! })))
  } else if (report === 'savings') {
    const v = savingsRate(b, months).map(x => (x.month < b.first || x.rate === null ? null : Math.round(x.rate * 1000) / 10)), l = v.at(-1) ?? null
    main = <>{head('Savings rate', l === null ? 'Not available yet' : `${l > 0 ? '+' : ''}${l}%`, 'Share of income not spent. Each point covers up to 12 months.', undefined, l === null ? '' : l < 0 ? 'red' : 'green')}{l !== null && <Chart months={months} area axis={x => `${+x.toFixed(1)}%`} tip={x => `${x}%`} lines={[{ name: 'Savings rate', color: 'var(--blue)', values: v }]} />}</>
    side = monthly(v, x => `${+x.toFixed(1)}%`, false)
  } else if (report === 'runway') {
    const recent = full.slice(-6), burn = recent.length ? Math.round(flow.filter(f => recent.includes(f.month)).reduce((n, f) => n + f.spending, 0) / recent.length) : 0, cash = (b.months.get(now)?.ready ?? 0) + [...(b.months.get(now)?.cats.values() ?? [])].reduce((n, m) => n + m.available, 0)
    main = <>{head('Runway', burn > 0 ? `${(cash / burn).toFixed(1)} months` : 'Not available yet', burn > 0 ? `${tip(cash)} in budget accounts, ${tip(burn)} spent per month on average over ${recent.length} full ${recent.length === 1 ? 'month' : 'months'}` : 'At least one full month is needed.')}<Chart months={months} axis={axis} tip={tip} reference={burn || undefined} bars={[{ name: 'Spending', color: 'var(--blue)', values: flow.map(f => f.spending) }]} /></>
    side = monthly(flow.map(f => (f.month < b.first ? null : f.spending)), tip, false)
  } else {
    const v = ageOfMoney(b, months).map(x => x.days), d = v.at(-1)!
    main = <>{head('Money age', d === null ? 'Not available yet' : `${d} days`, d === null ? 'Ten outflows are needed for the calculation.' : 'Average time between receiving and spending money, last ten outflows')}{d !== null && <Chart months={months} area axis={x => String(Math.round(x))} tip={x => `${x} days`} lines={[{ name: 'Money age', color: 'var(--blue)', values: v }]} />}</>
    side = monthly(v, x => `${x} days`, false)
  }
  return (
    <main className="reports">
      <div className="toolbar"><div className="picker" ref={list}><button className="pick" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name={REPORTS[report][1]} /><b>{REPORTS[report][0]}</b><Icon name="updown" /></button>
        {open && <ul role="listbox" aria-label="Report">{(Object.keys(REPORTS) as Report[]).map(r => <li key={r} role="option" aria-selected={r === report}><button onClick={() => { setReport(r); setView('bars'); setOpen(false) }}><Icon name={REPORTS[r][1]} />{REPORTS[r][0]}{r === report && <Icon name="check" />}</button></li>)}</ul>}</div>
        {report !== 'category' && <select id="span" className="tool-select" aria-label="Period" value={span} onChange={e => setSpan(Number(e.target.value))}><option value={6}>6 months</option><option value={12}>12 months</option><option value={24}>24 months</option></select>}</div>
      <section className={`report ${side ? 'with-side' : ''}`}><div>{main}</div>{side && <div className="report-side">{side}</div>}</section>
    </main>
  )
}
