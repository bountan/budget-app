// Reports with one figure, one chart and the values behind it, and a dashboard that combines parts of them.
import { ReactNode, PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from 'react'
import { MONTHS, addMonths, monthLabel, monthOf, monthRange, today } from '../core/dates'
import { digits, money, symbol } from '../core/money'
import { SpendingRow, ageOfMoney, balanceHistory, byPayee, incomeVsSpending, netWorth, savingsRate, spending, spendingTrend } from '../core/reports'
import { byTag } from '../core/tags'
import { Widget } from '../core/types'
import { Store, newId } from '../data/store'
import { Field, Icon, Segments, Sheet, useStore, useUi } from './kit'

const short = (m: string) => `${MONTHS[Number(m.slice(5)) - 1]} ${m.slice(2, 4)}`
interface Series { name: string; color: string; values: (number | null)[] }
interface ChartProps { months: string[]; bars?: Series[]; lines?: Series[]; area?: boolean; reference?: number; fill?: boolean; axis: (v: number) => string; tip: (v: number) => string }

// Rounded axis steps that cover the range with four to six lines
const scale = (low: number, high: number) => { const span = Math.max(high - low, 1e-9), raw = span / 4, p = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map(k => k * p).find(x => x >= raw)!; const from = Math.floor(low / step + 1e-9), to = Math.max(from + 1, Math.ceil(high / step - 1e-9)); return Array.from({ length: to - from + 1 }, (_, i) => (from + i) * step) }

// Bars are stacked upward and downward from zero, lines lie on top
export function Chart({ months, bars = [], lines = [], area, reference, axis, tip, fill }: ChartProps) {
  const ref = useRef<HTMLDivElement>(null), [[w, tall], setSize] = useState([320, 200]), [at, setAt] = useState<number | null>(null)
  useEffect(() => { const ro = new ResizeObserver(e => setSize([Math.max(120, e[0].contentRect.width), e[0].contentRect.height])); ro.observe(ref.current!); return () => ro.disconnect() }, [])
  const side = (i: number, s: 1 | -1) => bars.reduce((n, b) => n + Math.max(0, s * (b.values[i] ?? 0)), 0), dots = lines.flatMap(l => l.values).filter((v): v is number => v !== null)
  const ticks = scale(Math.min(0, ...dots, ...months.map((_, i) => -side(i, -1))), Math.max(0, ...dots, ...months.map((_, i) => side(i, 1)))), min = ticks[0], max = ticks.at(-1)!
  const h = fill ? Math.max(70, tall) : w > 560 ? 320 : 250, left = 60, top = 12, bottom = 28, band = (w - left) / months.length, y = (v: number) => top + (h - top - bottom) * (1 - (v - min) / (max - min)), cx = (i: number) => left + band * (i + 0.5), thick = Math.min(28, band * 0.6), every = Math.ceil(months.length / Math.max(2, Math.floor((w - left) / 74)))
  const series = [...bars, ...lines]
  return (
    <div className={`chart ${fill ? 'fill' : ''}`} ref={ref} onPointerLeave={() => setAt(null)}>
      <svg width={w} height={h} role="img" aria-label={`${series.map(s => s.name).join(', ')} by month`}>
        {ticks.map(t => <g key={t}><line x1={left} x2={w} y1={y(t)} y2={y(t)} className={t === 0 ? 'grid zero' : 'grid'} /><text x={left - 8} y={y(t) + 4} textAnchor="end">{axis(t)}</text></g>)}
        {at !== null && <rect x={left + band * at} y={top} width={band} height={h - top - bottom} className="hot" />}
        {months.map((m, i) => { let up = 0, down = 0; return <g key={m}>{bars.map(s => { const v = s.values[i] ?? 0; if (!v) return null; const a = v > 0 ? up : down, z = a + v; if (v > 0) up = z; else down = z; const height = Math.abs(y(a) - y(z)); return height < 0.6 ? null : <rect key={s.name} x={cx(i) - thick / 2} y={Math.min(y(a), y(z))} width={thick} height={Math.max(1, height - (bars.length > 1 ? 1.5 : 0))} rx={Math.min(3, height / 2)} fill={s.color} /> })}</g> })}
        {reference !== undefined && <g><line x1={left} x2={w} y1={y(reference)} y2={y(reference)} className="reference" /><text x={w - 2} y={y(reference) - 6} textAnchor="end">Average</text></g>}
        {lines.map(s => { const p = s.values.map((v, i) => (v === null ? null : [cx(i), y(v)] as const)).filter(q => q !== null), d = `M${p.map(q => q.join(' ')).join('L')}`; return <g key={s.name}>{area && p.length > 1 && <path d={`${d}L${p.at(-1)![0]} ${y(0)}L${p[0][0]} ${y(0)}Z`} fill={s.color} opacity={0.1} />}{p.length > 1 && <path d={d} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" />}{p.map((q, i) => <circle key={i} cx={q[0]} cy={q[1]} r={months.length > 14 || w < 420 ? 2.5 : 3.5} fill="var(--card)" stroke={s.color} strokeWidth={2} />)}</g> })}
        {months.map((m, i) => (months.length - 1 - i) % every === 0 && <text key={m} x={i === months.length - 1 ? w : cx(i)} y={h - 6} textAnchor={i === months.length - 1 ? 'end' : 'middle'}>{short(m)}</text>)}
        {months.map((m, i) => <rect key={m} x={left + band * i} y={0} width={band} height={h} fill="transparent" onPointerEnter={() => setAt(i)} onPointerDown={() => setAt(i)} />)}
      </svg>
      {at !== null && <div className="tip" style={{ left: w < 230 ? w / 2 : Math.min(Math.max(cx(at), 110), w - 110) }}><b>{monthLabel(months[at])}</b>{series.filter(s => s.values[at] !== null && (lines.includes(s) || s.values[at] !== 0)).map(s => <span key={s.name}><i style={{ background: s.color }} />{s.name}<em className="num">{tip(s.values[at]!)}</em></span>)}</div>}
    </div>
  )
}

const REPORTS = { worth: ['Net worth', 'wallet'], flow: ['Cash flow', 'swap'], trends: ['Spending trends', 'trend'], category: ['By category', 'folder'], payee: ['By payee', 'user'], tag: ['By tag', 'tag'], income: ['Income flow', 'receipt'], versus: ['Income vs expense', 'scale'], balances: ['Balances', 'bank'], savings: ['Savings rate', 'pig'], runway: ['Runway', 'glass'], age: ['Money age', 'clock'] } as const
type Report = keyof typeof REPORTS
const color = (i: number) => (i < 7 ? `var(--s${i + 1})` : 'var(--other)')

type By = 'category' | 'group'
interface Content { title: string; figure: string; sub: string; tone?: string; views?: [string, string, string][]; view?: string; grouping?: boolean; monthly?: boolean; stats?: [string, string, string?][]; statsBeside?: boolean; chart?: ChartProps; graphic?: ReactNode; list?: ReactNode; empty?: string }

const rows = (title: string, r: SpendingRow[], cur: string, tone = '') => { const most = Math.max(1, ...r.map(x => x.amount)); return <><h3>{title}</h3><ul className="shares">{r.map((x, i) => <li key={x.id}><i style={{ background: color(i) }} /><span>{x.name}</span><b className={`num ${tone}`}>{money(x.amount, cur)}</b><u><em style={{ width: `${Math.max(0, x.amount) / most * 100}%`, background: color(i) }} /></u></li>)}</ul></> }
const horizontal = (r: SpendingRow[]) => { const most = Math.max(1, ...r.map(x => x.amount)); return <div className="hbars" aria-hidden="true">{r.slice(0, 10).map((x, i) => <div key={x.id}><i style={{ width: `${Math.max(0, x.amount) / most * 100}%`, background: color(i) }} /><span>{x.name}</span></div>)}</div> }

// Figure, chart and list of a report for the months up to the current one
function content(s: Store, report: Report, span: number, month: string, by: By, view = 'bars'): Content {
  const b = s.budget(), cur = b.currency, now = monthOf(today()), months = monthRange(addMonths(now, 1 - span), now), from = months[0], live = months.filter(m => m >= b.first), full = live.filter(m => m < now), tip = (v: number) => money(v, cur), base = { months, tip, axis: (v: number) => { const u = v / 10 ** digits(cur), a = Math.abs(u), t = a >= 10000 ? `${+(a / 1000).toFixed(1)}K` : String(+a.toFixed(1)); return `${u < 0 ? '-' : ''}${symbol(cur)} ${t}` } }
  const period = `${monthLabel(from)} to ${monthLabel(now)}`, flow = incomeVsSpending(b, months), known = (f: (x: typeof flow[0]) => number) => flow.map(x => (x.month < b.first ? null : f(x))), total = (k: 'income' | 'spending') => flow.reduce((n, f) => n + f[k], 0), per = Math.max(1, live.length)
  const monthly = (values: (number | null)[], show: (v: number) => string, change = true) => <><h3>Monthly</h3><ul className="monthly">{months.map((m, i) => ({ m, v: values[i], p: i ? values[i - 1] : null })).filter(x => x.v !== null).reverse().map(({ m, v, p }) => <li key={m}><span>{monthLabel(m)}{change && p !== null && p !== undefined && v !== p && <small className={v! - p < 0 ? 'red' : 'green'}>{v! - p > 0 ? '+' : ''}{show(v! - p)}{p > 0 ? ` (${((v! - p) / p * 100).toFixed(1)}%)` : ''}</small>}</span><b className="num">{show(v!)}</b></li>)}</ul></>
  const signed = (name: string, minus: string, values: (number | null)[]): Series[] => [{ name, color: 'var(--in)', values: values.map(x => (x && x > 0 ? x : 0)) }, { name: minus, color: 'var(--out)', values: values.map(x => (x && x < 0 ? x : 0)) }]
  switch (report) {
    case 'worth': {
      const w = netWorth(s.data, b, s.rates, months).map(x => (x.month < b.first ? null : x)), v = w.map(x => x?.net ?? null), change = v.map((x, i) => (x === null || !i || v[i - 1] === null ? null : x - v[i - 1]!)), mode = ['line', 'change'].includes(view) ? view : 'bars', l = w.at(-1)!
      return { title: 'Net worth', figure: tip(l.net), sub: period, view: mode, views: [['bars', 'Bars', 'bars'], ['line', 'Line', 'trend'], ['change', 'Change', 'delta']], statsBeside: true, stats: [['Assets', tip(l.assets)], ['Debts', tip(l.debts)]], list: monthly(v, tip),
        chart: { ...base, area: mode === 'line', bars: mode === 'bars' ? [{ name: 'Assets', color: 'var(--chart)', values: w.map(x => x?.assets ?? null) }, { name: 'Debts', color: 'var(--out)', values: w.map(x => (x ? -x.debts : null)) }] : mode === 'change' ? signed('Increase', 'Decrease', change) : [], lines: mode === 'change' ? [] : [{ name: 'Net worth', color: mode === 'line' ? 'var(--chart)' : 'var(--ink)', values: v }] } }
    }
    case 'flow': {
      const left = total('income') - total('spending')
      return { title: 'Cash flow', figure: `${left > 0 ? '+' : ''}${tip(left)}`, sub: period, tone: left < 0 ? 'red' : 'green', stats: [['Total inflow', tip(total('income')), 'green'], ['Total outflow', tip(total('spending'))], ['Average inflow', tip(Math.round(total('income') / per))], ['Average outflow', tip(Math.round(total('spending') / per))]], list: monthly(known(f => f.income - f.spending), tip, false),
        chart: { ...base, bars: [{ name: 'Inflow', color: 'var(--in)', values: flow.map(f => f.income) }, { name: 'Outflow', color: 'var(--out)', values: flow.map(f => -f.spending) }], lines: [{ name: 'Net', color: 'var(--ink)', values: known(f => f.income - f.spending) }] } }
    }
    case 'trends': {
      const t = spendingTrend(s.data, b, months, by), line = view === 'line', set: Series[] = [...t.series.map((x, i) => ({ name: x.name, color: color(i), values: x.values })), ...(t.rows.length > t.series.length ? [{ name: 'All others', color: 'var(--other)', values: t.other }] : [])]
      return { title: 'Spending trends', figure: tip(t.total), sub: period, grouping: true, view: line ? 'line' : 'bars', views: [['bars', 'Stacked', 'layers'], ['line', 'Lines', 'trend']], statsBeside: true, stats: [['Average per month', tip(Math.round(t.total / per))]], list: rows(by === 'group' ? 'Category groups' : 'Categories', t.rows, cur), chart: { ...base, bars: line ? [] : set, lines: line ? set : [] } }
    }
    case 'category': {
      const r = spending(s.data, b, month, month, by), good = r.filter(x => x.amount > 0), rest = good.slice(7).reduce((n, x) => n + x.amount, 0)
      return { title: 'Spending by category', figure: tip(r.reduce((n, x) => n + x.amount, 0)), sub: monthLabel(month), grouping: true, monthly: true, empty: good.length ? '' : 'No spending in this month.', list: rows(by === 'group' ? 'Category groups' : 'Categories', r, cur),
        graphic: good.length > 0 && <div className="stack" aria-hidden="true">{good.slice(0, 7).map((x, i) => <i key={x.id} style={{ flexGrow: x.amount, background: color(i) }} />)}{rest > 0 && <i style={{ flexGrow: rest, background: 'var(--other)' }} />}</div> }
    }
    case 'payee': case 'income': {
      const income = report === 'income', r = byPayee(b, from, now, income ? 'income' : 'spending')
      return { title: income ? 'Income flow' : 'Spending by payee', figure: tip(r.reduce((n, x) => n + x.amount, 0)), sub: period, tone: income ? 'green' : '', empty: r.length ? '' : 'Nothing recorded in this period.', graphic: r.length > 0 && horizontal(r), list: rows(income ? 'Income sources' : 'Payees', r.slice(0, 40), cur, income ? 'green' : '') }
    }
    case 'tag': {
      const r = byTag(b, from, now)
      return { title: 'Spending by tag', figure: tip(r.total), sub: period, empty: r.rows.length ? '' : 'No tagged spending in this period.', graphic: r.rows.length > 0 && horizontal(r.rows), list: rows('Tags', r.rows.slice(0, 40), cur) }
    }
    case 'versus': {
      const f = incomeVsSpending(b, [month])[0], net = f.income - f.spending
      return { title: 'Income vs expense', figure: tip(net), sub: month === now ? `${monthLabel(month)}, in progress` : monthLabel(month), tone: net < 0 ? 'red' : 'green', monthly: true, stats: [['Income', tip(f.income), f.income ? 'green' : ''], ['Expenses', tip(f.spending)], ['Net income', tip(net), net < 0 ? 'red' : 'green'], ['Savings rate', f.income > 0 ? `${Math.round(net / f.income * 100)}%` : 'No income']],
        list: <>{rows('Income', byPayee(b, month, month, 'income'), cur, 'green')}{rows('Expenses', spending(s.data, b, month, month), cur)}</>, chart: { ...base, bars: signed('Surplus', 'Shortfall', flow.map(x => x.income - x.spending)) } }
    }
    case 'balances': {
      const h = balanceHistory(s.data, b, s.rates, months)
      return { title: 'Balance history', figure: tip(h.reduce((n, x) => n + x.values.at(-1)!, 0)), sub: period, chart: { ...base, lines: h.slice(0, 8).map((x, i) => ({ name: x.account.name, color: color(i), values: x.values.map((v, k) => (months[k] < b.first ? null : v)) })) }, list: rows('Accounts', h.map(x => ({ id: x.account.id, name: x.account.name, amount: x.values.at(-1)! })), cur) }
    }
    case 'savings': {
      const v = savingsRate(b, months).map(x => (x.month < b.first || x.rate === null ? null : Math.round(x.rate * 1000) / 10)), l = v.at(-1) ?? null
      return { title: 'Savings rate', figure: l === null ? 'Not available yet' : `${l > 0 ? '+' : ''}${l}%`, sub: 'Share of income not spent, up to 12 months per point', tone: l === null ? '' : l < 0 ? 'red' : 'green', chart: l === null ? undefined : { ...base, area: true, axis: x => `${+x.toFixed(1)}%`, tip: x => `${x}%`, lines: [{ name: 'Savings rate', color: 'var(--chart)', values: v }] }, list: monthly(v, x => `${+x.toFixed(1)}%`, false) }
    }
    case 'runway': {
      const recent = full.slice(-6), burn = recent.length ? Math.round(flow.filter(f => recent.includes(f.month)).reduce((n, f) => n + f.spending, 0) / recent.length) : 0, cash = (b.months.get(now)?.ready ?? 0) + [...(b.months.get(now)?.cats.values() ?? [])].reduce((n, m) => n + m.available, 0)
      return { title: 'Runway', figure: burn > 0 ? `${(cash / burn).toFixed(1)} months` : 'Not available yet', sub: burn > 0 ? `${tip(cash)} at ${tip(burn)} per month` : 'At least one full month is needed.', chart: { ...base, reference: burn || undefined, bars: [{ name: 'Spending', color: 'var(--chart)', values: flow.map(f => f.spending) }] }, list: monthly(known(f => f.spending), tip, false) }
    }
    case 'age': {
      const v = ageOfMoney(b, months).map(x => x.days), d = v.at(-1)!
      return { title: 'Money age', figure: d === null ? 'Not available yet' : `${d} days`, sub: d === null ? 'Ten outflows are needed.' : 'Time between receiving and spending money', chart: d === null ? undefined : { ...base, area: true, axis: x => String(Math.round(x)), tip: x => `${x} days`, lines: [{ name: 'Money age', color: 'var(--chart)', values: v }] }, list: monthly(v, x => `${x} days`, false) }
    }
  }
}

const Views = ({ views, value, onChange }: { views: [string, string, string][]; value?: string; onChange: (v: string) => void }) => <div className="views" role="group" aria-label="View">{views.map(([v, label, icon]) => <button type="button" key={v} aria-pressed={v === value} aria-label={label} title={label} onClick={() => onChange(v)}><Icon name={icon} /></button>)}</div>
const GROUPING: [By, string][] = [['group', 'Groups'], ['category', 'Categories']], SPANS = [6, 12, 24]

export function Reports() {
  const s = useStore(), now = monthOf(today()), [report, setReport] = useState<Report | 'dashboard'>('dashboard'), [open, setOpen] = useState(false), [span, setSpan] = useState(12), [month, setMonth] = useState(now), [by, setBy] = useState<By>('group'), [view, setView] = useState('bars'), [edit, setEdit] = useState(false), [add, setAdd] = useState(false), list = useRef<HTMLDivElement>(null)
  useEffect(() => { if (!open) return; const off = (e: Event) => { if (e instanceof KeyboardEvent ? e.key === 'Escape' : !list.current?.contains(e.target as Node)) setOpen(false) }; document.addEventListener('pointerdown', off); document.addEventListener('keydown', off); return () => { document.removeEventListener('pointerdown', off); document.removeEventListener('keydown', off) } }, [open])
  const show = (r: Report | 'dashboard') => { setReport(r); setView('bars'); setOpen(false); setEdit(false) }, [name, icon] = report === 'dashboard' ? ['Dashboard', 'grid'] : REPORTS[report], c = report === 'dashboard' ? null : content(s, report, span, month, by, view)
  const stats = c?.stats && <div className="stat-grid">{c.stats.map(([k, v, t]) => <div key={k}><small>{k}</small><b className={`num ${t ?? ''}`}>{v}</b></div>)}</div>
  return (
    <main className="reports">
      <div className="toolbar"><div className="picker" ref={list}><button className="pick" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name={icon} /><b>{name}</b><Icon name="updown" /></button>
        {open && <ul role="listbox" aria-label="Report">{([['dashboard', ['Dashboard', 'grid']], ...Object.entries(REPORTS)] as [Report | 'dashboard', readonly [string, string]][]).map(([r, [label, i]]) => <li key={r} role="option" aria-selected={r === report}><button onClick={() => show(r)}><Icon name={i} />{label}{r === report && <Icon name="check" />}</button></li>)}</ul>}</div>
        {c ? !c.monthly || c.chart ? <select id="span" className="tool-select" aria-label="Period" value={span} onChange={e => setSpan(Number(e.target.value))}>{SPANS.map(n => <option key={n} value={n}>{n} months</option>)}</select> : null
          : <><span className="gap" />{edit && <button className="tool text" onClick={() => setAdd(true)}><Icon name="plus" />Add</button>}<button className={`tool text ${edit ? 'on' : ''}`} onClick={() => setEdit(!edit)}><Icon name={edit ? 'check' : 'edit'} />{edit ? 'Done' : 'Edit'}</button></>}</div>
      {!c ? <Dashboard edit={edit} adding={add} closeAdd={() => setAdd(false)} onOpen={(r, w) => { show(r); setSpan(w.span); setBy(w.by ?? 'group'); setView(w.view ?? 'bars'); setMonth(now); scrollTo(0, 0) }} /> :
        <section className="report with-side"><div>
          <div className="report-head"><div className="report-title"><h2>{c.title}</h2>{c.grouping && <Segments label="Group by" value={by} onChange={setBy} options={GROUPING} />}{c.views && <Views views={c.views} value={c.view} onChange={setView} />}</div><p className={`figure num ${c.tone ?? ''}`}>{c.figure}</p><p className="sub">{c.sub}</p></div>
          {c.monthly && <div className="stepper"><button className="icon-button" aria-label="Previous month" onClick={() => setMonth(addMonths(month, -1))}><Icon name="left" /></button><b>{monthLabel(month)}</b><button className="icon-button" aria-label="Next month" disabled={month >= now} onClick={() => setMonth(addMonths(month, 1))}><Icon name="right" /></button></div>}
          {!c.statsBeside && stats}{c.empty && <p className="empty">{c.empty}</p>}{c.graphic}{c.chart && <Chart {...c.chart} />}</div>
          <div className="report-side">{c.statsBeside && stats}{c.list}</div></section>}
    </main>
  )
}

const START: Omit<Widget, 'id'>[] = [
  { report: 'worth', part: 'figure', w: 1, h: 1, span: 12 }, { report: 'flow', part: 'figure', w: 1, h: 1, span: 12 }, { report: 'savings', part: 'figure', w: 1, h: 1, span: 12 }, { report: 'runway', part: 'figure', w: 1, h: 1, span: 12 },
  { report: 'worth', part: 'chart', w: 2, h: 3, span: 12 }, { report: 'flow', part: 'chart', w: 2, h: 3, span: 12 }, { report: 'trends', part: 'chart', w: 2, h: 3, span: 12 }, { report: 'category', part: 'list', w: 1, h: 3, span: 12 }, { report: 'payee', part: 'list', w: 1, h: 3, span: 12 },
]
const PARTS: [Widget['part'], string][] = [['figure', 'Figure'], ['chart', 'Chart'], ['list', 'List']]
const SIZES = { figure: { w: 1, h: 1 }, chart: { w: 2, h: 3 }, list: { w: 1, h: 3 } }, MAX_H = 6, within = (v: number, max: number) => Math.min(max, Math.max(1, v))
// Unknown entries can come from a newer version on another device
const saved = (s: Store): Widget[] => (s.data.settings.get('main')?.dashboard ?? START.map((w, i) => ({ ...w, id: `start-${i}` }))).filter(w => w.report in REPORTS)

// Report parts in a grid. In edit mode they are dragged to a new place and resized at the corner.
function Dashboard({ edit, adding, closeAdd, onOpen }: { edit: boolean; adding: boolean; closeAdd: () => void; onOpen: (r: Report, w: Widget) => void }) {
  const s = useStore(), ui = useUi(), grid = useRef<HTMLDivElement>(null), [draft, setDraft] = useState<Widget[] | null>(null), [held, setHeld] = useState(''), [options, setOptions] = useState<string | null>(null), list = draft ?? saved(s), chosen = list.find(w => w.id === options), now = monthOf(today())
  const save = (l: Widget[]) => { setDraft(null); return s.write([{ kind: 'settings', id: 'main', patch: { dashboard: l } }]) }, change = (id: string, p: Partial<Widget>) => save(saved(s).map(w => (w.id === id ? { ...w, ...p } : w)))
  const shift = (id: string, by: number) => { const l = [...saved(s)], i = l.findIndex(w => w.id === id), to = i + by; if (to < 0 || to >= l.length) return; l.splice(to, 0, ...l.splice(i, 1)); save(l) }
  // Follows the pointer until it is released, then stores the result once
  const follow = (e: ReactPointerEvent, id: string, step: (x: number, y: number, l: Widget[]) => Widget[]) => {
    e.preventDefault()
    let l = saved(s), moved = false
    const move = (m: PointerEvent) => { const n = step(m.clientX, m.clientY, l); if (n !== l) { l = n; moved = true; setDraft(n) } }, end = (m: PointerEvent) => { removeEventListener('pointermove', move); removeEventListener('pointerup', end); removeEventListener('pointercancel', end); setHeld(''); if (m.type === 'pointerup' && moved) save(l); else setDraft(null) }
    setHeld(id); addEventListener('pointermove', move); addEventListener('pointerup', end); addEventListener('pointercancel', end)
  }
  const drag = (e: ReactPointerEvent, id: string) => follow(e, id, (x, y, l) => {
    const over = [...grid.current!.children].find(c => { const r = c.getBoundingClientRect(); return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom }) as HTMLElement | undefined, at = over?.dataset.id
    if (!at || at === id) return l
    const n = [...l], from = n.findIndex(w => w.id === id), to = n.findIndex(w => w.id === at), r = over!.getBoundingClientRect(), me = grid.current!.querySelector<HTMLElement>(`[data-id="${id}"]`)!.getBoundingClientRect()
    // A larger neighbor only moves once the pointer has passed its middle, which prevents flicker
    if ((r.width > me.width || r.height > me.height) && (from < to ? x < r.left + r.width / 2 && y < r.top + r.height / 2 : x > r.left + r.width / 2 && y > r.top + r.height / 2)) return l
    n.splice(to, 0, ...n.splice(from, 1)); return n
  })
  const resize = (e: ReactPointerEvent, id: string) => {
    const g = getComputedStyle(grid.current!), cols = g.gridTemplateColumns.split(' ').map(parseFloat), gap = parseFloat(g.columnGap), row = parseFloat(g.gridAutoRows), r = (e.currentTarget as HTMLElement).parentElement!.getBoundingClientRect()
    follow(e, id, (x, y, l) => {
      const w = within(Math.round((x - r.left + gap) / (cols[0] + gap)), cols.length), h = within(Math.round((y - r.top + gap) / (row + gap)), MAX_H), old = l.find(q => q.id === id)!
      // On phones two columns are the full width, wider settings for the desktop are kept
      const width = Math.min(old.w, cols.length) === w ? old.w : w
      return width === old.w && h === old.h ? l : l.map(q => (q.id === id ? { ...q, w: width, h } : q))
    })
  }
  return (
    <>
      {edit && <p className="dash-hint">Drag a widget to move it, drag its lower right corner to resize it.</p>}
      <div className={`dash ${edit ? 'edit' : ''}`} ref={grid}>{list.map(w => {
        const r = w.report as Report, c = content(s, r, w.span, now, w.by ?? 'group', w.view)
        return <section key={w.id} data-id={w.id} className={`widget w${w.w} ${w.id === held ? 'held' : ''}`} style={{ gridRowEnd: `span ${w.h}` }}>
          <header><button className="widget-title" onClick={() => edit ? setOptions(w.id) : onOpen(r, w)}>{c.title}</button>{edit && <button className="icon-button" aria-label={`Options for ${c.title}`} onClick={() => setOptions(w.id)}><Icon name="gear" /></button>}</header>
          {w.part !== 'list' && <p className={`figure num ${c.tone ?? ''}`}>{c.figure}</p>}{w.part === 'figure' && <p className="sub">{c.sub}</p>}
          {w.part === 'chart' && <div className="widget-body">{c.empty && <p className="empty">{c.empty}</p>}{c.graphic || (c.chart && <Chart {...c.chart} fill />)}</div>}
          {w.part === 'list' && <div className="widget-body scroll">{c.empty && <p className="empty">{c.empty}</p>}{c.list}</div>}
          {edit && <><i className="widget-drag" aria-hidden="true" onPointerDown={e => drag(e, w.id)} /><i className="widget-size" aria-hidden="true" onPointerDown={e => resize(e, w.id)} /></>}
        </section> })}</div>
      {!list.length && <p className="empty">No widgets.</p>}
      {edit && <button className="plain center" onClick={() => ui.toast('Standard dashboard restored', s.write([{ kind: 'settings', id: 'main', patch: { dashboard: null } }]))}>Restore standard dashboard</button>}
      {adding && <WidgetSheet onClose={closeAdd} onAdd={w => { save([...saved(s), { ...w, id: newId() }]); closeAdd() }} />}
      {chosen && <WidgetSheet widget={chosen} onClose={() => setOptions(null)} onChange={p => change(chosen.id, p)} onShift={n => shift(chosen.id, n)} onRemove={() => { setOptions(null); ui.toast('Widget removed', save(saved(s).filter(w => w.id !== chosen.id))) }} />}
    </>
  )
}

// Contents and size of a widget. Changes of an existing widget apply at once.
function WidgetSheet({ widget, onClose, onAdd, onChange, onShift, onRemove }: { widget?: Widget; onClose: () => void; onAdd?: (w: Omit<Widget, 'id'>) => void; onChange?: (p: Partial<Widget>) => void; onShift?: (by: number) => void; onRemove?: () => void }) {
  const s = useStore(), [fresh, setFresh] = useState<Omit<Widget, 'id'>>({ report: 'worth', part: 'chart', w: 2, h: 3, span: 12 }), w = widget ?? fresh, set = (p: Partial<Widget>) => (onChange ? onChange(p) : setFresh({ ...fresh, ...p })), c = content(s, w.report as Report, w.span, monthOf(today()), w.by ?? 'group', w.view)
  const size = (label: string, value: number, max: number, to: (n: number) => void) => <div className="count"><span>{label}</span><button className="icon-button" aria-label={`Reduce ${label.toLowerCase()}`} disabled={value <= 1} onClick={() => to(value - 1)}>-</button><b>{value}</b><button className="icon-button" aria-label={`Increase ${label.toLowerCase()}`} disabled={value >= max} onClick={() => to(value + 1)}>+</button></div>
  return (
    <Sheet title={widget ? 'Widget' : 'Add widget'} onClose={onClose} foot={onAdd && <button className="primary" onClick={() => onAdd(fresh)}>Add to dashboard</button>}>
      <Field label="Report"><select id="widget-report" value={w.report} onChange={e => set({ report: e.target.value, view: undefined })}>{(Object.keys(REPORTS) as Report[]).map(r => <option key={r} value={r}>{REPORTS[r][0]}</option>)}</select></Field>
      <div className="field"><span>Content</span><Segments label="Content" value={w.part} onChange={part => set({ part, ...SIZES[part] })} options={PARTS} /></div>
      {(!c.monthly || c.chart) && <div className="field"><span>Period</span><Segments label="Period" value={String(w.span)} onChange={v => set({ span: Number(v) })} options={SPANS.map(n => [String(n), `${n} months`])} /></div>}
      {c.grouping && <div className="field"><span>Group by</span><Segments label="Group by" value={w.by ?? 'group'} onChange={by => set({ by })} options={GROUPING} /></div>}
      {c.views && w.part === 'chart' && <div className="field"><span>View</span><Views views={c.views} value={c.view} onChange={view => set({ view })} /></div>}
      <div className="counts">{size('Width', w.w, 4, n => set({ w: n }))}{size('Height', w.h, MAX_H, n => set({ h: n }))}</div>
      {onShift && <div className="counts"><button className="tool text" onClick={() => onShift(-1)}><Icon name="left" />Earlier</button><button className="tool text" onClick={() => onShift(1)}>Later<Icon name="right" /></button></div>}
      {onRemove && <button className="danger" onClick={onRemove}>Remove widget</button>}
    </Sheet>
  )
}
