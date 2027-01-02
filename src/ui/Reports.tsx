// Reports with one figure, one chart and the values behind it, and a dashboard that combines parts of them.
import { useAway, useGlide } from './glide'
import { toTop } from './viewport'
import { CSSProperties, ReactNode, PointerEvent as ReactPointerEvent, useEffect, useId, useMemo, useRef, useState } from 'react'
import { MONTHS, addDays, addMonths, dateLabel, monthEnd, monthLabel, monthOf, monthRange, monthsAgo, today } from '../core/dates'
import { Against, changes } from '../core/changes'
import { goals } from '../core/goals'
import { bills, costs } from '../core/costs'
import { CURRENCIES, digits, symbol } from '../core/money'
import { concealed, gain, money, plain } from './amounts'
import { SpendingRow, ageOfMoney, balanceHistory, byPayee, incomeVsSpending, netWorth, payeeName, runway, savingsRate, spending, spendingTrend, trend } from '../core/reports'
import { byCombo, byTag, comboName, comboOf, tagged } from '../core/tags'
import { Cost, INCOME, Widget, bySort, live } from '../core/types'
import { Store, newId } from '../data/store'
import { convert } from '../core/budget'
import { usedCurrencies } from '../core/currency'
import { CurrencyRates, keepSelection, selection, shownCurrencies } from './Currencies'
import { arrange } from './names'
import { scale } from './scale'
import { savePicture } from './picture'
import { AGAINST, CostList, Differences, Progress } from './Insights'
import { textScale } from './theme'
import { Field, Icon, Segments, Sheet, isWide, useServices, useStore, useUi, useWide } from './kit'

const range = (m: string[]) => (m.length > 1 ? `${short(m[0])} - ${short(m.at(-1)!)}` : m.map(short).join(''))
const short = (m: string) => `${MONTHS[Number(m.slice(5)) - 1]} ${m.slice(2, 4)}`
interface Series { id?: string; name: string; color: string; values: (number | null)[] }
// In charts with bars the note names only the part under the pointer, and totals are circles without a line.
// share: the note of a part shows its share of the total. bare: the bars are the total, so the note has no name, nothing is highlighted and no circle is needed. onPick receives the id of a selected part.
// less names amounts below zero and the whole that they reduce.
interface ChartProps { less?: [string, string]; months: string[]; bars?: Series[]; lines?: Series[]; area?: boolean; reference?: number; fill?: boolean; share?: boolean; bare?: boolean; plain?: boolean; onPick?: (id: string) => void; axis: (v: number, compact: boolean) => string; tip: (v: number) => string }

// Curve through all points that never runs above or below its neighbors
const curve = (p: (readonly [number, number])[]) => {
  const k = p.slice(1).map((q, i) => (q[1] - p[i][1]) / (q[0] - p[i][0])), m = p.map((_, i) => (i === 0 ? k[0] : i === p.length - 1 ? k[i - 1] : k[i - 1] * k[i] <= 0 ? 0 : 2 * k[i - 1] * k[i] / (k[i - 1] + k[i])))
  return p.reduce((d, q, i) => { if (!i) return `M${q[0]} ${q[1]}`; const o = p[i - 1], h = (q[0] - o[0]) / 3; return `${d}C${o[0] + h} ${o[1] + m[i - 1] * h} ${q[0] - h} ${q[1] - m[i] * h} ${q[0]} ${q[1]}` }, '')
}
// Width of a label in the font of the charts
const ruler = document.createElement('canvas').getContext('2d')!
const breadth = (t: string, size: number) => { ruler.font = `${size}px "Figtree Variable",-apple-system,"Segoe UI",sans-serif`; return ruler.measureText(t).width }
// Wide bars with the total as a circle. The first bar series is the lowest part of the stack.
export function Chart({ months, bars = [], lines = [], area, reference, axis, tip, fill, share, bare, plain, less = ['refunds', 'spending'], onPick }: ChartProps) {
  const ref = useRef<HTMLDivElement>(null), shade = useId(), [[w, tall], setSize] = useState([320, 200]), [at, setAt] = useState<number | null>(null), [part, setPart] = useState<{ i: number; k: number } | null>(null), touch = useRef(false)
  useEffect(() => { const ro = new ResizeObserver(e => setSize([Math.max(120, e[0].contentRect.width), e[0].contentRect.height])); ro.observe(ref.current!); return () => ro.disconnect() }, [])
  const side = (i: number, s: 1 | -1) => bars.reduce((n, b) => { const v = Math.max(0, s * (b.values[i] ?? 0)); return n + v }, 0), dots = lines.flatMap(l => l.values).filter((v): v is number => v !== null)
  const low = Math.min(0, ...dots, ...months.map((_, i) => -side(i, -1))), high = Math.max(0, ...dots, ...months.map((_, i) => side(i, 1))), steps = scale(low, high, fill && tall < 170 ? 3 : fill || w < 620 ? 4 : 6)
  // On phones the chart ends with the highest and lowest value instead of the next step of the axis
  const phone = !useWide(), scaled = textScale(), inner = steps.filter(t => t >= low && t <= high), tight = phone && inner.length > 1, ticks = tight ? inner : steps, min = tight ? low : ticks[0], max = tight ? high : ticks.at(-1)!
  const small = fill || w < 620, labels = ticks.map(t => axis(t, small)), h = fill ? Math.max(70, tall) : w > 620 ? 440 : 260, left = Math.ceil(Math.max(...labels.map(l => breadth(l, phone ? 13 : 11.5 * scaled)))) + (phone ? 10 : 16), top = phone ? 8 : 14, bottom = 30, band = (w - left) / months.length, y = (v: number) => top + (h - top - bottom) * (1 - (v - min) / (max - min)), cx = (i: number) => left + band * (i + 0.5)
  const thick = Math.min(64, band * 0.52), every = Math.ceil(months.length / Math.max(2, Math.floor((w - left) / 62))), radius = small ? (band < 16 ? 2.5 : 4.2) : band < 40 ? 5 : 7.5, single = lines.length === 1, series = [...bars].reverse().concat(lines), legend = bars.length + (single ? 0 : lines.length) > 1 && !fill && !plain, sections = bars.length > 0
  // A long legend only names the six largest parts and the combined rest. The note names every part.
  const keys = (bars.length ? [...bars].reverse() : lines).filter((s, i, l) => l.length <= 8 || i < 6 || s.id === 'rest')
  // Height of the circle with the total: the top of the bar for parts of a whole, otherwise the value itself. Refunds lie below zero.
  const level = (i: number) => { const v = lines[0]?.values[i] ?? null; return !share || v === null ? v : side(i, 1) || side(i, -1) ? side(i, 1) : null }
  // Position of a part of a bar with x as its center. k is the index of the series and -1 the total. Values below zero are stacked downwards.
  const box = (i: number, k: number) => {
    if (k < 0) return { x: cx(i), top: y(level(i)!), width: 0, height: 0 }
    const v = bars[k].values[i] ?? 0, from = bars.slice(0, k).reduce((n, b) => { const u = b.values[i] ?? 0; return u * v > 0 ? n + u : n }, 0), a = y(from), z = y(from + v)
    return { x: cx(i), top: Math.min(a, z), width: thick, height: Math.abs(a - z) }
  }
  // The closest part within a few pixels, so that thin parts can be reached as well
  const find = (e: { clientX: number; clientY: number }) => {
    const r = ref.current!.querySelector('svg')!.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top, i = Math.floor((px - left) / band)
    if (i < 0 || i >= months.length) return null
    if (single && level(i) !== null && Math.hypot(px - cx(i), py - y(level(i)!)) < radius + 3) return { i, k: -1 }
    const near = bars.map((_, k) => { const b = box(i, k), dx = Math.max(0, Math.abs(px - b.x) - b.width / 2), dy = Math.max(0, Math.abs(py - b.top - b.height / 2) - Math.max(b.height / 2, 3)); return { k, h: b.height, d: dx + dy, ok: b.height >= 0.4 && dx <= Math.max(3, 9 - b.width / 2) && dy < 6 } }).filter(b => b.ok).sort((p, q) => p.d - q.d || p.h - q.h)[0]
    return near ? { i, k: near.k } : null
  }
  const can = (p: typeof part) => !!onPick && !!p && p.k >= 0 && bars[p.k]?.id !== undefined, sum = (i: number) => bars.reduce((n, b) => n + Math.max(0, b.values[i] ?? 0), 0)
  // With a finger the first tap shows the note and a second tap on the same part selects it
  const armed = useRef(false), hit = part && part.i < months.length && (part.k < 0 ? single && level(part.i) !== null : bars[part.k]) ? { ...part, ...box(part.i, part.k), series: part.k < 0 ? null : bars[part.k] } : null, note = hit && Math.min(Math.max(hit.x, 90), w - 90)
  // A single line has a note at its point, several lines have one list per month
  const point = at !== null && single && !sections && at < months.length && lines[0].values[at] !== null ? { x: cx(at), top: y(lines[0].values[at]!) } : null
  useGlide(ref, (clientX, clientY) => {
    if (sections) return setPart(find({ clientX, clientY }))
    const i = Math.floor((clientX - ref.current!.getBoundingClientRect().left - left) / band)
    if (i >= 0 && i < months.length) setAt(i)
  })
  useAway(ref, at !== null || part !== null, () => { setAt(null); setPart(null) })
  const pointer = sections ? {
    onPointerMove: (e: ReactPointerEvent<SVGSVGElement>) => { if (e.pointerType !== 'touch') { const p = find(e); if (p?.i !== part?.i || p?.k !== part?.k) setPart(p) } },
    onPointerDown: (e: ReactPointerEvent<SVGSVGElement>) => { const p = find(e); touch.current = e.pointerType === 'touch'; armed.current = !touch.current || (!!p && p.i === part?.i && p.k === part?.k); setPart(p) },
    onClick: () => { if (armed.current && can(part)) { onPick!(bars[part!.k].id!); setPart(null) } },
  } : {}
  return (
    <div className={`chart ${fill ? 'fill' : ''}`} ref={ref} onPointerLeave={e => { if (e.pointerType !== 'touch') { setAt(null); setPart(null) } }}>
      <svg width={w} height={h} role="img" aria-label={`${[...new Set(series.map(s => s.name))].join(', ')} by month`} {...pointer} style={can(part) ? { cursor: 'pointer' } : undefined}>
        {ticks.map((t, i) => <g key={t}><line x1={left - (phone ? 5 : 9)} x2={left - 1} y1={y(t)} y2={y(t)} className="tick" /><text x={left - (phone ? 8 : 14)} y={y(t) + 4} textAnchor="end">{labels[i]}</text></g>)}
        <line x1={left} x2={w} y1={y(0)} y2={y(0)} className="zero" />
        {months.map((m, i) => <g key={m}>{bars.map((s, k) => { const b = box(i, k); return b.height < 0.4 ? null : <rect key={k} x={b.x - b.width / 2} y={b.top} width={b.width} height={Math.max(1, b.height)} fill={s.color} className="part" /> })}</g>)}
        {hit?.series && !bare && <rect x={hit.x - hit.width / 2 - 3} y={hit.top} width={hit.width + 6} height={Math.max(2, hit.height)} fill={hit.series.color} className="lit" />}
        {reference !== undefined && <g><line x1={left} x2={w} y1={y(reference)} y2={y(reference)} className="reference" /><text x={w - 2} y={y(reference) - 6} textAnchor="end">Average</text></g>}
        {lines.map(s => { const p = s.values.map((v, i) => { const u = single ? level(i) : v; return u === null ? null : [cx(i), y(u)] as const }).filter(q => q !== null); 
          if (area) { const d = curve(p); return p.length > 1 ? <g key={s.name}><defs><linearGradient id={shade} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={s.color} stopOpacity=".28" /><stop offset="1" stopColor={s.color} stopOpacity=".03" /></linearGradient></defs><path d={`${d}L${p.at(-1)![0]} ${y(0)}L${p[0][0]} ${y(0)}Z`} fill={`url(#${shade})`} /><path d={d} fill="none" stroke={s.color} strokeWidth={2.4} strokeLinejoin="round" />{at !== null && s.values[at] !== null && <circle cx={cx(at)} cy={y(s.values[at]!)} r={5} fill="var(--card)" stroke={s.color} strokeWidth={2.4} />}</g> : <circle key={s.name} cx={p[0]?.[0]} cy={p[0]?.[1]} r={4} fill={s.color} /> }
          return <g key={s.name}>{p.length > 1 && !sections && <path d={`M${p.map(q => q.join(' ')).join('L')}`} fill="none" stroke={single ? 'var(--dim)' : s.color} strokeWidth={single ? 1.4 : 2} strokeLinejoin="round" />}{p.map((q, i) => <circle key={i} cx={q[0]} cy={q[1]} r={single ? radius + ((hit && !hit.series && hit.x === q[0]) || (at !== null && cx(at) === q[0]) ? 1.5 : 0) : Math.min(3.5, radius)} fill="var(--card)" stroke={single ? 'var(--ink)' : s.color} strokeWidth={single && !small ? 3 : 2} />)}</g> })}
        {months.map((m, i) => <g key={m}><line x1={cx(i)} x2={cx(i)} y1={h - bottom + 1} y2={h - bottom + 7} className="tick" />{(months.length - 1 - i) % every === 0 && <text x={Math.min(cx(i), w - 21)} y={h - 6} textAnchor="middle">{short(m)}</text>}</g>)}
        {!sections && months.map((m, i) => <rect key={m} x={left + band * i} y={0} width={band} height={h} fill="transparent" onPointerEnter={() => setAt(i)} onPointerDown={() => setAt(i)} />)}
      </svg>
      {legend && <ul className="legend">{keys.map((s, i) => <li key={i}>{onPick && s.id !== undefined ? <button onClick={() => onPick(s.id!)}><i style={{ background: s.color }} />{s.name}</button> : <><i style={{ background: s.color }} />{s.name}</>}</li>)}</ul>}
      {hit && <div className="tip part-tip" style={{ left: note!, top: hit.series ? hit.top + Math.min(hit.height / 2, 24) : hit.top - radius, '--x': `${hit.x - note!}px` } as CSSProperties}>{!bare && <span>{(hit.series ?? lines[0]).name}</span>}<b className="num">{tip(hit.series ? hit.series.values[hit.i]! : lines[0].values[hit.i]!)}</b><small>{hit.series && share ? (hit.series.values[hit.i]! < 0 ? `${less[0][0].toUpperCase()}${less[0].slice(1)}` : `${(hit.series.values[hit.i]! / Math.max(1, sum(hit.i)) * 100).toFixed(1)}% of ${side(hit.i, -1) ? less[1] : 'total'}`) : `${monthLabel(months[hit.i])}${share && side(hit.i, -1) ? `, less ${tip(side(hit.i, -1))} ${less[0]}` : ''}`}</small></div>}
      {point && <div className="tip part-tip" style={{ left: Math.min(Math.max(point.x, 70), w - 70), top: point.top - 5, '--x': `${point.x - Math.min(Math.max(point.x, 70), w - 70)}px` } as CSSProperties}><b className="num">{tip(lines[0].values[at!]!)}</b><small>{monthLabel(months[at!])}</small></div>}
      {at !== null && !single && at < months.length && <div className="tip" style={{ left: w < 230 ? w / 2 : Math.min(Math.max(cx(at), 110), w - 110) }}><b>{monthLabel(months[at])}</b>{series.filter(s => s.values[at] !== null && (lines.includes(s) || s.values[at] !== 0)).map(s => <span key={s.name}><i style={{ background: s.color }} />{s.name}<em className="num">{tip(s.values[at]!)}</em></span>)}</div>}
    </div>
  )
}

