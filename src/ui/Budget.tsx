// Monthly budget: envelopes, budgeting money, goals.
import { flushSync } from 'react-dom'
import { CSSProperties, KeyboardEvent, PointerEvent as ReactPointerEvent, ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { CategoryMonth, EMPTY, MonthResult, convert, monthResult } from '../core/budget'
import { MONTHS, addMonths, dateLabel, monthLabel, monthOf, today } from '../core/dates'
import { NONE, plannedFor, spare } from '../core/planned'
import { REPEAT } from '../core/schedule'
import { calculate, digits, editable, pressCents, symbol, sumOf, typeSum } from '../core/money'
import { money, plain, spoken } from './amounts'
import { AUTO_LABELS, AutoOption, autoAssign, dueMonth, isMuted, orderedCategories, toggleMuted, underfunded } from '../core/targets'
import { Category, Target, TargetType } from '../core/types'
import { Change, monthNote, newId, setAssigned, setMonthNote, store } from '../data/store'
import { useAway } from './glide'
import { AmountInput, CategorySelect, Field, Icon, Money, NoteBox, Sheet, useStore, useUi, useWide, SideHandle, touchPad } from './kit'

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
type Filter = 'all' | 'needs' | 'overspent' | 'available' | 'goals'
type Dialog = { type: 'category' | 'budgeted' | 'move'; id: string } | { type: 'ready' | 'cover' | 'overview' | 'adjust' | 'edit' | 'month' } | null

// Everything a row shows about one category in one month
function status(c: Category, m: CategoryMonth, month: string) {
  const b = store.budget(month), cur = b.currency, plan = plannedFor(store.data, b, month, store.rates).get(c.id) ?? NONE, need = underfunded(c, m, month, cur, store.rates, b.today, plan), t = c.target, funded = Math.max(0, m.carry + m.assigned), used = Math.max(0, -m.activity), muted = isMuted(c, month), over = Math.max(0, -m.available), left = Math.max(0, m.available)
  const goal = t?.type === 'bydate' ? convert(t.amount, t.currency, cur, b.today, store.rates) : 0
  // Dated goals are measured against the whole amount, other bars against the money of this month
  const open = !!goal && !t!.due // Amount to reach without a date
  const total = goal ? Math.max(goal, funded) : Math.max(funded + (over ? 0 : need), used, 1), part = (v: number) => Math.min(100, v / total * 100)
  // line is the text of the table, where the red amount already shows overspending
  const tone = over ? 'red' : need ? 'yellow' : left ? 'green' : 'grey'
  const planned = !plan.amount ? '' : need === plan.amount && !over ? 'all for planned payments' : `${money(plan.amount, cur)} planned`, state = over ? `Overspent by ${money(over, cur)}` : need ? `${money(need, cur)} needed${goal ? ` this month` : ''}` : muted ? 'Goal muted' : goal ? (left >= goal ? 'Funded' : open ? `${money(left, cur)} of ${money(goal, cur)}` : `On track for ${monthLabel(dueMonth(t!, month))}`) : used && !left ? 'Fully spent' : used ? `Spent ${money(used, cur)} of ${money(funded, cur)}` : t ? 'Funded' : '', text = [state, planned].filter(Boolean).join(', ')
  return { need, over, muted, left, tone, plan, spare: spare(m.available, plan), text, line: over ? planned : text, goal: !!t, used: goal ? 0 : part(Math.min(used, funded)), solid: goal ? part(left) : part(left), red: over ? Math.max(6, part(over)) : 0 }
}

export function Budget({ month, setMonth }: { month: string; setMonth: (m: string) => void }) {
  const s = useStore(), wide = useWide(), b = s.budget(month), r = monthResult(b, month), cur = b.currency, [closed, setClosed] = useState<Set<string>>(new Set())
  const [dialog, setDialog] = useState<Dialog>(null), [selected, setSelected] = useState<string | null>(null), [filter, setFilter] = useState<Filter>('all'), [menu, setMenu] = useState(false), [q, setQ] = useState(''), more = useRef<HTMLDivElement>(null)
  useAway(more, menu, () => setMenu(false))
  const close = () => setDialog(null), all = orderedCategories(s.data), info = new Map(all.flatMap(g => g.cats).map(c => [c.id, status(c, r.cats.get(c.id) ?? EMPTY, month)]))
  const passes = (c: Category, f: Filter) => { const x = info.get(c.id)!; return f === 'all' || (f === 'needs' ? x.need > 0 : f === 'overspent' ? x.over > 0 : f === 'available' ? x.left > 0 : x.goal) }
  const count = (f: Filter) => [...info.keys()].filter(id => passes(s.data.category.get(id)!, f)).length
  const groups = all.map(g => ({ ...g, cats: g.cats.filter(c => passes(c, filter) && c.name.toLowerCase().includes(q.trim().toLowerCase())) })).filter(g => g.cats.length || (filter === 'all' && !q))
  const sumOfCats = (cats: Category[], k: 'assigned' | 'activity' | 'available') => money(cats.reduce((t, c) => t + (r.cats.get(c.id)?.[k] ?? 0), 0), cur)
  // Phones give all groups the same two amount columns. They fit every amount of the month, also those of collapsed groups. All digits have the same width, so one amount of each shape is enough.
  const sizes = wide ? null : (['assigned', 'available'] as const).map(k => [...new Set(all.flatMap(g => g.cats).map(c => money(r.cats.get(c.id)?.[k] ?? 0, cur).replace(/\d/g, '0')))]), page = useRef<HTMLElement>(null), sizer = useRef<HTMLDivElement>(null), bar = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = sizer.current
    if (!el) return
    // The header of a group freezes below the card, which is higher while it shows a notice
    const fit = () => { [...el.children].forEach((x, i) => page.current!.style.setProperty(`--col${i + 1}`, `${Math.ceil(x.getBoundingClientRect().width)}px`)); page.current!.style.setProperty('--bar', `${bar.current!.getBoundingClientRect().height}px`) }, watch = new ResizeObserver(fit)
    fit(); [...el.children, bar.current!].forEach(x => watch.observe(x))
    return () => watch.disconnect()
  }, [wide])
  // A group collapsed under its frozen header moves up to the edge, so that its header stays where it was tapped
  const fold = (id: string, head: HTMLElement) => {
    const before = head.getBoundingClientRect().top
    flushSync(() => setClosed(n => { const x = new Set(n); if (!x.delete(id)) x.add(id); return x }))
    const by = head.getBoundingClientRect().top - before, view = head.closest('.view')
    if (!wide && by < 0) view!.scrollTop += by
  }
  const needing = count('needs'), over = count('overspent'), current = selected ? s.data.category.get(selected) : null, chosen = current && !current.deleted ? current : null
  // A click on the active filter shows all categories again
  const show = (f: Filter) => setFilter(f === filter ? 'all' : f)
  const notice = over > 0 && <button className="ready-line red" onClick={() => show('overspent')}><Icon name="alert" />{over} {over === 1 ? 'category' : 'categories'} overspent<Icon name="right" /></button>
  const pick = (id: string) => (wide ? setSelected(id === selected ? null : id) : setDialog({ type: 'category', id }))
  const names: [Filter, string][] = [['all', wide ? 'All' : 'All categories'], ['needs', 'Needs money'], ['overspent', 'Overspent'], ['available', 'Available'], ['goals', wide ? 'Goals' : 'With goals']]
  const chips = <div className="filters" role="group" aria-label="Filter">{names.map(([f, label]) => <button key={f} aria-pressed={f === filter} onClick={() => show(f)}>{label}{f !== 'all' && <small>{count(f)}</small>}</button>)}</div>
  const target = dialog && 'id' in dialog ? s.data.category.get(dialog.id) : undefined
  return (
    <div className="split-view">
      <main className="budget" ref={page}>
        <div className="budget-top">
          <div className="month"><button className="icon-button" aria-label="Previous month" onClick={() => setMonth(addMonths(month, -1))}><Icon name="left" /></button>
            <h1><button onClick={() => setDialog({ type: 'month' })}>{monthLabel(month)}</button></h1><button className="icon-button" aria-label="Next month" onClick={() => setMonth(addMonths(month, 1))}><Icon name="right" /></button>
            {!wide && <div className="more" ref={more}><button className={`icon-button ${menu || filter !== 'all' ? 'on' : ''}`} aria-label="Adjust and filter" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(!menu)}><Icon name="dots" /></button>
              {menu && <div className="more-menu" role="menu"><button role="menuitem" onClick={() => { setMenu(false); setDialog({ type: 'adjust' }) }}><Icon name="gear" />Adjust budget</button><h4>Show</h4>
                {names.map(([f, label]) => <button key={f} role="menuitemradio" aria-checked={f === filter} onClick={() => { setMenu(false); show(f) }}>{label}{f !== 'all' && <small>{count(f)}</small>}</button>)}</div>}</div>}</div>
          <div className="ready-bar" ref={bar}><div className={`ready ${r.ready < 0 ? 'red' : r.ready ? 'open' : 'done'}`}>
            <button className="ready-main" onClick={() => setDialog({ type: !wide && r.ready < 0 ? 'cover' : 'ready' })}><b className="num">{money(r.ready, cur)}</b><span>{r.ready < 0 ? 'Overbudgeted' : r.ready ? 'Ready to budget' : 'Fully budgeted'}</span></button>
            {wide && r.ready !== 0 && <button className="cover" onClick={() => setDialog({ type: r.ready < 0 ? 'cover' : 'ready' })}>{r.ready < 0 ? 'Cover' : 'Budget'}</button>}
            {(notice || (wide && needing > over)) && <div className="ready-lines">{notice}
            {wide && needing > over && <button className="ready-line" onClick={() => show('needs')}><Icon name="target" />{needing - over} {needing - over === 1 ? 'goal needs' : 'goals need'} money<Icon name="right" /></button>}</div>}
          </div></div>
        </div>
        {monthNote(s.data, month) && <button className="month-note" onClick={() => (wide ? setSelected(null) : setDialog({ type: 'overview' }))}><Icon name="note" /><span>{monthNote(s.data, month)}</span></button>}
        {wide && <div className="toolbar"><label className="search"><Icon name="search" /><input id="budget-search" type="search" placeholder="Search" value={q} onChange={e => setQ(e.target.value)} /></label>{chips}<button className="tool text" onClick={() => setDialog({ type: 'edit' })}><Icon name="gear" />Edit</button></div>}
        {!wide && filter !== 'all' && <button className="active-filter" aria-label="Show all categories" onClick={() => setFilter('all')}>{names.find(x => x[0] === filter)![1]} {count(filter)}<Icon name="close" /></button>}
        {b.missing.length > 0 && <p className="note bad">No exchange rate for {b.missing.join(', ')}. These amounts are left out of the totals.</p>}
        {all.length > 0 && !groups.length && <p className="empty">No category matches.</p>}
        <div className="columns" aria-hidden="true"><span>Category</span><span>Budgeted</span><span className="wide">Activity</span><span>Available</span></div>
        {sizes && <div className="sizes" aria-hidden="true" ref={sizer}><div>{sizes[0].map(x => <i key={x} style={{ width: `${room(x)}ch` }} />)}</div><div>{sizes[1].map(x => <span className="pill num" key={x}>{x}</span>)}</div></div>}
        {groups.map(({ group, cats }) => {
          const shut = closed.has(group.id), sum = (k: 'assigned' | 'activity' | 'available') => sumOfCats(cats, k)
          return (
            <section className="group" key={group.id}>
              <button className="head" aria-expanded={!shut} onClick={e => fold(group.id, e.currentTarget)}>
                <span className="name"><b>{group.name}</b><Icon name={shut ? 'right' : 'down'} /></span><span className="num">{wide && sum('assigned')}</span><span className="num wide">{sum('activity')}</span><span className="num">{wide && sum('available')}</span>
              </button>
              {!shut && cats.map(c => {
                const m = r.cats.get(c.id) ?? EMPTY, x = info.get(c.id)!
                return (
                  <div className={`row ${c.id === selected && wide ? 'selected' : ''}`} key={c.id}>
                    <button className="name" onClick={() => pick(c.id)}><span className="title-line"><span className="label">{c.name}</span>{wide && c.note && <span className="has-note" title={c.note}><Icon name="note" /></span>}<small className={`wide ${x.tone === 'yellow' ? x.tone : ''}`}>{x.line}</small></span></button>
                    <BudgetCell id={c.id} name={c.name} value={m.assigned} currency={cur} month={month} wide={wide} />
                    <span className={`num wide ${m.activity ? '' : 'zero'}`}>{money(m.activity, cur)}</span>
                    <button className="available" aria-label={`Move money, ${c.name}`} onClick={() => setDialog({ type: 'move', id: c.id })}><span className={`pill num ${x.tone}`}>{money(m.available, cur)}</span></button>
                    <button className="progress" tabIndex={-1} aria-hidden="true" onClick={() => pick(c.id)}><span className={`track ${x.tone}`}>{x.used > 0 && <i className="used" style={{ width: `${x.used}%` }} />}{x.solid > 0 && <i className="left" style={{ width: `${x.solid}%` }} />}{x.red > 0 && <i className="over" style={{ width: `${x.red}%` }} />}</span></button>
                  </div>
                )
              })}
            </section>
          )
        })}
      </main>
      {wide && <SideHandle />}
      {wide && <aside className="side">{chosen ? <><header><h2>{chosen.name}</h2><button className="icon-button" aria-label="Close details" onClick={() => setSelected(null)}><Icon name="close" /></button></header><CategoryDetails key={chosen.id + month} c={chosen} month={month} onMove={() => setDialog({ type: 'move', id: chosen.id })} /></> : <><header><h2>{monthLabel(month)}</h2></header><MonthOverview month={month} r={r} onPick={setSelected} /></>}</aside>}
      {dialog?.type === 'category' && target && <Sheet title={target.name} onClose={close}><CategoryDetails c={target} month={month} onMove={() => setDialog({ type: 'move', id: target.id })} onBudgeted={() => setDialog({ type: 'budgeted', id: target.id })} /></Sheet>}
      {dialog?.type === 'budgeted' && target && <BudgetedSheet c={target} month={month} onClose={close} onMove={() => setDialog({ type: 'move', id: target.id })} onDetails={() => setDialog({ type: 'category', id: target.id })} />}
      {dialog?.type === 'move' && target && <MoveSheet c={target} month={month} onClose={close} />}
      {dialog?.type === 'overview' && <Sheet title={monthLabel(month)} onClose={close}><MonthOverview month={month} r={r} auto={false} onPick={id => setDialog({ type: 'category', id })} /></Sheet>}
      {dialog?.type === 'adjust' && <Sheet title="Adjust budget" sub={monthLabel(month)} onClose={close}><h3>Auto-budget</h3><AutoBudget month={month} /><h3>More</h3><ul className="card"><li><button onClick={() => setDialog({ type: 'edit' })}><Icon name="folder" /><span className="name">Categories and groups<small>Add, rename, sort, delete</small></span><Icon name="right" /></button></li><li><button onClick={() => setDialog({ type: 'overview' })}><Icon name="note" /><span className="name">Month overview<small>Totals, goals, note</small></span><Icon name="right" /></button></li></ul></Sheet>}
      {dialog?.type === 'ready' && <ReadySheet month={month} r={r} onClose={close} />}
      {dialog?.type === 'cover' && <CoverSheet month={month} r={r} onClose={close} />}
      {dialog?.type === 'edit' && <CategoriesSheet onClose={close} />}
      {dialog?.type === 'month' && <MonthSheet month={month} onPick={m => { setMonth(m); close() }} onClose={close} />}
    </div>
  )
}

