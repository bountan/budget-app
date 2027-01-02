// Report on currency rates: one line per currency in the budget currency, with the daily ECB rates of the selected period.
import { CSSProperties, PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from 'react'
import { usedCurrencies } from '../core/currency'
import { MONTHS, addDays, dateLabel, dayNumber } from '../core/dates'
import { RateSeries, Rates } from '../core/fx'
import { CURRENCIES, symbol } from '../core/money'
import { Data } from '../core/types'
import { fetchRates } from '../data/rates'
import { useAway, useGlide } from './glide'
import { useServices, useStore } from './kit'
import { scale } from './scale'

// The selection is kept per device. Without one, all currencies of the budget are shown.
const KEY = 'budget-rates'
export interface Selection { add: string[]; hide: string[] }
export const selection = (): Selection => { try { const v = JSON.parse(localStorage.getItem(KEY) ?? ''); if (Array.isArray(v?.add) && Array.isArray(v?.hide)) return v } catch { /* Nothing stored */ } return { add: [], hide: [] } }
export const keepSelection = (v: Selection) => { try { localStorage.setItem(KEY, JSON.stringify(v)) } catch { /* The choice then lasts until the next one */ } }
export const shownCurrencies = (data: Data, base: string) => { const { add, hide } = selection(), used = usedCurrencies(data).filter(c => c !== base); return [...used.filter(c => !hide.includes(c)), ...add.filter(c => c !== base && c in CURRENCIES && !used.includes(c))] }

// Loaded rates stay in memory for an hour and are not stored on the device
const loaded = new Map<string, { at: number; series: Promise<RateSeries> }>()
function load(codes: string[], from: string, to: string) {
  // Weekly rates are enough for the middle of long periods
  const weekly = dayNumber(to) - dayNumber(from) > 800, key = [codes.join(), from, to].join('|'), old = loaded.get(key)
  if (old && Date.now() - old.at < 3600000) return old.series
  const part = (a: string, z: string, group?: 'week') => fetchRates(codes, a, z, undefined, group), first = addDays(from, 9), last = addDays(to, -14)
  // Weekly rates are averages, so the first and last days come as daily rates and the change stays exact
  const series = weekly ? Promise.all([part(addDays(from, -10), first), part(addDays(from, 7), last, 'week'), part(last, to)]).then(([a, b, z]) => Object.fromEntries(codes.map(c => [c, { ...Object.fromEntries(Object.entries(b[c] ?? {}).filter(([d]) => d > first && d < last)), ...a[c], ...z[c] }]))) : part(addDays(from, -10), to)
  loaded.set(key, { at: Date.now(), series }); series.catch(() => loaded.delete(key))
  return series
}
function useSeries(codes: string[], from: string, to: string) {
  const s = useStore(), online = !!useServices(), [state, set] = useState<{ key: string; series?: RateSeries; error?: string }>({ key: '' }), need = codes.filter(c => c !== 'EUR').sort(), key = [need.join(), from, to].join('|')
  useEffect(() => {
    if (!online || !need.length) return
    let on = true
    load(need, from, to).then(series => on && set({ key, series }), e => on && set({ key, error: e instanceof Error && navigator.onLine ? e.message : 'The device is offline.' }))
    return () => { on = false }
  }, [key, online])
  // Rates stored for the budget stand in when nothing could be loaded
  const now = state.key === key ? state : null
  return { series: now?.series ?? (!online || now?.error ? s.rates.series : null), error: now?.error }
}

interface Line { code: string; unit: number; points: { date: string; value: number }[] }
const figure = (v: number, base: string) => `${symbol(base)}\u00a0${v.toFixed(4)}`
function lines(series: RateSeries, codes: string[], base: string, from: string, to: string, swapped = false): Line[] {
  const rates = new Rates(series)
  return codes.map(code => {
    const days = Object.keys(series[code === 'EUR' ? base : code] ?? {}).filter(d => d >= from && d <= to).sort(), raw = days.map(date => ({ date, value: (swapped ? rates.rate(base, code, date) : rates.rate(code, base, date)) ?? 0 })).filter(p => p.value > 0)
    // Small units such as yen are shown per 100
    const unit = raw.length && raw.at(-1)!.value < 0.1 ? 100 : 1
    return { code, unit, points: raw.map(p => ({ ...p, value: p.value * unit })) }
  })
}
const change = (l: Line) => { const a = l.points[0].value, z = l.points.at(-1)!.value, v = (z / a - 1) * 100; return `${v > 0.005 ? '+' : ''}${(Math.abs(v) < 0.005 ? 0 : v).toFixed(2)}%` }

// Line over days. The axis covers only the range of the values.
function RateLine({ line, base, brief, tall }: { line: Line; base: string; brief?: boolean; tall?: boolean }) {
  const ref = useRef<HTMLDivElement>(null), [[w, room], setSize] = useState([320, 40]), [at, setAt] = useState<number | null>(null), { points } = line
  useEffect(() => { const ro = new ResizeObserver(e => setSize([Math.max(40, e[0].contentRect.width), e[0].contentRect.height])); ro.observe(ref.current!); return () => ro.disconnect() }, [])
  const values = points.map(p => p.value), low = Math.min(...values), high = Math.max(...values), flat = (high - low) < high * 1e-4, ticks = brief ? [] : scale(flat ? low * 0.999 : low, flat ? high * 1.001 : high, 4), min = brief ? low : ticks[0], max = brief ? high : ticks.at(-1)!
  const places = ticks.length > 1 ? Math.min(4, Math.max(0, ...ticks.map(t => (String(+t.toFixed(4)).split('.')[1] ?? '').length))) : 2, labels = ticks.map(t => t.toFixed(places)), h = brief ? Math.max(16, room) : tall ? 360 : 200, left = brief ? 1 : Math.max(...labels.map(l => l.length)) * 6.6 + 14, top = brief ? 3 : 8, bottom = brief ? 3 : 26, right = brief ? 3 : 8
  const first = dayNumber(points[0].date), span = Math.max(1, dayNumber(points.at(-1)!.date) - first), x = (date: string) => left + (dayNumber(date) - first) / span * (w - left - right), y = (v: number) => (max > min ? top + (h - top - bottom) * (1 - (v - min) / (max - min)) : h / 2)
  // Short periods have dates on the axis, longer ones the beginnings of months
  const most = Math.max(2, Math.floor((w - left) / 78)), marks = (() => {
    if (brief) return []
    if (span < 100) return Array.from({ length: most }, (_, i) => addDays(points[0].date, Math.round(span * (i + 0.5) / most))).map(d => [d, `${Number(d.slice(8))} ${MONTHS[Number(d.slice(5, 7)) - 1]}`])
    const starts = points.filter((p, i) => i && p.date.slice(0, 7) !== points[i - 1].date.slice(0, 7)).map(p => `${p.date.slice(0, 7)}-01`), every = Math.ceil(starts.length / most)
    return starts.filter((_, i) => (starts.length - 1 - i) % every === 0).map(d => [d, `${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(2, 4)}`])
  })()
  const find = (px: number) => { const r = ref.current!.getBoundingClientRect(), day = first + (px - r.left - left) / (w - left - right) * span; setAt(points.reduce((n, p, i) => (Math.abs(dayNumber(p.date) - day) < Math.abs(dayNumber(points[n].date) - day) ? i : n), 0)) }
  useGlide(ref, px => find(px)); useAway(ref, at !== null, () => setAt(null))
  const hit = at !== null ? points[at] : null, px = hit ? x(hit.date) : 0, note = Math.min(Math.max(px, 62), w - 62)
  return <div className={`chart rate-chart ${brief ? 'brief' : ''}`} ref={ref} onPointerLeave={e => { if (e.pointerType !== 'touch') setAt(null) }}>
    <svg width={w} height={h} role="img" aria-label={`${line.code} from ${dateLabel(points[0].date)} to ${dateLabel(points.at(-1)!.date)}`} onPointerMove={(e: ReactPointerEvent) => { if (e.pointerType !== 'touch') find(e.clientX) }} onPointerDown={e => find(e.clientX)}>
      {ticks.map((t, i) => <g key={t}><line x1={left - 7} x2={left - 1} y1={y(t)} y2={y(t)} className="tick" /><text x={left - 11} y={y(t) + 4} textAnchor="end">{labels[i]}</text></g>)}
      {!brief && <line x1={left} x2={w} y1={h - bottom} y2={h - bottom} className="zero" />}
      {marks.map(([d, text]) => <g key={d}><line x1={x(d)} x2={x(d)} y1={h - bottom + 1} y2={h - bottom + 6} className="tick" /><text x={Math.min(Math.max(x(d), left + 16), w - 24)} y={h - 5} textAnchor="middle">{text}</text></g>)}
      <path d={points.length > 1 ? `M${points.map(p => `${x(p.date).toFixed(1)} ${y(p.value).toFixed(1)}`).join('L')}` : ''} fill="none" stroke="var(--chart)" strokeWidth={brief ? 1.6 : 2} strokeLinejoin="round" />
      {hit && <circle cx={px} cy={y(hit.value)} r={brief ? 3 : 4.5} fill="var(--card)" stroke="var(--chart)" strokeWidth={2} />}
    </svg>
    {hit && <div className="tip part-tip" style={{ left: note, top: y(hit.value) - 4, '--x': `${px - note}px` } as CSSProperties}><b className="num">{figure(hit.value, base)}</b><small>{dateLabel(hit.date)}</small></div>}
  </div>
}

// Without details every currency takes one row, for widgets
export function CurrencyRates({ codes, base, from, to, brief, swapped }: { codes: string[]; base: string; from: string; to: string; brief?: boolean; swapped?: boolean }) {
  const { series, error } = useSeries([...codes, base], from, to), all = series ? lines(series, codes, base, from, to, swapped) : [], shown = all.filter(l => l.points.length)
  if (!series) return <p className="empty">Loading rates</p>
  return <>{error && <p className={shown.length ? 'sub' : 'note bad'}>{shown.length ? 'Stored rates, because no newer ones could be loaded.' : `The rates could not be loaded. ${error}`}</p>}
    <div className={`rates ${brief ? 'brief' : ''} ${shown.length === 1 ? 'one' : ''}`}>{(brief ? shown.slice(0, 8) : shown).map(l => <section key={l.code} aria-label={CURRENCIES[l.code] ?? l.code}>
      <p><b>{l.unit > 1 ? `${l.unit} ` : ''}{brief ? l.code : swapped ? `${base} in ${l.code}` : `${l.code} in ${base}`}</b>{!brief && <small>{CURRENCIES[l.code]}</small>}</p><p className="rate-now"><b className="num">{figure(l.points.at(-1)!.value, swapped ? l.code : base)}</b><small className="num">{change(l)}</small></p>
      <RateLine line={l} base={swapped ? l.code : base} brief={brief} tall={shown.length === 1} /></section>)}</div>
    {!brief && !error && all.length > shown.length && <p className="sub">No rates for {all.filter(l => !l.points.length).map(l => l.code).join(', ')}.</p>}</>
}