const REPORTS = { worth: ['Net worth', 'layers'], flow: ['Cash flow', 'swap'], trends: ['Spending trends', 'trend'], fixed: ['Fixed costs', 'repeat'], changed: ['What changed', 'delta'], category: ['By category', 'folder'], payee: ['By payee', 'user'], tag: ['By tag', 'tag'], income: ['Income flow', 'income'], versus: ['Income vs expense', 'scale'], balances: ['Account balances', 'bank'], savings: ['Savings rate', 'pig'], runway: ['Runway', 'glass'], goals: ['Goal progress', 'target'], age: ['Money age', 'clock'], rates: ['Currency rates', 'rates'] } as const
type Report = keyof typeof REPORTS
const VIEWS: [string, string, string][] = [['radial', 'Radial', 'radial'], ['ring', 'Ring', 'ring'], ['bars', 'Bars', 'hbars'], ['tiles', 'Tiles', 'grid']], WORTH_VIEWS: [string, string, string][] = [['columns', 'Bars', 'chart'], ['line', 'Line', 'trend']], LIST_VIEWS: [string, string, string][] = [['bars', 'Bars', 'hbars'], ['months', 'Timeline', 'chart']]
const color = (i: number) => (i < 7 ? `var(--s${i + 1})` : 'var(--other)')
// Further parts use the same colors in other depths: light ones darker, dark ones lighter, so that none comes close to the background
const LIGHT = [1, 2, 4, 6], DEPTHS = { light: [64, 42, 82], dark: [62, 40, 82] }, light = (i: number) => LIGHT.includes(i % 7)
const tint = (i: number) => (i < 7 ? color(i) : `color-mix(in srgb,var(--s${i % 7 + 1}) ${DEPTHS[light(i) ? 'light' : 'dark'][(Math.floor(i / 7) - 1) % 3]}%,${light(i) ? '#2e3740' : '#fff'})`)

type By = 'category' | 'group'
// label names the figure, table holds the months and list the parts. flat: the list stands for the chart on the page of the report.
// caption stands above the figure, and sub below it is always shown then. timeless: the report has no period. modes are choices with a text. when is the month of the figure in a widget.
interface Content { title: string; label?: string; caption?: string; timeless?: boolean; when?: string; modes?: [string, string][]; figure: string; sub: string; tone?: string; grouping?: boolean; monthly?: boolean; filters?: 'all' | 'accounts'; stats?: [string, string, string?, string?][]; chart?: ChartProps; graphic?: (fill: boolean) => ReactNode; badge?: [string, string, string]; views?: [string, string, string][]; view?: string; flat?: boolean; table?: ReactNode; list?: ReactNode; empty?: string; focus?: (id: string) => Focus }
// Part of the spending shown on its own: a category group, a category or the combined rest
interface Focus { name: string; ids: Set<string>; by: By; color?: string; all?: boolean }
// Ids that are left out of a report
interface Hidden { categories: Set<string>; accounts: Set<string> }

const rows = (title: string, r: SpendingRow[], cur: string, tone = '', paint = color) => { const most = Math.max(1, ...r.map(x => x.amount)); return <><h3>{title}</h3><ul className="shares">{r.map((x, i) => <li key={x.id}><i style={{ background: paint(i) }} /><span>{x.name}</span><b className={`num ${tone}`}>{money(x.amount, cur)}</b><u><em style={{ width: `${Math.max(0, x.amount) / most * 100}%`, background: paint(i) }} /></u></li>)}</ul></> }
// Tags with their spending. A selected tag shows its latest purchases.
function TagList({ rows: list, cur, last }: { rows: SpendingRow[]; cur: string; last: (tag: string) => ReturnType<typeof tagged> }) {
  const [open, setOpen] = useState<string | null>(null), ref = useOutside(open !== null, () => setOpen(null)), most = Math.max(1, ...list.map(x => x.amount))
  return <div className="tags-list" ref={ref}><h3>Tags</h3><ul className="shares">{list.map((x, i) => <li key={x.id}><button aria-expanded={open === x.id} onClick={() => setOpen(open === x.id ? null : x.id)}><i style={{ background: color(i) }} /><span>{x.name}</span><b className="num">{money(x.amount, cur)}</b><u><em style={{ width: `${Math.max(0, x.amount) / most * 100}%`, background: color(i) }} /></u></button>
    {open === x.id && <div className="tip latest" role="region" aria-label={`Latest purchases with ${x.name}`}>{last(x.id).map(({ tx, amount }) => <p key={tx.id}><small>{dateLabel(tx.date)}</small><span>{payeeName(tx.payee.trim())}</span><b className="num">{money(amount, cur)}</b></p>)}</div>}</li>)}</ul></div>
}
const horizontal = (r: SpendingRow[]) => { const most = Math.max(1, ...r.map(x => x.amount)); return <div className="hbars" aria-hidden="true">{r.slice(0, 10).map((x, i) => <div key={x.id}><i style={{ width: `${Math.max(0, x.amount) / most * 100}%`, background: color(i) }} /><span>{x.name}</span></div>)}</div> }