// Width of an amount in digits
const room = (v: string) => [...v].reduce((n, x) => n + (/\d/.test(x) ? 1 : x === '\ue000' ? 3.7 : /[a-z]/i.test(x) ? 0.9 : 0.5), 0.4)
// Amount that is edited directly in the table. Enter and the arrow keys move between rows.
// On phones typed digits are cents. The field starts empty with the present amount in light print, which stays when nothing is typed.
function BudgetCell({ id, name, value, currency, month, wide }: { id: string; name: string; value: number; currency: string; month: string; wide: boolean }) {
  const [text, setText] = useState<string | null>(null), input = useRef<HTMLInputElement>(null), shown = money(value, currency)
  useLayoutEffect(() => { const el = input.current; if (!wide && text && el && el === document.activeElement) el.setSelectionRange(text.length, text.length) }, [text])
  // A tap elsewhere ends the entry, also where iOS leaves the field active
  useEffect(() => {
    if (wide || text === null) return
    const up = (e: PointerEvent) => { if (!(e.target as HTMLElement).closest?.('.cell,.pad')) input.current?.blur() }
    document.addEventListener('pointerup', up)
    return () => document.removeEventListener('pointerup', up)
  }, [wide, text === null])
  const save = () => { const v = text === null ? null : wide ? calculate(text, currency, value) : sumOf(text, currency); if (v !== null && v !== value) store.write([setAssigned(month, id, v, currency)]); setText(null) }
  const key = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') { setText(null); const el = e.currentTarget; setTimeout(() => el.blur()); return }
    const by = e.key === 'Enter' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
    if (!by) return
    e.preventDefault()
    const cells = [...document.querySelectorAll<HTMLInputElement>('.cell')], next = cells[cells.indexOf(e.currentTarget) + by]
    if (next) next.focus(); else e.currentTarget.blur()
  }
  if (!wide) return <input ref={input} className={`cell num ${value || text !== null ? '' : 'zero'}`} aria-label={`Budgeted for ${name}`} inputMode={touchPad ? 'none' : 'numeric'} enterKeyHint="next" autoComplete="off" style={{ width: `${Math.max(room(shown), room(text ?? ''))}ch`, marginLeft: `${Math.min(0, room(shown) - room(text ?? ''))}ch` }} placeholder={shown} value={text ?? shown} onFocus={() => setText('')} onChange={e => { const t = e.target.value; setText(/^[-+]$/.test(t) ? editable(value, currency) + t : typeSum(t, currency, ((e.nativeEvent as InputEvent).inputType ?? '').startsWith('delete'))) }} onBlur={save} onKeyDown={key} />
  return <input className={`cell num ${value || text !== null ? '' : 'zero'}`} aria-label={`Budgeted for ${name}`} title="Sums such as 3100+200 are possible" value={text ?? money(value, currency)} onFocus={e => { const el = e.target, start = editable(value, currency); flushSync(() => setText(start)); el.select(); setTimeout(() => { if (el.value === start) el.select() }) }} onChange={e => setText(e.target.value)} onBlur={save} onKeyDown={key} />
}