// Point on a circle, clockwise from the top. The angle is a share of the full turn.
const point = (x: number, y: number, r: number, a: number) => [x + r * Math.sin(a * 2 * Math.PI), y - r * Math.cos(a * 2 * Math.PI)] as const
// Ring section whose edges keep the distance gap / 2 to the dividing line, so that gaps have parallel sides
const sector = (x: number, y: number, r0: number, r1: number, a: number, z: number, gap: number) => {
  const e = Math.min(z, a + 0.9999), off = (r: number) => Math.min(Math.asin(Math.min(1, gap / 2 / r)) / 2 / Math.PI, (e - a) / 2.2), p = (r: number, t: number) => point(x, y, r, t).map(v => v.toFixed(2)).join(' '), o = off(r1), i = off(r0), big = (d: number) => (e - a - 2 * d > 0.5 ? 1 : 0)
  return `M${p(r1, a + o)}A${r1} ${r1} 0 ${big(o)} 1 ${p(r1, e - o)}L${p(r0, e - i)}A${r0} ${r0} 0 ${big(i)} 0 ${p(r0, a + i)}Z`
}
interface Tile { x: number; y: number; w: number; h: number; i: number }
// Splits an area into tiles by share, always along its longer side
const tiles = (v: number[], x: number, y: number, w: number, h: number, ratio: number, at = 0): Tile[] => {
  if (v.length < 2) return v.length ? [{ x, y, w, h, i: at }] : []
  const all = v.reduce((n, k) => n + k, 0); let sum = v[0], k = 1
  while (k < v.length - 1 && sum + v[k] / 2 < all / 2) sum += v[k++]
  const f = sum / all, a = v.slice(0, k), z = v.slice(k)
  return w * ratio >= h ? [...tiles(a, x, y, w * f, h, ratio, at), ...tiles(z, x + w * f, y, w * (1 - f), h, ratio, at + k)] : [...tiles(a, x, y, w, h * f, ratio, at), ...tiles(z, x, y + h * f, w, h * (1 - f), ratio, at + k)]
}
// Shares of a total with the names beside the parts. sum is the total after refunds, as in the figure of the report. Radial: equal angles, the area shows the amount. Ring: the angle shows the amount.
function Shares({ rows: all, sum: net, view, cur, fill }: { rows: SpendingRow[]; sum: number; view: string; cur: string; fill?: boolean }) {
  const ref = useRef<HTMLDivElement>(null), [[w, tall], setSize] = useState([320, 200]), [at, setAt] = useState<number | null>(null)
  useEffect(() => { const ro = new ResizeObserver(e => setSize([Math.max(120, e[0].contentRect.width), e[0].contentRect.height])); ro.observe(ref.current!); return () => ro.disconnect() }, [])
  const good = all.filter(x => x.amount > 0), whole = good.reduce((n, x) => n + x.amount, 0), top = view === 'tiles' ? Math.max(7, good.filter(x => x.amount >= whole * 0.008).length) : 7, rest = good.slice(top).reduce((n, x) => n + x.amount, 0), list = [...good.slice(0, top), ...(rest ? [{ id: 'rest', name: 'All others', amount: rest }] : [])], total = Math.max(1, list.reduce((n, x) => n + x.amount, 0)), part = (x: SpendingRow) => { const p = x.amount / total * 100; return p < 1 ? '<1%' : `${Math.round(p)}%` }
  const h = fill ? Math.max(70, tall) : w > 620 ? 440 : 270, x = w / 2, y = h / 2, round = view === 'ring' || view === 'radial', most = Math.max(1, ...list.map(k => k.amount)), hover = (i: number) => ({ 'data-part': i, onPointerEnter: () => setAt(i), onPointerDown: () => setAt(i) })
  // A dominant part of the ring lies at the bottom, so the small ones have room for their names at the top
  const hole = view === 'ring' ? 0.58 : 0.22, lead = (list[0]?.amount ?? 0) / total
  let sum = view === 'ring' && list.length > 2 && lead > 0.35 ? 0.5 - lead / 2 : 0
  const shape = list.map((k, i) => { const a = view === 'ring' ? sum : i / list.length, z = view === 'ring' ? (sum += k.amount / total) : (i + 1) / list.length; return { i, a, z, reach: view === 'ring' ? 1 : Math.max(hole + 0.04, Math.sqrt(hole ** 2 + (1 - hole ** 2) * k.amount / most)), name: k.name, note: part(k), long: `${part(k)}, ${money(k.amount, cur)}` } })
  const { R, two, names } = useMemo(() => (round ? arrange(shape, w, h, isWide() ? 11.5 * textScale() : 13) : { R: 0, two: false, names: [] }), [all, view, cur, w, h, concealed(), textScale()]), inner = R * hole, slices = shape.map(s => ({ ...s, k: list[s.i], r: R * s.reach }))
  useAway(ref, at !== null, () => setAt(null))
  // In a circle the direction from the center decides, so short parts are reached as well
  useGlide(ref, (cx, cy) => {
    const svg = ref.current!.querySelector('svg')
    if (svg && slices.length) { const r = svg.getBoundingClientRect(), turn = (Math.atan2(cx - r.left - x, y - (cy - r.top)) / 2 / Math.PI + 1) % 1; return setAt(slices.find(s => (turn - s.a + 2) % 1 < s.z - s.a)?.i ?? slices.length - 1) }
    const e = document.elementFromPoint(cx, cy)?.closest<HTMLElement>('[data-part]')
    if (e && ref.current!.contains(e)) setAt(Number(e.dataset.part))
  })
  const paint = (i: number) => (list[i].id === 'rest' ? 'var(--other)' : view === 'tiles' ? tint(i) : color(i)), plates = view === 'tiles' ? tiles(list.map(k => k.amount), 0, 0, 100, 100, w / h) : []
  // The note stands on the part it describes
  const spot = at === null || !list[at] ? null : view === 'tiles' ? [(plates[at].x + plates[at].w / 2) / 100 * w, (plates[at].y + plates[at].h / 2) / 100 * h] : view === 'bars' ? null : point(x, y, (inner + slices[at].r) / 2, (slices[at].a + slices[at].z) / 2), left = spot && Math.min(Math.max(spot[0], 90), w - 90)
  return <><div className={`chart shares-chart ${fill ? 'fill' : ''}`} ref={ref} onPointerDownCapture={() => setAt(null)} onPointerLeave={e => { if (e.pointerType !== 'touch') setAt(null) }}>
    {view === 'bars' ? <div className="hbars">{list.map((k, i) => <div key={k.id} {...hover(i)}><i style={{ width: `${k.amount / most * 100}%`, background: color(i) }} /><span>{k.name}, {part(k)}</span></div>)}</div>
      : view === 'tiles' ? <div className="tiles" style={{ height: h }}>{plates.map(t => <div key={t.i} style={{ left: `${t.x}%`, top: `${t.y}%`, width: `${t.w}%`, height: `${t.h}%` }} {...hover(t.i)}><span className={list[t.i].id === 'rest' ? 'rest' : t.i < 7 ? `on-s${t.i + 1}` : t.i > 13 && t.i < 21 && light(t.i) ? 'deep' : ''} style={{ background: paint(t.i) }}>{t.w * w > 5200 && t.h * h > 4000 && <><b>{list[t.i].name}</b><small>{part(list[t.i])}</small></>}</span></div>)}</div>
        : <svg width={w} height={h} role="img" aria-label={list.map(k => `${k.name} ${part(k)}`).join(', ')}>{slices.map(({ k, i, a, z, r }) => {
          const n = names.find(t => t.i === i)
          return <g key={k.id} {...hover(i)}><path d={sector(x, y, inner, r, a, z, list.length > 1 ? 3 : 0)} fill={color(i)} opacity={at === null || at === i ? 1 : 0.55} />{n && <>{n.line && <path d={n.line} className="lead" />}<text x={n.x} y={n.y + (two ? -2 : 4)} textAnchor={n.right ? 'start' : 'end'}><tspan className="strong">{n.name}</tspan>{two ? <tspan x={n.x} dy="1.2em">{n.note}</tspan> : ` ${n.note}`}</text></>}</g> })}{view === 'ring' && R > 60 && <text x={x} y={y + 6} textAnchor="middle" className="strong" style={{ fontSize: Math.min(20, R / 6.2) }}>{money(net, cur)}</text>}</svg>}
    {at !== null && list[at] && spot && <div className="tip part-tip" style={{ left: left!, top: spot[1], '--x': `${spot[0] - left!}px` } as CSSProperties}><span>{list[at].name}</span><b className="num">{money(list[at].amount, cur)}</b><small>{(list[at].amount / total * 100).toFixed(1)}% of total</small></div>}
    {at !== null && list[at] && !spot && <div className="tip" style={{ left: '50%' }}><span><i style={{ background: color(at) }} />{list[at].name}<em className="num">{money(list[at].amount, cur)}, {part(list[at])}</em></span></div>}
  </div></>
}

// Smallest difference in the report on changes, in euro cents
const LEAST = 10000
// Figure, chart and tables of a report for the months up to the given one
function content(s: Store, report: Report, span: number, month: string, by: By, until = monthOf(today()), hidden?: Hidden, view = '', focus?: Focus, pair?: { target: string; swapped: boolean }): Content {
  const b = s.budget(), cur = b.currency, now = monthOf(today()), months = span ? monthRange(addMonths(until, 1 - span), until) : monthRange(b.first < now ? b.first : now, now), from = months[0], active = months.filter(m => m >= b.first), tip = (v: number) => money(v, cur)
  // Axes on phones have no currency, which the figures above name already
  const phone = !isWide(), base = { months, tip, axis: (v: number, compact: boolean) => { if (concealed()) return ''; const u = v / 10 ** digits(cur), a = Math.abs(u), t = compact ? (a >= 10000 ? `${+(a / 1000).toFixed(1)}K` : String(+a.toFixed(1))) : plain(Math.abs(Math.round(v)), cur).replace(/\.0+$/, ''); return `${u < 0 ? '-' : ''}${phone ? '' : `${symbol(cur)} `}${t}` } }
  const period = `${monthLabel(from)} to ${monthLabel(months.at(-1)!)}`, flow = incomeVsSpending(b, months), known = (f: (x: typeof flow[0]) => number) => flow.map(x => (x.month < b.first ? null : f(x))), total = (k: 'income' | 'spending') => flow.reduce((n, f) => n + f[k], 0), per = Math.max(1, active.length), plus = (v: number, show = tip) => gain(v, show(v))
  const part = hidden && (hidden.categories.size || hidden.accounts.size) ? { ...b, flows: b.flows.filter(f => !hidden.categories.has(f.categoryId ?? '') && !hidden.accounts.has(f.tx.accountId)) } : b
  // Months with a value and its change, or its distance to the average
  const monthly = (name: string, values: (number | null)[], show: (v: number) => string, mode: 'change' | 'average' | '' = '', average = 0) => <div className={`monthly ${mode ? 'three' : ''}`}><p><span>Month</span><span>{name}</span>{mode && <span>{mode === 'change' ? 'Monthly change' : 'Compared to average'}</span>}</p><ul>{months.map((m, i) => ({ m, v: values[i], p: mode === 'average' ? average : i ? values[i - 1] : null })).filter(x => x.v !== null && x.v !== undefined).reverse().map(({ m, v, p }) => <li key={m}><span>{monthLabel(m)}</span><b className="num">{show(v!)}</b>{mode && <small className={`num ${mode === 'average' || p === null || p === undefined || v === p ? '' : v! < p ? 'red' : 'green'}`}>{p === null || p === undefined ? '' : `${plus(v! - p, show)}${mode === 'change' && p > 0 && v !== p ? ` (${((v! - p) / p * 100).toFixed(1)}%)` : ''}`}</small>}</li>)}</ul></div>
  const signed = (name: string, minus: string, values: (number | null)[]): Series[] => [{ name, color: 'var(--plus)', values: values.map(x => (x && x > 0 ? x : 0)) }, { name: minus, color: 'var(--minus)', values: values.map(x => (x && x < 0 ? x : 0)) }]
  // Circle for the total of a month. A bar with a single part is the total already.
  const whole = (bars: Series[], values: (number | null)[]): Series[] => (bars.length > 1 ? [{ name: 'Total', color: 'var(--ink)', values }] : [])
  // Parts of a report month by month, stacked. A selected part is shown on its own. The circle appears only with refunds or deductions, because without them the height of a bar is the total.
  const timeline = (title: string, own: typeof b, of: (x: typeof b, from: string, to: string) => SpendingRow[], name: (id: string) => string, empty: string, less?: [string, string]): Content => {
    const t = trend(months, (from, to) => of(own, from, to), name, focus?.all, phone ? 6 : 0), only = t.rows.length === 1, tone = (i: number) => (only && focus?.color) || tint(i), sums = months.map((m, i) => (m < b.first ? null : t.series.reduce((n, x) => n + x.values[i], t.other[i])))
    const set: Series[] = [...t.series.map((x, i) => ({ id: only ? undefined : x.id, name: x.name, color: tone(i), values: x.values })), ...(t.rows.length > t.series.length ? [{ id: 'rest', name: 'All others', color: 'var(--other)', values: t.other }] : [])].reverse()
    return { title, views: LIST_VIEWS, view: 'months', label: 'Total', figure: tip(t.total), sub: period, stats: [['Monthly average', tip(Math.round(t.total / per))]], empty: t.rows.length ? '' : empty, chart: t.rows.length ? { ...base, share: true, less, bars: set, lines: set.some(x => x.values.some(v => v! < 0)) ? whole(set, sums) : [] } : undefined,
      focus: id => { const at = t.series.findIndex(x => x.id === id); return id === 'rest' ? { name: 'All others', by, all: true, ids: new Set(t.rows.filter(x => !t.series.some(y => y.id === x.id)).map(x => x.id)) } : { name: t.series[at].name, by, ids: new Set([id]), color: tone(at) } } }
  }
  switch (report) {
    case 'worth': {
      const data = hidden?.accounts.size ? { ...s.data, account: new Map([...s.data.account].filter(([id]) => !hidden.accounts.has(id))) } : s.data, w = netWorth(data, b, s.rates, months).map(x => (x.month < b.first ? null : x)), v = w.map(x => x?.net ?? null), l = w.at(-1) ?? { net: 0, assets: 0, debts: 0 }, start = v.find(x => x !== null) ?? 0, change = l.net - start
      const line = view === 'line'
      return { title: 'Net worth', figure: tip(l.net), sub: '', filters: 'accounts', views: WORTH_VIEWS, view: line ? 'line' : 'columns', stats: [...(l.debts ? [['Assets', tip(l.assets)], ['Debts', tip(-l.debts)]] as [string, string][] : []), ['Change in net worth', `${plus(change)}${start > 0 && change ? ` (${(change / start * 100).toFixed(1)}%)` : ''}`, change < 0 ? 'red' : change ? 'green' : '']], table: monthly('Net worth', v, tip, 'change'),
        chart: line ? { ...base, area: true, lines: [{ name: 'Net worth', color: 'var(--chart)', values: v }] } : { ...base, bare: true, bars: [{ name: 'Net worth', color: 'var(--chart)', values: v }] } }
    }
    case 'flow': {
      const left = total('income') - total('spending')
      return { title: 'Cash flow', figure: plus(left), sub: period, tone: left < 0 ? 'red' : 'green', stats: [['Total inflow', tip(total('income')), '', 'var(--plus)'], ['Total outflow', tip(total('spending')), '', 'var(--minus)'], ['Average inflow', tip(Math.round(total('income') / per))], ['Average outflow', tip(Math.round(total('spending') / per))]], table: monthly('Net', known(f => f.income - f.spending), tip),
        chart: { ...base, bars: [{ name: 'Outflow', color: 'var(--minus)', values: flow.map(f => -f.spending) }, { name: 'Inflow', color: 'var(--plus)', values: flow.map(f => f.income) }], lines: [{ name: 'Net', color: 'var(--ink)', values: known(f => f.income - f.spending) }] } }
    }
    case 'trends': {
      const own = focus ? { ...part, flows: part.flows.filter(f => focus.ids.has(f.categoryId && s.data.category.has(f.categoryId) ? f.categoryId : '')) } : part, level = focus?.by ?? by
      const t = spendingTrend(s.data, own, months, level, focus?.all, phone ? 6 : 0), sums = incomeVsSpending(own, months).map(x => (x.month < b.first ? null : x.spending)), average = Math.round(t.total / per), only = t.rows.length === 1 && level === 'category'
      const tone = (i: number) => (only && focus?.color) || tint(i), ids = (id: string) => (level === 'category' || !id ? [id] : [...s.data.category.values()].filter(x => x.groupId === id).map(x => x.id))
      // The largest part lies on top of the stack, as in the legend
      const set: Series[] = [...t.series.map((x, i) => ({ id: only ? undefined : x.id, name: x.name, color: tone(i), values: x.values })), ...(t.rows.length > t.series.length ? [{ id: 'rest', name: 'All others', color: 'var(--other)', values: t.other }] : [])].reverse()
      return { title: 'Spending trends', label: 'Average monthly spending', figure: tip(average), sub: period, grouping: true, filters: 'all', stats: [['Total spending', tip(t.total)]], list: rows(by === 'group' ? 'Category groups' : 'Categories', t.rows, cur), chart: { ...base, share: true, bars: set, lines: whole(set, sums) },
        focus: id => { const at = t.series.findIndex(x => x.id === id); return id === 'rest' ? { name: 'All others', by: level, all: true, ids: new Set(t.rows.filter(x => !t.series.some(y => y.id === x.id)).flatMap(x => ids(x.id))) } : { name: t.series[at].name, by: 'category', ids: new Set(ids(id)), color: tone(at) } } }
    }
    case 'fixed': {
      const f = costs(s.data, b, s.rates, months), sum = f.fixed + f.subscription, of = (k: Cost) => f.months.map((x, i) => (months[i] < b.first ? null : x[k])), bar = (name: string, i: number, k: Cost): Series => ({ name, color: color(i), values: of(k) }), subs = f.rows.some(r => r.type === 'subscription')
      const lasts = (n: number | null) => (n === null ? 'Not available yet' : n > 600 ? 'More than 50 years' : `${n.toFixed(1)} months`)
      return { title: 'Fixed costs', caption: subs ? 'Fixed and subscriptions, per month' : 'Per month', figure: tip(sum), sub: `${f.share === null ? '' : `${Math.round(f.share * 100)}% of average spending, `}${tip(sum * 12)} per year`, list: f.rows.length ? <CostList rows={f.rows} cur={cur} /> : undefined,
        stats: [['Fixed', tip(f.fixed), '', color(0)], ...(subs ? [['Subscriptions', tip(f.subscription), '', color(1)] as [string, string, string, string]] : []), ['Variable', tip(f.variable), '', color(2)], ['Runway, all spending', lasts(f.length)], ['Runway, fixed costs only', lasts(f.fixedLength)]],
        chart: { ...base, share: true, plain: true, bars: [bar('Fixed', 0, 'fixed'), ...(subs ? [bar('Subscriptions', 1, 'subscription')] : []), bar('Variable', 2, 'variable')], lines: [{ name: 'Total', color: 'var(--ink)', values: f.months.map((x, i) => (months[i] < b.first ? null : x.fixed + x.subscription + x.variable)) }] } }
    }
    case 'changed': {
      const against: Against = view === 'year' ? 'year' : 'average', least = Math.max(1, Math.round(convert(LEAST, 'EUR', cur, today(), s.rates))), r = changes(s.data, b, bills(s.data, b, s.rates), month, against, least), diff = r.now - r.before, n = r.base.length, day = r.running ? ` up to day ${Number(today().slice(8))}` : ''
      return { title: 'What changed', monthly: true, when: monthLabel(month), modes: AGAINST, view: against, flat: true, caption: n ? `${monthLabel(month)}${day}, compared to ${against === 'year' ? monthLabel(r.base[0]) : n === 1 ? 'the month before' : `the average of ${n} months`}` : monthLabel(month), figure: n ? plus(diff) : tip(r.now), tone: !n || !diff ? '' : diff > 0 ? 'red' : 'green', sub: n ? `${tip(r.now)} instead of ${tip(r.before)}` : '',
        empty: !n ? 'No earlier month to compare with.' : r.rows.length ? '' : `No differences of at least ${LEAST / 100} EUR.`, graphic: n && r.rows.length ? () => <Differences result={r} cur={cur} brief /> : undefined, list: n && r.rows.length ? <Differences key={`${month}${against}`} result={r} cur={cur} /> : undefined }
    }
    case 'goals': {
      const g = goals(s.data, b, s.rates), sum = (k: 'saved' | 'amount' | 'pace') => g.reduce((n, x) => n + (k === 'pace' && x.state === 'reached' ? 0 : x[k]), 0)
      return { title: 'Goal progress', timeless: true, flat: true, caption: g.length ? `Set aside for ${g.length} ${g.length === 1 ? 'goal' : 'goals'}` : undefined, figure: tip(sum('saved')), sub: g.length ? `of ${tip(sum('amount'))}, at ${tip(sum('pace'))} per month` : '', empty: g.length ? '' : 'No goal with an amount to reach.',
        graphic: g.length ? () => <Progress list={g} cur={cur} today={today()} brief /> : undefined, list: g.length ? <Progress list={g} cur={cur} today={today()} /> : undefined }
    }
    case 'category': {
      const r = spending(s.data, part, from, months.at(-1)!, by), good = r.filter(x => x.amount > 0), shown = VIEWS.some(v => v[0] === view) ? view : 'radial'
      return { title: 'Spending by category', figure: tip(r.reduce((n, x) => n + x.amount, 0)), sub: from === months.at(-1) ? monthLabel(from) : period, grouping: true, filters: 'all', views: VIEWS, view: shown, when: from === months.at(-1) ? monthLabel(from) : period, flat: shown === 'bars', empty: good.length ? '' : 'No spending in this period.', graphic: good.length ? fill => <Shares rows={good} sum={r.reduce((n, x) => n + x.amount, 0)} view={shown} cur={cur} fill={fill} /> : undefined, list: rows(by === 'group' ? 'Category groups' : 'Categories', r, cur, '', shown === 'tiles' ? tint : color) }
    }
    case 'payee': case 'income': {
      const income = report === 'income', side = income ? 'income' : 'spending', r = byPayee(b, from, until, side)
      if (view === 'months') return timeline(income ? 'Income flow' : 'Spending by payee', focus ? { ...b, flows: b.flows.filter(f => focus.ids.has(f.tx.payee.trim())) } : b, (x, from, to) => byPayee(x, from, to, side), payeeName, 'Nothing recorded in this period.', income ? ['deductions', 'income'] : undefined)
      return { views: LIST_VIEWS, view: 'bars', title: income ? 'Income flow' : 'Spending by payee', figure: tip(r.reduce((n, x) => n + x.amount, 0)), sub: period, tone: income ? 'green' : '', flat: true, empty: r.length ? '' : 'Nothing recorded in this period.', graphic: r.length ? () => horizontal(r) : undefined, list: rows(income ? 'Income sources' : 'Payees', r.slice(0, 40), cur, income ? 'green' : '') }
    }
    case 'tag': {
      if (view === 'months') { const name = comboName(b); return timeline('Spending by tag', focus ? { ...b, flows: b.flows.filter(f => focus.ids.has(comboOf(f.tx))) } : b, (x, from, to) => byCombo(x, from, to, name), name, 'No tagged spending in this period.') }
      const r = byTag(b, from, until)
      return { views: LIST_VIEWS, view: 'bars', title: 'Spending by tag', figure: tip(r.total), sub: period, flat: true, empty: r.rows.length ? '' : 'No tagged spending in this period.', graphic: r.rows.length ? () => horizontal(r.rows) : undefined, list: <TagList rows={r.rows.slice(0, 40)} cur={cur} last={tag => tagged(b, tag, from, until, 6)} /> }
    }
    case 'versus': {
      const f = incomeVsSpending(b, [month])[0], net = f.income - f.spending
      return { title: 'Income vs expense', figure: tip(net), sub: month === now ? `${monthLabel(month)}, in progress` : monthLabel(month), tone: net < 0 ? 'red' : 'green', monthly: true, stats: [['Income', tip(f.income), f.income ? 'green' : ''], ['Expenses', tip(f.spending)], ['Net income', tip(net), net < 0 ? 'red' : 'green'], ['Savings rate', f.income > 0 ? `${Math.round(net / f.income * 100)}%` : 'No income']],
        chart: { ...base, bars: signed('Surplus', 'Shortfall', flow.map(x => x.income - x.spending)) } }
    }
    case 'balances': {
      const h = balanceHistory(s.data, b, s.rates, months)
      return { title: 'Account balances', figure: tip(h.reduce((n, x) => n + (x.values.at(-1) ?? 0), 0)), sub: period, chart: { ...base, lines: h.filter(x => x.values.some(v => v !== null)).slice(0, 8).map((x, i) => ({ name: x.account.name, color: color(i), values: x.values })) }, list: rows('Accounts', h.map(x => ({ id: x.account.id, name: x.account.name, amount: x.values.at(-1) ?? 0 })), cur) }
    }
    case 'savings': {
      const all = savingsRate(s.data, b, months, months.length), end = all.at(-1)!, v = all.map(x => (x.rate === null ? null : Math.round(x.rate * 1000) / 10)), l = v.at(-1) ?? null
      return { title: 'Savings rate', figure: l === null ? 'Not available yet' : `${l > 0 ? '+' : ''}${l}%`, sub: 'Share of income not spent', tone: l === null ? '' : l < 0 ? 'red' : 'green', stats: l === null ? undefined : [[`Income, ${range(end.months)}`, tip(end.income)], ['Spending', tip(end.spent)], ['Saved', plus(end.income - end.spent)]], chart: l === null ? undefined : { ...base, area: true, axis: x => `${+x.toFixed(1)}%`, tip: x => `${x}%`, lines: [{ name: 'Savings rate', color: 'var(--chart)', values: v }] }, table: monthly('Savings rate', v, x => `${+x.toFixed(1)}%`) }
    }
    case 'runway': {
      const all = runway(s.data, b, s.rates, months), l = all.at(-1)!, length = l.length, v = all.map(x => (x.length === null || x.month < b.first ? null : Math.round(x.length * 10) / 10))
      return { title: 'Runway', figure: length === null ? 'Not available yet' : `${length.toFixed(1)} months`, sub: length === null ? 'At least one full month is needed.' : `${tip(l.average)} average spending per month`, stats: length === null ? undefined : [['Money in the accounts', tip(l.cash)], [`Average spending, ${range(l.months)}`, tip(l.average)], ...(months.at(-1) === now ? [['Lasts until', length > 600 ? 'More than 50 years' : monthLabel(monthOf(addDays(today(), Math.floor(length * 30.44))))] as [string, string]] : [])],
        chart: length === null ? undefined : { ...base, area: true, axis: x => String(+x.toFixed(1)), tip: x => `${x.toFixed(1)} months`, lines: [{ name: 'Runway', color: 'var(--chart)', values: v }] } }
    }
    case 'rates': {
      const to = monthEnd(until) < today() ? monthEnd(until) : today(), since = !span || view === 'custom' ? `${from}-01` : monthsAgo(to, span), base = pair?.target ?? cur, codes = shownCurrencies(s.data, base)
      return { title: 'Currency rates', figure: '', sub: `${dateLabel(since)} to ${dateLabel(to)}`, flat: true, empty: codes.length ? '' : 'No other currency selected.', graphic: codes.length ? () => <CurrencyRates codes={codes} base={base} from={since} to={to} brief /> : undefined, list: codes.length ? <CurrencyRates codes={codes} base={base} from={since} to={to} swapped={pair?.swapped} /> : undefined }
    }
    case 'age': {
      const last = monthEnd(until) < today() ? monthEnd(until) : today(), ages = ageOfMoney(b, [...months.map(monthEnd), monthsAgo(last, 3)]).map(x => x.days), v = ages.slice(0, -1), d = v.at(-1)!, before = ages.at(-1)!, diff = d === null || before === null ? 0 : d - before
      return { title: 'Money age', badge: diff ? [`${diff > 0 ? '+' : ''}${diff} ${Math.abs(diff) === 1 ? 'day' : 'days'}`, diff > 0 ? 'green' : 'red', 'vs 3 months ago'] : undefined, figure: d === null ? 'Not available yet' : `${d} days`, sub: d === null ? 'Ten outflows are needed.' : 'Time between receiving and spending money', chart: d === null ? undefined : { ...base, area: true, axis: x => String(Math.round(x)), tip: x => `${x} days`, lines: [{ name: 'Money age', color: 'var(--chart)', values: v }] }, table: monthly('Money age', v, x => `${x} days`) }
    }
  }
}