const Diff = ({ label, from, to, c }: { label: string; from: number; to: number; c: string }) => <div><dt>{label}</dt><dd><span className="num before">{money(from, c)}</span><Icon name="right" /><Money v={to} c={c} /></dd></div>

function BudgetedSheet({ c, month, onClose, onMove, onDetails }: { c: Category; month: string; onClose: () => void; onMove: () => void; onDetails: () => void }) {
  const s = useStore(), b = s.budget(month), r = monthResult(b, month), m = r.cats.get(c.id) ?? EMPTY, cur = b.currency, [text, setText] = useState(''), value = text ? calculate(text, cur, m.assigned) : m.assigned, x = status(c, m, month)
  // An unfinished calculation keeps showing the result of its complete part
  const next = value ?? calculate(text.replace(/[-+*/]+$/, ''), cur, m.assigned) ?? m.assigned, op = /[-+*/]/
  const press = (k: string) => setText(op.test(k) ? (text ? text.replace(/[-+*/]$/, '') : editable(m.assigned, cur)) + k : pressCents(text, k, cur))
  const quick = ([['Last month', 'assignedLast'], ['Spent last month', 'spentLast'], ['Average spent', 'avgSpent']] as [string, AutoOption][]).map(([label, o]) => [label, autoAssign(o, s.data, b, month, s.rates, new Set([c.id])).total] as const)
  const done = () => { if (next !== m.assigned) s.write([setAssigned(month, c.id, next, cur)]); onClose() }
  const available = m.available + next - m.assigned, ready = r.ready - next + m.assigned
  return (
    <Sheet title={c.name} sub={`Budgeted in ${monthLabel(month)}`} onClose={onClose} foot={<div className="keypad">{['7', '8', '9', '/', '4', '5', '6', '*', '1', '2', '3', '-', '.', '0', 'back', '+'].map(k => <button key={k} aria-label={{ back: 'Delete digit', '/': 'Divide', '*': 'Multiply', '-': 'Minus', '+': 'Plus' }[k] ?? k} className={op.test(k) ? 'op' : ''} disabled={k === '.' && !/[*/][\d.]*$/.test(text)} onClick={() => press(k)}>{k === 'back' ? <Icon name="back" /> : { '/': '\u00f7', '*': '\u00d7', '-': '\u2212' }[k] ?? k}</button>)}<button className="primary" onClick={done}>Done</button></div>}>
      <div className="entry"><b className="num" aria-live="polite">{money(next, cur)}</b><small className="num">{op.test(text.slice(1)) ? text.replace(/\*/g, ' \u00d7 ').replace(/\//g, ' \u00f7 ').replace(/([-+])/g, ' $1 ') : '\u00a0'}</small></div>
      <div className="chips">{x.need > 0 && <button onClick={() => setText(editable(m.assigned + x.need, cur))}>Needed {money(m.assigned + x.need, cur)}</button>}{quick.map(([label, v]) => <button key={label} onClick={() => setText(editable(v, cur))}>{label} {money(v, cur)}</button>)}</div>
      <dl className="boxed"><div><dt>Available</dt><dd><span className={`pill num ${available < 0 ? 'red' : available ? 'green' : 'grey'}`}>{money(available, cur)}</span></dd></div><div><dt>Ready to budget</dt><dd><span className={`pill num ${ready < 0 ? 'red' : ready ? 'green' : 'grey'}`}>{money(ready, cur)}</span></dd></div></dl>
      <div className="links"><button className="plain" onClick={onMove}><Icon name="swap" />Move money</button><button className="plain" onClick={onDetails}><Icon name="info" />Details</button></div>
    </Sheet>
  )
}

function MoveSheet({ c, month, onClose }: { c: Category; month: string; onClose: () => void }) {
  const s = useStore(), ui = useUi(), b = s.budget(month), r = monthResult(b, month), cur = b.currency, m = r.cats.get(c.id) ?? EMPTY, x = status(c, m, month)
  // Categories that lack money receive, others give
  const [into, setInto] = useState(x.over > 0 || x.need > 0), [other, setOther] = useState(r.ready > 0 || !into ? 'ready' : ''), [amount, setAmount] = useState<number | null>(x.over || x.need || null), sign = into ? 1 : -1, v = amount ?? 0
  const options = orderedCategories(s.data).map(g => ({ ...g, cats: g.cats.filter(k => k.id !== c.id && (!into || (r.cats.get(k.id)?.available ?? 0) > 0)) })).filter(g => g.cats.length), from = other === 'ready' ? r.ready : r.cats.get(other)?.available ?? 0
  const plans = plannedFor(s.data, b, month, s.rates), kept = (id: string) => plans.get(id)?.amount ?? 0
  const move = () => {
    const w = [setAssigned(month, c.id, m.assigned + sign * v, cur)]
    if (other !== 'ready') w.push(setAssigned(month, other, (r.cats.get(other)?.assigned ?? 0) - sign * v, cur))
    ui.toast(`${money(v, cur)} moved`, s.write(w)); onClose()
  }
  return (
    <Sheet title={into ? `Add money to ${c.name}` : `Move money from ${c.name}`} onClose={onClose}>
      <div className="segments" role="group" aria-label="Direction"><button aria-pressed={into} onClick={() => setInto(true)}>Add</button><button aria-pressed={!into} onClick={() => setInto(false)}>Take away</button></div>
      <Field label="Amount"><AmountInput id="move-amount" big value={amount} currency={cur} onChange={setAmount} /></Field>
      <Field label={into ? 'From' : 'To'}><select id="move-other" value={other} onChange={e => setOther(e.target.value)}><option value="">Select</option><option value="ready">Ready to budget ({spoken(r.ready, cur)})</option>{options.map(({ group, cats }) => <optgroup key={group.id} label={group.name}>{cats.map(k => <option key={k.id} value={k.id}>{k.name} ({spoken(r.cats.get(k.id)?.available ?? 0, cur)}{into && kept(k.id) > 0 ? `, ${spoken(kept(k.id), cur)} planned` : ''})</option>)}</optgroup>)}</select></Field>
      {other && v > 0 && <dl className="changes"><Diff label={c.name} from={m.available} to={m.available + sign * v} c={cur} /><Diff label={other === 'ready' ? 'Ready to budget' : s.data.category.get(other)?.name ?? ''} from={from} to={from - sign * v} c={cur} /></dl>}
      <button className="primary" data-missing="Enter an amount and select a category." disabled={!other || v <= 0} onClick={move}>Move{v > 0 ? ` ${money(v, cur)}` : ''}</button>
    </Sheet>
  )
}

const Section = ({ title, children, open = true, value }: { title: string; children: ReactNode; open?: boolean; value?: ReactNode }) => <details className="section-box" open={open}><summary><b>{title}</b>{value}<Icon name="down" /></summary>{children}</details>

function AutoBudget({ month, only }: { month: string; only?: string }) {
  const s = useStore(), ui = useUi(), b = s.budget(month), r = monthResult(b, month), cur = b.currency, [option, setOption] = useState<AutoOption | null>(null), set = only ? new Set([only]) : undefined, plan = option && autoAssign(option, s.data, b, month, s.rates, set)
  const apply = (o: AutoOption) => { const p = autoAssign(o, s.data, b, month, s.rates, set); if (p.changes.size) ui.toast(`${AUTO_LABELS[o]} applied to ${p.changes.size} ${p.changes.size === 1 ? 'category' : 'categories'}`, s.write([...p.changes].map(([id, v]) => setAssigned(month, id, v, cur)))); setOption(null) }
  return <>
    <ul className="auto">{(Object.keys(AUTO_LABELS) as AutoOption[]).map(o => <li key={o}><button aria-pressed={o === option} onClick={() => (only ? apply(o) : setOption(o === option ? null : o))}><span>{AUTO_LABELS[o]}</span><b className="num">{money(autoAssign(o, s.data, b, month, s.rates, set).total, cur)}</b></button></li>)}</ul>
    {plan && !only && <div className="preview">{!plan.changes.size ? <p>{option === 'underfunded' && plan.total > 0 ? 'All money is budgeted.' : 'No category would change.'}</p> : <>
      <div className="plan"><table><thead><tr><th>Category</th><th>Now</th><th>New</th></tr></thead><tbody>{[...plan.changes].map(([id, v]) => <tr key={id}><td>{s.data.category.get(id)?.name}</td><td className="num">{plain(r.cats.get(id)?.assigned ?? 0, cur)}</td><td className="num">{plain(v, cur)}</td></tr>)}</tbody></table></div><p className="after"><span>Ready to budget afterwards</span><Money v={r.ready - plan.delta} c={cur} /></p><button className="primary" onClick={() => apply(option!)}>Apply</button></>}</div>}
  </>
}

function MonthOverview({ month, r, onPick, auto = true }: { auto?: boolean; month: string; r: MonthResult; onPick: (id: string) => void }) {
  const s = useStore(), b = s.budget(addMonths(month, 1)), cur = b.currency, sum = (k: 'carry' | 'assigned' | 'activity' | 'available') => [...r.cats.values()].reduce((n, m) => n + m[k], 0), cats = orderedCategories(s.data).flatMap(g => g.cats), next = monthResult(b, addMonths(month, 1)), ahead = [...next.cats.values()].reduce((n, m) => n + m.assigned, 0)
  const needs = cats.map(c => ({ c, x: status(c, r.cats.get(c.id) ?? EMPTY, month) })).filter(n => n.x.need > 0)
  return <>
    <Section title="Note" key={month}><NoteBox id="month-note" label={`Note for ${monthLabel(month)}`} value={monthNote(s.data, month)} onSave={v => s.write([setMonthNote(month, v)])} /></Section>
    <Section title="Month breakdown"><dl><div><dt>Carried over</dt><dd><Money v={sum('carry')} c={cur} /></dd></div><div><dt>Budgeted</dt><dd><Money v={sum('assigned')} c={cur} /></dd></div><div><dt>Activity</dt><dd className="num">{money(sum('activity'), cur)}</dd></div><div className="sum"><dt>Available</dt><dd><Money v={sum('available')} c={cur} /></dd></div></dl></Section>
    {auto && <Section title="Auto-budget"><AutoBudget month={month} /></Section>}
    <Section title="Goals and planned payments" value={<span className="num hint">{needs.length ? `${money(needs.reduce((n, x) => n + x.x.need, 0), cur)} needed` : 'Covered'}</span>}>{needs.length ? <ul className="needs">{needs.map(({ c, x }) => <li key={c.id}><button onClick={() => onPick(c.id)}><span>{c.name}</span><span className="num yellow">{money(x.need, cur)}</span></button></li>)}</ul> : <p className="empty">All goals and planned payments of this month are covered.</p>}</Section>
    <Section title={`Next month, ${monthLabel(addMonths(month, 1))}`} open={false}><dl><div><dt>Already budgeted</dt><dd><Money v={ahead} c={cur} /></dd></div></dl></Section>
  </>
}

function ReadySheet({ month, r, onClose }: { month: string; r: MonthResult; onClose: () => void }) {
  const s = useStore(), ui = useUi(), b = s.budget(month), cur = b.currency, needs = orderedCategories(s.data).flatMap(g => g.cats).map(c => ({ c, m: r.cats.get(c.id) ?? EMPTY, x: status(c, r.cats.get(c.id) ?? EMPTY, month) })).filter(n => n.x.need > 0), total = needs.reduce((n, x) => n + x.x.need, 0)
  const lines: [string, number][] = [['Left over from last month', r.carried], ['Income this month', r.income], ['Without category', r.uncategorized], ['Exchange rate changes', r.fx], ['Overspent last month', r.overspentBefore], ['Budgeted this month', -r.assigned], ['Budgeted in later months', -r.assignedAhead]]
  const give = (id: string, assigned: number, need: number) => { const v = Math.min(need, r.ready); ui.toast(`${money(v, cur)} budgeted`, s.write([setAssigned(month, id, assigned + v, cur)])) }
  const all = () => { const p = autoAssign('underfunded', s.data, b, month, s.rates); ui.toast(`${money(p.delta, cur)} budgeted`, s.write([...p.changes].map(([id, v]) => setAssigned(month, id, v, cur)))) }
  return (
    <Sheet title="Ready to budget" onClose={onClose}>
      <div className="entry"><b className={`num ${r.ready < 0 ? 'neg' : ''}`}>{money(r.ready, cur)}</b><small>{total ? `${money(total, cur)} needed in ${needs.length} ${needs.length === 1 ? 'category' : 'categories'}` : 'All categories are covered'}</small></div>
      {needs.length > 0 && <ul className="card fund">{needs.map(({ c, m, x }) => <li key={c.id}><span className="name">{c.name}<small className={x.tone}>{x.text}</small></span><button className="give num" disabled={r.ready <= 0} onClick={() => give(c.id, m.assigned, x.need)}>Budget {money(Math.max(0, Math.min(x.need, r.ready)) || x.need, cur)}</button></li>)}</ul>}
      {needs.length > 1 && r.ready > 0 && <button className="primary" disabled={r.ready <= 0} onClick={all}>{r.ready >= total ? 'Budget all' : 'Budget as far as possible'}</button>}
      <h3>Composition</h3>
      <dl>{lines.filter(([, v], i) => v !== 0 || i === 1 || i === 5).map(([k, v]) => <div key={k}><dt>{k}</dt><dd className="num">{money(v, cur)}</dd></div>)}<div className="sum"><dt>Ready to budget</dt><dd><Money v={r.ready} c={cur} /></dd></div></dl>
    </Sheet>
  )
}

// Takes money back from categories until nothing is overbudgeted. The first tap on an amount opens a slider with steps of 10, preset to the full amount, the second tap takes the amount.
function CoverSheet({ month, r, onClose }: { month: string; r: MonthResult; onClose: () => void }) {
  const s = useStore(), ui = useUi(), b = s.budget(month), cur = b.currency, plans = plannedFor(s.data, b, month, s.rates), missing = Math.max(0, -r.ready), rows = orderedCategories(s.data).flatMap(g => g.cats).map(c => { const m = r.cats.get(c.id) ?? EMPTY, p = plans.get(c.id) ?? NONE; return { c, m, free: spare(m.available, p), kept: Math.min(m.available, p.amount + p.held) } }).filter(x => x.m.available > 0).sort((x, y) => y.free - x.free)
  const [open, setOpen] = useState(''), [at, setAt] = useState(0), step = 10 * 10 ** digits(cur)
  const take = (id: string, m: CategoryMonth, v: number) => { setOpen(''); ui.toast(`${money(v, cur)} taken back`, s.write([setAssigned(month, id, m.assigned - v, cur)])); if (v === missing) onClose() }
  return <Sheet title="Cover the shortfall" sub="Take money back from categories with money left" onClose={onClose}><div className="entry"><b className={`num ${missing ? 'neg' : ''}`}>{money(-missing, cur)}</b></div>
    <ul className="card fund">{rows.map(({ c, m, free, kept }) => { const full = Math.min(free, missing || free), steps = Math.ceil(full / step), on = open === c.id && missing > 0, v = on ? Math.min(at * step, full) : full; return <li key={c.id} className={on ? 'sliding' : ''}><span className="name">{c.name}<small className="num">{money(m.available, cur)} available{kept > 0 && `, ${money(kept, cur)} needed for planned payments`}</small></span>{free > 0 && <button className="give num" disabled={!missing} onClick={() => { if (on || steps < 2) take(c.id, m, v); else { setOpen(c.id); setAt(steps) } }}>Take {money(v, cur)}</button>}
      {on && <div className="slide"><input type="range" min={1} max={steps} value={Math.min(at, steps)} aria-label={`Amount from ${c.name}`} aria-valuetext={spoken(v, cur)} style={{ '--part': `${steps > 1 ? (Math.min(at, steps) - 1) / (steps - 1) * 100 : 100}%` } as CSSProperties} onChange={e => setAt(Number(e.target.value))} /><small className="num">{v < missing ? `${money(missing - v, cur)} still missing` : 'Covers the whole shortfall'}</small></div>}</li> })}</ul></Sheet>
}

function MonthSheet({ month, onPick, onClose }: { month: string; onPick: (m: string) => void; onClose: () => void }) {
  const [year, setYear] = useState(Number(month.slice(0, 4))), now = monthOf(today())
  return <Sheet small title="Month" onClose={onClose}><div className="stepper"><button className="icon-button" aria-label="Previous year" onClick={() => setYear(year - 1)}><Icon name="left" /></button><b>{year}</b><button className="icon-button" aria-label="Next year" onClick={() => setYear(year + 1)}><Icon name="right" /></button></div>
    <div className="months">{MONTHS.map((m, i) => { const v = `${year}-${String(i + 1).padStart(2, '0')}`; return <button key={m} aria-pressed={v === month} className={v === now ? 'now' : ''} onClick={() => onPick(v)}>{m}</button> })}</div><button className="plain center" onClick={() => onPick(now)}>Current month</button></Sheet>
}

function CategoryDetails({ c, month, onMove, onBudgeted }: { c: Category; month: string; onMove: () => void; onBudgeted?: () => void }) {
  const s = useStore(), b = s.budget(month), r = monthResult(b, month), m = r.cats.get(c.id) ?? EMPTY, cur = b.currency, x = status(c, m, month), [target, setTarget] = useState(false)
  const flows = b.flows.filter(f => f.categoryId === c.id && f.month === month).sort((p, q) => (p.date < q.date ? 1 : -1)), past = Array.from({ length: 6 }, (_, i) => addMonths(month, i - 5)), spent = past.map(p => Math.max(0, -(b.months.get(p)?.cats.get(c.id)?.activity ?? 0))), top = Math.max(1, ...spent)
  useEffect(() => setTarget(false), [c.id])
  return <>
    <div className="total"><span>Available</span><span className={`pill num ${x.tone}`}>{money(m.available, cur)}</span></div>
    {(x.need > 0 || x.over > 0) && <div className={`callout ${x.tone}`}><span>{x.text}</span><button onClick={() => (r.ready > 0 ? s.write([setAssigned(month, c.id, m.assigned + Math.min(x.need, r.ready), cur)]) : onMove())}>{r.ready > 0 ? `Budget ${money(Math.min(x.need, r.ready), cur)}` : 'Cover'}</button></div>}
    <dl><div><dt>Carried over</dt><dd><Money v={m.carry} c={cur} /></dd></div><div><dt>Budgeted</dt><dd>{onBudgeted ? <button className="link num" onClick={onBudgeted}>{money(m.assigned, cur)}</button> : <Money v={m.assigned} c={cur} />}</dd></div><div><dt>Activity</dt><dd className="num">{money(m.activity, cur)}</dd></div>{x.plan.amount > 0 && <div><dt>Planned</dt><dd className="num">{money(-x.plan.amount, cur)}</dd></div>}</dl>
    <button className="plain" onClick={onMove}><Icon name="swap" />Move money</button>
    {x.plan.list.length > 0 && <Section title={`Planned in ${monthLabel(month)}`}><ul className="mini">{x.plan.list.map(p => <li key={p.s.id + p.date}><span>{p.s.payee || (p.s.toAccountId ? `Transfer to ${s.data.account.get(p.s.toAccountId)!.name}` : 'Planned')}<small>{dateLabel(p.date)}, {REPEAT[p.s.every].toLowerCase()}</small></span><span className="num">{money(-p.amount, cur)}</span></li>)}</ul></Section>}
    <Section title="Goal">{target ? <TargetForm c={c} month={month} onDone={() => setTarget(false)} /> : <button className="plain" onClick={() => setTarget(true)}>{c.target ? describe(c.target, month) : 'Add a goal'}<Icon name={c.target ? 'edit' : 'plus'} /></button>}
      {!target && c.target && (x.muted || c.target.type !== 'bydate' || c.target.due) && <button className="plain" aria-pressed={x.muted} onClick={() => s.write([{ kind: 'category', id: c.id, patch: { muted: toggleMuted(c, month) } }])}>{x.muted ? `Unmute for ${monthLabel(month)}` : `Mute for ${monthLabel(month)}`}</button>}</Section>
    <Section title="Note"><NoteBox id="category-note" label={`Note for ${c.name}`} value={c.note ?? ''} onSave={note => s.write([{ kind: 'category', id: c.id, patch: { note } }])} /></Section>
    <Section title="Auto-budget" open={false}><AutoBudget month={month} only={c.id} /></Section>
    <Section title="Spending, six months"><div className="spark" role="img" aria-label={past.map((p, i) => `${monthLabel(p)}: ${spoken(spent[i], cur)}`).join(', ')}>{past.map((p, i) => <span key={p} title={`${monthLabel(p)}: ${spoken(spent[i], cur)}`}><i style={{ height: `${spent[i] / top * 78}%` }} className={p === month ? 'now' : ''} /><small>{MONTHS[Number(p.slice(5)) - 1]}</small></span>)}</div></Section>
    <Section title={`Transactions in ${monthLabel(month)}`} value={<span className="hint">{flows.length}</span>}>{flows.length ? <ul className="mini">{flows.map((f, i) => <li key={i}><span>{f.tx.payee}<small>{dateLabel(f.date)}</small></span><span className="num">{money(f.amount, cur)}</span></li>)}</ul> : <p className="empty">None.</p>}</Section>
  </>
}

const describe = (t: Target, month: string) => {
  const a = money(t.amount, t.currency)
  return t.type === 'monthly' ? `Set aside ${a} each month` : t.type === 'refill' ? `Refill up to ${a} each month` : t.type === 'weekly' ? `Set aside ${a} every ${DAYS[(t.weekday ?? 1) - 1]}` : `Reach ${a}${t.due ? ` by ${monthLabel(dueMonth(t, month))}` : ''}${t.due && t.every ? `, every ${t.every} months` : ''}`
}
function TargetForm({ c, month, onDone }: { c: Category; month: string; onDone: () => void }) {
  const s = useStore(), cur = s.budget(month).currency, t = c.target
  const [type, setType] = useState<TargetType>(t?.type ?? 'monthly'), [amount, setAmount] = useState<number | null>(t ? convert(t.amount, t.currency, cur, today(), s.rates) : null)
  const [weekday, setWeekday] = useState(t?.weekday ?? 1), [due, setDue] = useState(t?.due ?? addMonths(month, 6)), [every, setEvery] = useState(t?.every ?? 0), [dated, setDated] = useState(!t || t.type !== 'bydate' || !!t.due)
  const save = (value: Target | null) => { s.write([{ kind: 'category', id: c.id, patch: { target: value } }]); onDone() }
  return (
    <div className="panel">
      <Field label="Type"><select id="target-type" value={type} onChange={e => setType(e.target.value as TargetType)}><option value="bydate">Reach an amount</option><option value="monthly">Set aside each month</option><option value="refill">Refill each month</option>{t?.type === 'weekly' && <option value="weekly">Set aside each week</option>}</select></Field>
      <Field label="Amount"><AmountInput id="target-amount" value={amount} currency={cur} onChange={setAmount} /></Field>
      {type === 'weekly' && <Field label="Weekday"><select id="target-day" value={weekday} onChange={e => setWeekday(Number(e.target.value))}>{DAYS.map((d, i) => <option key={d} value={i + 1}>{d}</option>)}</select></Field>}
      {type === 'bydate' && <Field label="When"><select id="target-when" value={dated ? 'month' : 'any'} onChange={e => setDated(e.target.value === 'month')}><option value="month">By a month</option><option value="any">No date</option></select></Field>}
      {type === 'bydate' && dated && <><MonthField label="Due" value={due} onChange={setDue} /><Field label="Repeat"><select id="target-every" value={every} onChange={e => setEvery(Number(e.target.value))}><option value={0}>Once</option><option value={3}>Every 3 months</option><option value={6}>Every 6 months</option><option value={12}>Every year</option>{![0, 3, 6, 12].includes(every) && <option value={every}>Every {every} months</option>}</select></Field></>}
      <button className="primary" data-missing="Enter an amount." disabled={!amount || amount <= 0} onClick={() => save({ type, amount: amount!, currency: cur, ...(type === 'weekly' ? { weekday } : {}), ...(type === 'bydate' ? (dated ? { due, every } : { every: 0 }) : {}) })}>Save goal</button>
      {t && <button className="danger" onClick={() => save(null)}>Remove goal</button>}
    </div>
  )
}
export function MonthField({ label, value, onChange }: { label: string; value: string; onChange: (m: string) => void }) {
  const y = Number(value.slice(0, 4)), now = Number(monthOf(today()).slice(0, 4)), first = Math.min(y, now - 5)
  return <div className="field"><span>{label}</span><span className="pair"><select aria-label={`${label}: month`} value={value.slice(5)} onChange={e => onChange(`${y}-${e.target.value}`)}>{MONTHS.map((m, i) => <option key={m} value={String(i + 1).padStart(2, '0')}>{m}</option>)}</select>
    <select aria-label={`${label}: year`} value={y} onChange={e => onChange(`${e.target.value}-${value.slice(5)}`)}>{Array.from({ length: now + 15 - first }, (_, i) => first + i).map(n => <option key={n}>{n}</option>)}</select></span></div>
}

// Order of all groups with their categories
type Order = { id: string; cats: string[] }[]
const placeCategory = (o: Order, id: string, group: string, at: number): Order => o.map(g => { const cats = g.cats.filter(c => c !== id); if (g.id === group) cats.splice(at, 0, id); return { id: g.id, cats } })

// Adding, renaming, ordering, hiding and deleting groups and categories
function CategoriesSheet({ onClose }: { onClose: () => void }) {
  const s = useStore(), ui = useUi(), all = orderedCategories(s.data, true), box = useRef<HTMLDivElement>(null), [draft, setDraft] = useState<Order | null>(null), [held, setHeld] = useState('')
  const stored: Order = all.map(g => ({ id: g.group.id, cats: g.cats.map(c => c.id) })), order = draft ?? stored, latest = useRef(order)
  latest.current = order
  const put = (kind: 'group' | 'category', id: string, patch: Record<string, unknown>) => s.write([{ kind, id, patch }])
  // Writes only positions that differ
  const save = (o: Order) => {
    const changes: Change[] = []
    o.forEach((g, i) => { if (s.data.group.get(g.id)?.sort !== i) changes.push({ kind: 'group', id: g.id, patch: { sort: i } }); g.cats.forEach((id, j) => { const c = s.data.category.get(id); if (c?.sort !== j || c.groupId !== g.id) changes.push({ kind: 'category', id, patch: { sort: j, groupId: g.id } }) }) })
    if (changes.length) s.write(changes)
  }
  const middle = (e: Element) => { const r = e.getBoundingClientRect(); return r.top + r.height / 2 }, rows = (q: string) => [...box.current!.querySelectorAll<HTMLElement>(q)]
  // New order for a pointer height: the held entry follows the last one whose middle lies above the pointer
  const place = (o: Order, id: string, group: boolean, y: number): Order => {
    if (group) { const rest = o.filter(g => g.id !== id), above = rows('.edit-group').filter(e => e.dataset.id !== id && middle(e) < y).length; return [...rest.slice(0, above), o.find(g => g.id === id)!, ...rest.slice(above)] }
    const last = rows('.edit-row').filter(e => e.dataset.id !== id && middle(e) < y).at(-1), to = last?.dataset.group ?? o[0].id, cats = o.find(g => g.id === to)!.cats.filter(c => c !== id)
    return placeCategory(o, id, to, last && last.dataset.id !== to ? cats.indexOf(last.dataset.id!) + 1 : 0)
  }
  const drag = (e: ReactPointerEvent, id: string, group: boolean) => {
    if (e.button) return
    const scroller = box.current!.closest('.body')!, before = JSON.stringify(latest.current)
    let y = e.clientY, moved = false
    e.preventDefault(); (e.currentTarget as HTMLElement).focus(); setHeld(id)
    const step = () => { const next = place(latest.current, id, group, y); if (JSON.stringify(next) !== JSON.stringify(latest.current)) { moved = true; latest.current = next; setDraft(next) } }
    // Scrolls while the pointer is near the upper or lower edge
    const timer = setInterval(() => { const r = scroller.getBoundingClientRect(), by = y < r.top + 50 ? -9 : y > r.bottom - 50 ? 9 : 0; if (by) { scroller.scrollTop += by; step() } }, 16)
    const move = (m: PointerEvent) => { y = m.clientY; step() }
    const end = (m: PointerEvent) => { clearInterval(timer); removeEventListener('pointermove', move); removeEventListener('pointerup', end); removeEventListener('pointercancel', end); if (m.type === 'pointerup' && moved && JSON.stringify(latest.current) !== before) save(latest.current); setDraft(null); setHeld('') }
    addEventListener('pointermove', move); addEventListener('pointerup', end); addEventListener('pointercancel', end)
  }
  // Arrow keys move the entry of the focused handle, categories also into the neighboring group
  const key = (e: KeyboardEvent<HTMLButtonElement>, id: string, group: boolean) => {
    const by = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0
    if (!by) return
    e.preventDefault()
    const button = e.currentTarget, gi = order.findIndex(g => (group ? g.id === id : g.cats.includes(id))), g = order[gi], at = g.cats.indexOf(id) + by, next = order[gi + by]
    if (group) { if (!next) return; const o = [...order]; o[gi] = next; o[gi + by] = g; save(o) } else if (at >= 0 && at < g.cats.length) save(placeCategory(order, id, g.id, at)); else if (next) save(placeCategory(order, id, next.id, by < 0 ? next.cats.length : 0))
    setTimeout(() => (button.isConnected ? button : box.current?.querySelector<HTMLElement>(`.edit-row[data-id="${id}"] .handle`))?.focus())
  }
  const remove = (id: string, name: string) => {
    const used = [...s.data.tx.values()].filter(t => !t.deleted && (t.categoryId === id || t.splits?.some(p => p.categoryId === id))).length
    ui.toast(`${name} deleted${used ? `. ${used} transactions now need a category` : ''}`, put('category', id, { deleted: true }), 'deleted')
  }
  const handle = (id: string, name: string, group: boolean) => <button className="handle" aria-label={`Move ${name}`} title="Drag, or use the arrow keys" onPointerDown={e => drag(e, id, group)} onKeyDown={e => key(e, id, group)}><Icon name="drag" /></button>
  return (
    <Sheet title="Edit categories" sub="Drag the handle to change the order or the group" onClose={onClose}>
      <div className="edit-groups" ref={box}>{order.map(({ id: gid, cats }) => { const group = s.data.group.get(gid)!; return (
        <div className={`edit-group ${held === gid ? 'held' : ''}`} key={gid} data-id={gid}>
          <div className="edit-row strong" data-id={gid} data-group={gid}><input aria-label="Group name" defaultValue={group.name} onBlur={e => e.target.value.trim() && e.target.value !== group.name && put('group', gid, { name: e.target.value.trim() })} />
            <Tools name={group.name} hidden={!!group.hidden} hide={() => put('group', gid, { hidden: !group.hidden })} remove={cats.length ? undefined : () => ui.toast(`${group.name} deleted`, put('group', gid, { deleted: true }), 'deleted')} />{handle(gid, group.name, true)}</div>
          {cats.map(id => { const c = s.data.category.get(id)!; return <div className={`edit-row ${held === id ? 'held' : ''}`} key={id} data-id={id} data-group={gid}><input aria-label="Category name" defaultValue={c.name} onBlur={e => e.target.value.trim() && e.target.value !== c.name && put('category', id, { name: e.target.value.trim() })} />
            <Tools name={c.name} hidden={!!c.hidden} hide={() => put('category', id, { hidden: !c.hidden })} remove={() => remove(id, c.name)} />{handle(id, c.name, false)}</div> })}
          <AddName label={`Add to ${group.name}`} onAdd={name => put('category', newId(), { name, groupId: gid, sort: cats.length, target: null })} />
        </div>) })}</div>
      <AddName label="Add group" onAdd={name => put('group', newId(), { name, sort: all.length })} />
    </Sheet>
  )
}
// Hide and delete appear only after a tap on the dots
const Tools = ({ name, hidden, hide, remove }: { name: string; hidden: boolean; hide: () => void; remove?: () => void }) => {
  const [open, setOpen] = useState(false), ref = useRef<HTMLSpanElement>(null)
  useAway(ref, open, () => setOpen(false))
  return <span className="tools" ref={ref}>{open ? <><button onClick={() => { setOpen(false); hide() }}>{hidden ? 'Show' : 'Hide'}</button>{remove && <button className="red" onClick={() => { setOpen(false); remove() }}>Delete</button>}</> : hidden && <small>Hidden</small>}
    <button aria-label={`Options for ${name}`} aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="dots" /></button></span>
}
const AddName = ({ label, onAdd }: { label: string; onAdd: (name: string) => void }) => {
  const [v, setV] = useState('')
  return <form className="add" onSubmit={e => { e.preventDefault(); if (v.trim()) { onAdd(v.trim()); setV('') } }}><input aria-label={label} placeholder={label} value={v} onChange={e => setV(e.target.value)} /><button aria-label={label} disabled={!v.trim()}><Icon name="plus" /></button></form>
}