// In the first week of a month there is little to compare, so the report on changes opens with the month before
const opening = (r: Report) => (r === 'changed' && Number(today().slice(8)) < 8 ? addMonths(monthOf(today()), -1) : monthOf(today()))
const GROUPING: [By, string][] = [['group', 'Groups'], ['category', 'Categories']], SPANS = [6, 12, 24], RATE_SPANS = [1, 3, 6, 12, 24, 60], CUSTOM = -1, spanLabel = (n: number) => (n === 1 ? '1 month' : n === 60 ? '5 years' : `${n} months`)
// Start and end month of a custom period. A start after the end moves the end along, and the other way around.
function CustomPeriod({ from, to, first, onChange }: { from: string; to: string; first: string; onChange: (v: { from: string; to: string }) => void }) {
  const all = monthRange(first, monthOf(today())).reverse(), field = (label: string, value: string, set: (v: string) => void) => <select aria-label={label} value={value} onChange={e => set(e.target.value)}>{all.map(m => <option key={m} value={m}>{short(m)}</option>)}</select>
  return <div className="range custom">{field('First month', from, v => onChange({ from: v, to: v > to ? v : to }))}<span>-</span>{field('Last month', to, v => onChange({ from: v < from ? v : from, to: v }))}</div>
}
const Views = ({ views, value, onChange }: { views: [string, string, string][]; value?: string; onChange: (v: string) => void }) => <div className="views" role="group" aria-label="View">{views.map(([v, label, icon]) => <button type="button" key={v} aria-pressed={v === value} aria-label={label} title={label} onClick={() => onChange(v)}><Icon name={icon} /></button>)}</div>
// Closes a list when the pointer or Escape is used outside of it
function useOutside(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => { if (!open) return; const off = (e: Event) => { if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) close() }; document.addEventListener('pointerdown', off); document.addEventListener('keydown', off); return () => { document.removeEventListener('pointerdown', off); document.removeEventListener('keydown', off) } }, [open])
  return ref
}
// List of checkboxes for the parts of a report. A group switches everything in it.
function Filter({ name, parts, hidden, onChange }: { name: string; parts: { name: string; items: { id: string; name: string }[] }[]; hidden: Set<string>; onChange: (v: Set<string>) => void }) {
  const [open, setOpen] = useState(false), ref = useOutside(open, () => setOpen(false)), all = parts.flatMap(p => p.items), shown = all.filter(i => !hidden.has(i.id)).length
  const flip = (ids: string[]) => { const n = new Set(hidden), off = ids.every(i => n.has(i)); for (const i of ids) if (off) n.delete(i); else n.add(i); onChange(n) }
  const line = (key: string, label: string, ids: string[], head = false) => { const on = ids.filter(i => !hidden.has(i)).length; return <li key={key}><label className={head ? 'head' : ''}><input type="checkbox" checked={on === ids.length} ref={e => { if (e) e.indeterminate = on > 0 && on < ids.length }} onChange={() => flip(ids)} />{label}</label></li> }
  return <div className="picker filter" ref={ref}><button className="pick" aria-haspopup="true" aria-expanded={open} onClick={() => setOpen(!open)}><b>{shown === all.length ? `All ${name}` : `${shown} of ${all.length} ${name}`}</b><Icon name="updown" /></button>
    {open && <ul aria-label={name}><li className="both"><button onClick={() => onChange(new Set())}>All</button><button onClick={() => onChange(new Set(all.map(i => i.id)))}>None</button></li>{parts.filter(p => p.items.length).map(p => [p.name && line(`g-${p.name}`, p.name, p.items.map(i => i.id), true), ...p.items.map(i => line(i.id, i.name, [i.id]))])}</ul>}</div>
}

// Last report and the options of the reports. They are kept on the device, apart for each budget and for wide and narrow screens.
type Scope = 'other' | 'category' | 'rates'
type Range = { from: string; to: string }
interface Options { views: Record<string, string>; spans: Record<Scope, number>; custom: Record<Scope, Range>; by: By; hidden: Hidden }
type Kept = Partial<Omit<Options, 'hidden'>> & { report?: string; hidden?: { categories: string[]; accounts: string[] } }
const START_VIEWS: Record<string, string> = { category: 'radial', worth: 'columns', changed: 'average' }
const shelf = {
  read: (key: string): Kept => { let t: string | null | undefined; try { t = localStorage.getItem(key) } catch { t = spare.get(key) } try { const v = JSON.parse(t ?? '{}'); return v && typeof v === 'object' ? v : {} } catch { return {} } },
  write: (key: string, v: Kept) => { const t = JSON.stringify({ ...shelf.read(key), ...v }); try { localStorage.setItem(key, t) } catch { spare.set(key, t) } },
}
const restore = (k: Kept): Options => { const now = monthOf(today()), r = { from: now, to: now }; return { views: { ...START_VIEWS, ...k.views }, spans: { other: 12, category: 1, rates: 12, ...k.spans }, custom: { other: r, category: r, rates: r, ...k.custom }, by: k.by ?? 'group', hidden: { categories: new Set(k.hidden?.categories), accounts: new Set(k.hidden?.accounts) } } }
const scopeOf = (r: string): Scope => (r === 'category' || r === 'rates' ? r : 'other')

// On phones the dashboard is the first view and part of the list. Wide screens have an own page for it (board), and the reports open with the last one.
export function Reports({ board, onBoard, onBudget }: { board: boolean; onBoard: (on: boolean) => void; onBudget: () => void }) {
  const s = useStore(), wide = useWide(), key = `budget-reports-${wide ? 'wide' : 'phone'}-${useServices()?.backend.id ?? 'preview'}`, now = monthOf(today()), cur = s.budget().currency, [target, setTarget] = useState(''), goal = target || cur, [swapped, setSwapped] = useState(false)
  const [report, setReport] = useState<Report | 'dashboard'>(() => { const last = shelf.read(key).report; return !wide || board ? 'dashboard' : last && last in REPORTS ? last as Report : 'worth' }), picked = report === 'dashboard' ? 'trends' : report, [open, setOpen] = useState(false)
  const [set, setOptions] = useState(() => restore(shelf.read(key))), { by, hidden } = set, view = set.views[picked] ?? '', scope = scopeOf(report), choice = set.spans[scope]
  const [single, setSingle] = useState(now), [month, setMonth] = useState(() => (report === 'dashboard' ? now : opening(report))), [edit, setEdit] = useState(false), [add, setAdd] = useState(false), list = useOutside(open, () => setOpen(false)), [path, setPath] = useState<Focus[]>([])
  // Options chosen in a report stay. Those of a widget only apply to the report that it opens.
  const stick = (p: Partial<Options>) => { setOptions({ ...set, ...p }); const { hidden: h, ...rest } = p; shelf.write(key, { ...rest, ...(h ? { hidden: { categories: [...h.categories], accounts: [...h.accounts] } } : {}) }) }
  const setView = (v: string) => stick({ views: { ...set.views, [picked]: v } })
  // The arrows move single months only. Longer periods end with the current month or have a chosen start and end.
  const first = report === 'rates' ? addMonths(now, -240) : s.budget().first < now ? s.budget().first : now, own = set.custom[scope], until = choice === CUSTOM ? own.to : choice === 1 && scope !== 'rates' ? single : now, span = choice === CUSTOM ? monthRange(own.from, own.to).length : choice
  const choose = (n: number) => { const start = span ? addMonths(until, 1 - span) : first; stick({ spans: { ...set.spans, [scope]: n }, ...(n === CUSTOM ? { custom: { ...set.custom, [scope]: { from: start < first ? first : start, to: until < first ? first : until } } } : {}) }); setSingle(now) }
  const show = (r: Report | 'dashboard') => { setReport(r); setOptions(restore(shelf.read(key))); setTarget(''); setSwapped(false); setPath([]); setOpen(false); setEdit(false); setSingle(now); if (r !== 'dashboard') { setMonth(opening(r)); shelf.write(key, { report: r }) } }, [name, icon] = report === 'dashboard' ? DASHBOARD : REPORTS[report], c = report === 'dashboard' ? null : content(s, report, span, month, by, until, hidden, report === 'rates' && choice === CUSTOM ? 'custom' : view, path.at(-1), { target: goal, swapped })
  const openWidget = (r: Report, w: Widget) => {
    const t = periodOf(w), k = scopeOf(r), o = restore(shelf.read(key))
    show(r); setOptions({ ...o, by: w.by ?? 'group', views: { ...o.views, [r]: w.view ?? START_VIEWS[r] ?? '' }, spans: { ...o.spans, [k]: t.to ? CUSTOM : t.span }, custom: t.to ? { ...o.custom, [k]: { from: t.span ? addMonths(t.to, 1 - t.span) : first, to: t.to } } : o.custom }); if (t.to) setMonth(t.to); toTop()
  }
  useEffect(() => onBoard(report === 'dashboard'), [report])
  const groups = useMemo(() => [...live(s.data.group).sort(bySort).map(g => ({ name: g.name, items: live(s.data.category).filter(x => x.groupId === g.id).sort(bySort) })), { name: '', items: [{ id: '', name: 'Without category' }] }], [s.version]), accounts = live(s.data.account).filter(a => c?.filters !== 'all' || a.kind !== 'tracking').sort(bySort)
  const pick = (r: Report | 'dashboard') => { show(r); toTop() }, sheet = useRef<HTMLElement>(null), ui = useUi(), [, redraw] = useState(0)
  const inUse = report === 'rates' ? usedCurrencies(s.data) : [], used = inUse.filter(x => x !== goal), others = Object.keys(CURRENCIES).filter(x => !inUse.includes(x)), item = (id: string) => ({ id, name: `${id}, ${CURRENCIES[id]}` })
  return (
    <main className="reports">
      <div className="toolbar">{wide && report === 'dashboard' ? <h1 className="title">{name}</h1> : <div className="picker" ref={list}><button className="pick" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name={icon} /><b>{name}</b><Icon name="updown" /></button>
        {open && <ul role="listbox" aria-label="Report">{([...(wide ? [] : [['dashboard', DASHBOARD]]), ...Object.entries(REPORTS)] as [Report | 'dashboard', readonly [string, string]][]).map(([r, [label, i]]) => <li key={r} role="option" aria-selected={r === report}><button onClick={() => pick(r)}><Icon name={i} />{label}</button></li>)}</ul>}</div>}
        {c && !c.monthly && !c.timeless && choice === 1 && report !== 'rates' && <div className="range"><button aria-label="Earlier month" onClick={() => setSingle(addMonths(single, -1))}><Icon name="left" /></button><span>{short(single)}</span><button aria-label="Later month" disabled={single >= now} onClick={() => setSingle(addMonths(single, 1))}><Icon name="right" /></button></div>}
        {c && !c.timeless ? !c.monthly || c.chart ? <select id="span" className="tool-select" aria-label="Period" value={choice} onChange={e => choose(Number(e.target.value))}>{report === 'category' && <option value={1}>1 month</option>}{(report === 'rates' ? RATE_SPANS : SPANS).map(n => <option key={n} value={n}>{spanLabel(n)}</option>)}<option value={0}>All dates</option><option value={CUSTOM}>Custom</option></select> : null
          : null}
        {c && !c.timeless && (!c.monthly || c.chart) && choice === CUSTOM && <CustomPeriod {...own} first={first} onChange={v => stick({ custom: { ...set.custom, [scope]: v } })} />}
        {report === 'rates' && <><Filter name="currencies" parts={[{ name: 'In this budget', items: used.map(item) }, { name: 'Others', items: others.filter(x => x !== goal).map(item) }]} hidden={new Set(Object.keys(CURRENCIES).filter(x => !shownCurrencies(s.data, goal).includes(x)))} onChange={h => { const old = selection(); keepSelection({ add: others.filter(x => (x === goal ? old.add.includes(x) : !h.has(x))), hide: inUse.filter(x => (x === goal ? old.hide.includes(x) : h.has(x))) }); redraw(n => n + 1) }} />
          <span className="pair"><select className="tool-select" aria-label="Target currency" value={goal} onChange={e => setTarget(e.target.value)}>{[[cur], inUse.filter(x => x !== cur), others.filter(x => x !== cur)].filter(l => l.length).map((l, i) => <optgroup key={i} label={['Budget currency', 'In this budget', 'Others'][i]}>{l.map(x => <option key={x} value={x}>{swapped ? 'from' : 'in'} {x}</option>)}</optgroup>)}</select><button className={`tool ${swapped ? 'on' : ''}`} aria-label="Swap currencies" title="Swap currencies" aria-pressed={swapped} onClick={() => setSwapped(!swapped)}><Icon name="swap" /></button></span></>}
        {report === 'dashboard' && <span className="tools"><button className="tool text" onClick={() => setAdd(true)}><Icon name="plus" />Add widget</button><button className={`tool text ${edit ? 'on' : ''}`} onClick={() => setEdit(!edit)}><Icon name={edit ? 'check' : 'gear'} />{edit ? 'Done' : 'Edit'}</button></span>}
        {c?.filters === 'all' && <Filter name="categories" parts={groups} hidden={hidden.categories} onChange={categories => stick({ hidden: { ...hidden, categories } })} />}{c?.filters && <Filter name="accounts" parts={[{ name: '', items: accounts }]} hidden={hidden.accounts} onChange={v => stick({ hidden: { ...hidden, accounts: v } })} />}</div>
      {report === 'dashboard' && <Snapshot onBudget={onBudget} onReport={pick} />}
      {!c ? <Dashboard edit={edit} adding={add} closeAdd={() => setAdd(false)} onOpen={openWidget} /> : <>
        <section ref={sheet} className={`report ${c.flat ? 'flat' : ''}`}><div>
          <div className="report-title">{path.length && c.focus ? <h2 className="crumbs"><button onClick={() => setPath([])}>{c.title}</button>{path.map((f, i) => <span key={i}><Icon name="right" />{i < path.length - 1 ? <button onClick={() => setPath(path.slice(0, i + 1))}>{f.name}</button> : f.name}</span>)}</h2> : <h2>{c.title}</h2>}{c.grouping && !(path.length && c.focus) && <Segments label="Group by" value={by} onChange={v => stick({ by: v })} options={GROUPING} />}{c.modes && <Segments label="Compare with" value={c.view ?? ''} onChange={v => setView(v)} options={c.modes} />}{c.views && <Views views={c.views} value={c.view} onChange={v => setView(v)} />}{wide && !c.empty && <button className="icon-button picture" aria-label="Save as image" title="Save as SVG image" onClick={() => savePicture(sheet.current!, `${c.title.toLowerCase().replace(/\W+/g, '-')}-${c.monthly ? month : until}`).catch(e => ui.toast(`The image could not be saved. ${(e as Error).message}`))}><Icon name="save" /></button>}</div>{c.caption && <p className="sub">{c.caption}</p>}{c.label ? <div className="headline"><div><p className="sub">{c.label}</p><p className="figure num">{c.figure}</p></div>{c.stats?.map(([k, v]) => <div key={k}><p className="sub">{k}</p><p className="figure num">{v}</p></div>)}</div> : c.figure && <p className={`figure num ${c.tone ?? ''}`}>{c.figure}</p>}{(!c.chart || c.caption) && report !== 'runway' && <p className="sub">{c.sub}</p>}
          {c.badge && <p className="sub"><em className={`badge-text ${c.badge[1]}`}>{c.badge[0]}</em> {c.badge[2]}</p>}
          {c.monthly && <div className="stepper"><button className="icon-button" aria-label="Previous month" onClick={() => setMonth(addMonths(month, -1))}><Icon name="left" /></button><b>{monthLabel(month)}</b><button className="icon-button" aria-label="Next month" disabled={month >= now} onClick={() => setMonth(addMonths(month, 1))}><Icon name="right" /></button></div>}
          {c.stats && !c.label && <div className={`figures ${c.caption ? 'even' : ''}`}>{c.stats.map(([k, v, t, mark]) => <div key={k}><small>{mark && <i style={{ background: mark }} />}{k}</small><b className={`num ${t ?? ''}`}>{v}</b></div>)}</div>}{c.empty && <p className="empty">{c.empty}</p>}{c.flat ? c.list : c.graphic?.(false)}{c.chart && <Chart {...c.chart} onPick={c.focus && (id => setPath([...path, c.focus!(id)]))} />}</div></section>
        <div className="report-tables">{c.table && <section className="report">{c.table}</section>}{c.list && !c.focus && !c.flat && report !== 'balances' && report !== 'category' && <section className="report">{c.list}</section>}</div></>}
    </main>
  )
}

// Open problems and three figures at the top of the dashboard
function Snapshot({ onBudget, onReport }: { onBudget: () => void; onReport: (r: Report) => void }) {
  const s = useStore(), b = s.budget(), cur = b.currency, now = monthOf(today()), last = addMonths(now, -1), m = b.months.get(now), ready = m?.ready ?? 0, over = m ? [...m.cats.values()].filter(c => c.available < 0).length : 0
  const spent = (month: string, day: string) => b.flows.filter(f => f.month === month && f.date.slice(8) <= day && f.categoryId !== INCOME).reduce((n, f) => n - f.amount, 0), out = spent(now, '31'), then = spent(last, today().slice(8)), [w0, w1] = netWorth(s.data, b, s.rates, [last, now])
  // good tells whether an increase is desirable
  const change = (v: number, old: number, good: boolean, text: string) => old > 0 && v !== old ? <p><em className={v > old === good ? 'green' : 'red'}>{v > old ? '\u2197' : '\u2198'} {Math.abs((v - old) / old * 100).toFixed(1)}%</em> {v > old ? '+' : ''}{money(v - old, cur)} {text}</p> : <p>{'\u00a0'}</p>
  return <>
    {(ready < 0 || over > 0) && <div className="problems">{ready < 0 && <button onClick={onBudget}>{money(-ready, cur)} more budgeted than available<Icon name="right" /></button>}{over > 0 && <button onClick={onBudget}>{over} {over === 1 ? 'category' : 'categories'} overspent<Icon name="right" /></button>}</div>}
    <section className="snapshot" aria-label="Snapshot"><button onClick={onBudget}><small>Ready to budget</small><b className={`num ${ready < 0 ? 'red' : ready > 0 ? 'green' : ''}`}>{money(ready, cur)}</b><p>{monthLabel(now)}</p></button><button onClick={() => onReport('category')}><small>Spent this month</small><b className="num">{money(out, cur)}</b>{change(out, then, false, 'vs this point last month')}</button><button onClick={() => onReport('worth')}><small>Net worth</small><b className="num">{money(w1.net, cur)}</b>{change(w1.net, w0.net, true, 'vs last month')}</button></section></>
}

const DASHBOARD = ['Dashboard', 'overview'] as const
const THIRD = 4 / 3, START: Omit<Widget, 'id'>[] = [
  { report: 'category', part: 'chart', w: THIRD, h: 4, span: 12, view: 'ring' }, { report: 'runway', part: 'chart', w: THIRD, h: 4, span: 12 }, { report: 'age', part: 'chart', w: THIRD, h: 4, span: 12 },
  { report: 'trends', part: 'chart', w: 2, h: 4, span: 12 }, { report: 'worth', part: 'chart', w: 2, h: 4, span: 12 }, { report: 'flow', part: 'chart', w: 2, h: 3, span: 12 }, { report: 'payee', part: 'list', w: 1, h: 3, span: 12 }, { report: 'savings', part: 'chart', w: 1, h: 3, span: 12 },
]
// Widths as quarters of the grid
const WIDTHS: [number, string][] = [[1, '1/4'], [THIRD, '1/3'], [2, '1/2'], [2 * THIRD, '2/3'], [3, '3/4'], [4, 'Full']], step = (w: number) => WIDTHS.reduce((n, x, i) => (Math.abs(x[0] - w) < Math.abs(WIDTHS[n][0] - w) ? i : n), 0)
const PARTS: [Widget['part'], string][] = [['figure', 'Figure'], ['chart', 'Chart'], ['list', 'List']]
// A figure in a widget of more than one row leaves room for the chart, so the chart is shown as well
const partOf = (w: { part: Widget['part']; h: number }, c: Content) => (!c.figure || (w.part === 'figure' && w.h > 1 && (c.chart || c.graphic)) ? 'chart' : w.part)
const SIZES = { figure: { w: 1, h: 1 }, chart: { w: 2, h: 3 }, list: { w: 1, h: 3 } }, MAX_H = 6, within = (v: number, max: number) => Math.min(max, Math.max(1, v))
const START_LIST: Widget[] = START.map((w, i) => ({ ...w, id: `start-${i}` })), spare = new Map<string, string>()
// Every device has its own layout per budget. Without one, the layout from the time when all devices shared it applies.
const layout = {
  read: (key: string): Widget[] | null => { let t: string | null | undefined; try { t = localStorage.getItem(key) } catch { t = spare.get(key) } try { const l = JSON.parse(t ?? 'null'); return Array.isArray(l) ? l : null } catch { return null } },
  write: (key: string, l: Widget[] | null) => { const t = JSON.stringify(l); try { localStorage.setItem(key, t) } catch { spare.set(key, t) } },
}
// Unknown entries can come from another version
const saved = (s: Store, key: string): Widget[] => (layout.read(key) ?? s.data.settings.get('main')?.dashboard ?? START_LIST).filter(w => w.report in REPORTS)

// Period of a widget. Spending by category starts with one month.
const periodOf = (w: Omit<Widget, 'id'>): { span: number; to?: string } => w.period ?? { span: w.report === 'category' ? 1 : w.span }
const drawn = (s: Store, w: Omit<Widget, 'id'>) => { const r = w.report as Report, t = periodOf(w); return { r, t, c: content(s, r, t.span, t.to ?? opening(r), w.by ?? 'group', t.to, undefined, r === 'rates' && t.to ? 'custom' : w.view) } }
const hasPeriod = (c: Content) => (!c.monthly || !!c.chart) && !c.timeless

// Report parts in a grid. In edit mode they are dragged to a new place and resized at the corner, and a period can be set for all of them.
function Dashboard({ edit, adding, closeAdd, onOpen }: { edit: boolean; adding: boolean; closeAdd: () => void; onOpen: (r: Report, w: Widget) => void }) {
  const s = useStore(), ui = useUi(), key = `budget-dashboard-${useServices()?.backend.id ?? 'preview'}`, [, redraw] = useState(0), grid = useRef<HTMLDivElement>(null), [draft, setDraft] = useState<Widget[] | null>(null), [held, setHeld] = useState(''), [options, setOptions] = useState<string | null>(null), list = draft ?? saved(s, key), chosen = list.find(w => w.id === options), now = monthOf(today())
  const save = (l: Widget[]) => { const before = layout.read(key), put = (x: Widget[] | null) => { layout.write(key, x); redraw(n => n + 1) }; setDraft(null); put(l); return () => put(before) }, change = (id: string, p: Partial<Widget>) => save(saved(s, key).map(w => (w.id === id ? { ...w, ...p } : w)))
  const parts = list.map(w => ({ w, ...drawn(s, w) })), timed = parts.filter(x => hasPeriod(x.c)), at = timed[0]?.t ?? { span: 12 }, same = timed.every(x => x.t.span === at.span && x.t.to === at.to), common = !same ? '' : at.to ? CUSTOM : at.span, first = s.budget().first < now ? s.budget().first : now
  const setAll = (period: Widget['period']) => save(saved(s, key).map(w => ({ ...w, period }))), choose = (n: number) => { const to = at.to ?? now, from = at.span ? addMonths(to, 1 - at.span) : first, start = from < first ? first : from; setAll(n === CUSTOM ? { span: monthRange(start, to).length, to } : { span: n }) }
  const shift = (id: string, by: number) => { const l = [...saved(s, key)], i = l.findIndex(w => w.id === id), to = i + by; if (to < 0 || to >= l.length) return; l.splice(to, 0, ...l.splice(i, 1)); save(l) }
  // Follows the pointer until it is released, then stores the result once
  const follow = (e: ReactPointerEvent, id: string, step: (x: number, y: number, l: Widget[]) => Widget[]) => {
    e.preventDefault()
    let l = saved(s, key), moved = false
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
      const phone = cols.length < 12, columns = (x - r.left + gap) / (cols[0] + gap), h = within(Math.round((y - r.top + gap) / (row + gap)), MAX_H), old = l.find(q => q.id === id)!
      // On phones two columns are the full width, wider settings for the desktop are kept
      const width = !phone ? WIDTHS[step(columns / 3)][0] : (columns > 1.5) === old.w > 1 ? old.w : columns > 1.5 ? 2 : 1
      return width === old.w && h === old.h ? l : l.map(q => (q.id === id ? { ...q, w: width, h } : q))
    })
  }
  return (
    <>
      {edit && list.length > 0 && <div className="dash-period"><label><span>Period of all widgets</span><select id="dash-span" className="tool-select" value={common} onChange={e => choose(Number(e.target.value))}>{common === '' && <option value="" disabled>Different periods</option>}{SPANS.map(n => <option key={n} value={n}>{spanLabel(n)}</option>)}<option value={0}>All dates</option><option value={CUSTOM}>Custom</option></select></label>
        {common === CUSTOM && <CustomPeriod from={at.span ? addMonths(at.to!, 1 - at.span) : first} to={at.to!} first={first} onChange={v => setAll({ span: monthRange(v.from, v.to).length, to: v.to })} />}</div>}
      <div className={`dash ${edit ? 'edit' : ''}`} ref={grid}>{parts.map(({ w, r, c }) => {
        const part = partOf(w, c)
        return <section key={w.id} data-id={w.id} className={`widget ${w.w > 1 ? 'broad' : ''} ${w.id === held ? 'held' : ''}`} style={{ gridRowEnd: `span ${w.h}`, '--span': Math.round(WIDTHS[step(w.w)][0] * 3) } as CSSProperties}>
          <header><button className="widget-title" onClick={() => edit ? setOptions(w.id) : onOpen(r, w)}>{c.title}</button><button className="icon-button" aria-label={`Options for ${c.title}`} onClick={() => setOptions(w.id)}><Icon name="dots" /></button></header>
          {part !== 'list' && c.figure && !(part === 'chart' && c.view === 'ring' && w.h > 3) && <p className={`figure num ${c.tone ?? ''}`}>{c.figure}{part === 'chart' && (c.label ?? c.when) && <small>{c.label ?? c.when}</small>}</p>}{part === 'chart' && (!c.figure || (c.view === 'ring' && w.h > 3)) && c.sub && <p className="sub">{c.sub}</p>}{part === 'chart' && c.badge && <p className="sub"><em className={`badge-text ${c.badge[1]}`}>{c.badge[0]}</em> {c.badge[2]}</p>}{part === 'figure' && (c.label ?? c.caption ?? c.sub) && <p className="sub">{c.label ?? c.caption ?? c.sub}</p>}
          {part === 'chart' && <div className="widget-body">{c.empty && <p className="empty">{c.empty}</p>}{c.graphic?.(true) || (c.chart && <Chart {...c.chart} fill />)}</div>}
          {part === 'list' && <div className="widget-body scroll">{c.empty && <p className="empty">{c.empty}</p>}{c.list ?? c.table}</div>}
          {edit && <><i className="widget-drag" aria-hidden="true" onPointerDown={e => drag(e, w.id)} /><i className="widget-size" aria-hidden="true" onPointerDown={e => resize(e, w.id)} /></>}
        </section> })}</div>
      {!list.length && <p className="empty">No widgets.</p>}
      {edit && <button className="plain center" onClick={() => ui.toast('Standard dashboard restored', save(START_LIST))}>Restore standard dashboard</button>}
      {adding && <WidgetSheet onClose={closeAdd} onAdd={w => { save([...saved(s, key), { ...w, id: newId() }]); closeAdd() }} />}
      {chosen && <WidgetSheet widget={chosen} onClose={() => setOptions(null)} onChange={p => change(chosen.id, p)} onShift={n => shift(chosen.id, n)} onRemove={() => { setOptions(null); ui.toast('Widget removed', save(saved(s, key).filter(w => w.id !== chosen.id)), 'deleted') }} />}
    </>
  )
}

// Contents and size of a widget. Changes of an existing widget apply at once.
function WidgetSheet({ widget, onClose, onAdd, onChange, onShift, onRemove }: { widget?: Widget; onClose: () => void; onAdd?: (w: Omit<Widget, 'id'>) => void; onChange?: (p: Partial<Widget>) => void; onShift?: (by: number) => void; onRemove?: () => void }) {
  const s = useStore(), [fresh, setFresh] = useState<Omit<Widget, 'id'>>({ report: 'worth', part: 'chart', w: 2, h: 3, span: 12 }), w = widget ?? fresh, set = (p: Partial<Widget>) => (onChange ? onChange(p) : setFresh({ ...fresh, ...p })), { t, c } = drawn(s, w)
  const size = (label: string, value: number, max: number, to: (n: number) => void, text = String(value)) => <div className="count"><span>{label}</span><button className="icon-button" aria-label={`Reduce ${label.toLowerCase()}`} disabled={value <= 1} onClick={() => to(value - 1)}><Icon name="minus" /></button><b>{text}</b><button className="icon-button" aria-label={`Increase ${label.toLowerCase()}`} disabled={value >= max} onClick={() => to(value + 1)}><Icon name="plus" /></button></div>
  return (
    <Sheet title={widget ? 'Widget' : 'Add widget'} onClose={onClose} foot={onAdd && <button className="primary" onClick={() => onAdd(fresh)}>Add to dashboard</button>}>
      <Field label="Report"><select id="widget-report" value={w.report} onChange={e => set({ report: e.target.value, view: undefined })}>{(Object.keys(REPORTS) as Report[]).map(r => <option key={r} value={r}>{REPORTS[r][0]}</option>)}</select></Field>
      <div className="field"><span>Content</span><Segments label="Content" value={partOf(w, c)} onChange={part => set({ part, ...SIZES[part] })} options={PARTS} /></div>
      {hasPeriod(c) && <div className="field"><span>Period</span><Segments label="Period" value={t.to ? 'custom' : String(t.span)} onChange={v => v !== 'custom' && set({ period: { span: Number(v) } })} options={[...(w.report === 'category' ? [['1', '1 month'] as [string, string]] : []), ...SPANS.map(n => [String(n), `${n} months`] as [string, string]), ['0', 'All'], ...(t.to ? [['custom', `${short(addMonths(t.to, 1 - t.span))} - ${short(t.to)}`] as [string, string]] : [])]} /></div>}
      {c.grouping && <div className="field"><span>Group by</span><Segments label="Group by" value={w.by ?? 'group'} onChange={by => set({ by })} options={GROUPING} /></div>}
      {c.modes && <div className="field"><span>Compare with</span><Segments label="Compare with" value={c.view ?? ''} onChange={view => set({ view })} options={c.modes} /></div>}
      {c.views && partOf(w, c) === 'chart' && <div className="field"><span>View</span><Views views={c.views} value={c.view} onChange={view => set({ view })} /></div>}
      <div className="counts">{size('Width', step(w.w) + 1, WIDTHS.length, n => set({ w: WIDTHS[n - 1][0] }), WIDTHS[step(w.w)][1])}{size('Height', w.h, MAX_H, n => set({ h: n }))}</div>
      {onShift && <div className="counts"><button className="tool text" onClick={() => onShift(-1)}><Icon name="left" />Earlier</button><button className="tool text" onClick={() => onShift(1)}>Later<Icon name="right" /></button></div>}
      {onRemove && <button className="danger" onClick={onRemove}>Remove widget</button>}
    </Sheet>
  )
}
