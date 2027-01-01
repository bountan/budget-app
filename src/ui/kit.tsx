// Shared interface elements.
import { CSSProperties, Fragment, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent, ReactNode, createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { BAR, followKeyboard } from './viewport'
import { flushSync } from 'react-dom'
import { digits, editable, money, parseAmount, symbol, typeCents } from '../core/money'
import { Data, INCOME, live } from '../core/types'
import { orderedCategories } from '../core/targets'
import type { Backend } from '../data/backend'
import { Change, store } from '../data/store'
import type { Sync } from '../data/sync'
import { LEAVES } from './leaves'

export const useStore = () => { useSyncExternalStore(store.subscribe, () => `${store.version}|${store.tick}`); return store }

const PATHS: Record<string, string> = {
  plan: 'M4 7h16v12H4zM7 4h10M12 10.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 0 0 0-5', list: 'M4 6h16M4 12h16M4 18h10', bank: 'M3 9l9-5 9 5zM5 9v9M10 9v9M14 9v9M19 9v9M3 20h18',
  chart: 'M5 20v-7M12 20V5M19 20v-11', plus: 'M12 5v14M5 12h14', close: 'M6 6l12 12M18 6L6 18', left: 'M15 5l-7 7 7 7', right: 'M9 5l7 7-7 7', down: 'M5 9l7 7 7-7', up: 'M5 15l7-7 7 7',
  undo: 'M9 7L4 12l5 5M4 12h10a6 6 0 0 1 6 6', redo: 'M15 7l5 5-5 5M20 12H10a6 6 0 0 0-6 6', filter: 'M4 5h16l-6 8v6l-4-2v-4z', pie: 'M12 4a8 8 0 1 0 0 16a8 8 0 0 0 0-16M12 4v8l5.5 5.5', cal: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4', grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z', wallet: 'M4 7h16v12H4zM4 7l11-4v4M15 13h2', receipt: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6', user: 'M12 4a4 4 0 1 0 0 8a4 4 0 0 0 0-8M4 21c0-5 4-7 8-7s8 2 8 7', folder: 'M3 6h6l2 2h10v11H3z', note: 'M6 3h9l4 4v14H6zM9 12h6M9 16h6', edit: 'M4 20h4L20 8l-4-4L4 16z', split: 'M12 21v-8L5 5M12 13l7-8M5 10V5h5M14 5h5v5', back: 'M20 6H9l-6 6 6 6h11zM12 10l4 4M16 10l-4 4',
  dots: 'M6 12v.1M12 12v.1M18 12v.1', menu: 'M4 6h16M4 12h16M4 18h16', lines: 'M9 6h11M9 12h11M9 18h11M4.5 6v.1M4.5 12v.1M4.5 18v.1', ring: 'M12 4a8 8 0 1 0 0 16a8 8 0 0 0 0-16M12 9a3 3 0 1 0 0 6a3 3 0 0 0 0-6M12 4v5M14.6 13.5l4.3 2.6', hbars: 'M5 4v16M5 7h13M5 12h8M5 17h4', radial: 'M12 4a8 8 0 1 0 0 16a8 8 0 0 0 0-16M12 3v18M3 12h18M12 8a4 4 0 1 0 0 8a4 4 0 0 0 0-8', info: 'M12 4a8 8 0 1 0 0 16a8 8 0 0 0 0-16M12 11v5M12 8v.1', alert: 'M12 4a8 8 0 1 0 0 16a8 8 0 0 0 0-16M12 8v5M12 16v.1', target: 'M12 4a8 8 0 1 0 0 16a8 8 0 0 0 0-16M12 9a3 3 0 1 0 0 6a3 3 0 0 0 0-6', repeat: 'M17 3l3 3-3 3M20 6H8a4 4 0 0 0-4 4v1M7 21l-3-3 3-3M4 18h12a4 4 0 0 0 4-4v-1', trend: 'M3 17l6-6 4 4 8-8M15 7h6v6', tag: 'M4 4h8l8 8-8 8-8-8zM8 8v.1', scale: 'M12 4v16M8 20h8M5 7h14M5 7l-3 7h6zM19 7l-3 7h6z', pig: 'M4 12a6 5 0 0 1 6-5h5l3-2v4l2 2v3h-2l-2 2v3h-3v-2h-3v2H7v-3a5 5 0 0 1-3-4', glass: 'M7 4h10M7 20h10M8 4c0 5 8 6 8 8s-8 3-8 8M16 4c0 5-8 6-8 8s8 3 8 8', clock: 'M12 4a8 8 0 1 0 0 16a8 8 0 0 0 0-16M12 8v4l3 2', bars: 'M5 20V9h3v11zM11 20V4h3v16zM17 20v-8h3v8z', delta: 'M4 12h16M7 12V6M12 12v6M17 12V4', layers: 'M12 4l8 4-8 4-8-4zM4 12l8 4 8-4M4 16l8 4 8-4', updown: 'M8 9l4-4 4 4M8 15l4 4 4-4',
  drag: 'M9 6h.1M15 6h.1M9 12h.1M15 12h.1M9 18h.1M15 18h.1', camera: 'M4 8h4l2-3h4l2 3h4v11H4zM12 10a3.5 3.5 0 1 0 0 7a3.5 3.5 0 0 0 0-7', lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3', share: 'M12 15V4M8 8l4-4 4 4M5 13v7h14v-7', tick: 'M5 4h14v16H5zM8.5 12l2.5 2.5 4.5-5',
  gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4', bolt: 'M13 3L5 14h6l-1 7 8-11h-6z', swap: 'M7 4L3 8l4 4M3 8h14M17 12l4 4-4 4M21 16H7', search: 'M11 5a6 6 0 1 0 0 12a6 6 0 0 0 0-12M20 20l-4.5-4.5', check: 'M5 12l5 5 9-10',
}
export const Icon = ({ name }: { name: string }) => <svg className={name in LEAVES ? 'icon leaf' : 'icon'} viewBox="0 0 24 24" aria-hidden="true">{LEAVES[name] ?? <path d={PATHS[name]} />}</svg>

// Bottom sheet on phones, centered dialog on wide screens
// page fills the whole screen on phones, with Cancel in place of the cross
export function Sheet({ title, onClose, children, action, foot, sub, small, page }: { title: string; small?: boolean; page?: boolean; sub?: string; onClose: () => void; children: ReactNode; action?: ReactNode; foot?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null), close = useRef(onClose), [missing, setMissing] = useState('')
  close.current = onClose
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null, ring = !!before?.matches(':focus-visible'), el = ref.current!
    el.focus()
    const release = page ? followKeyboard(el.parentElement!, el.querySelector<HTMLElement>(':scope > .body')!) : null
    // Enter in a field triggers the main button. Forms submit by themselves.
    const enter = (e: KeyboardEvent) => {
      const field = e.target as HTMLInputElement
      if (field.tagName !== 'INPUT' || /^(checkbox|radio|file|color|button)$/.test(field.type) || field.closest('form')) return
      const find = () => [field.closest('.panel'), el.querySelector(':scope > footer'), el.querySelector(':scope > .body')].map(x => x?.querySelector<HTMLButtonElement>('button.primary:not([type=button])')).find(Boolean)
      if (!find() || find()!.dataset.enter === 'off') return
      e.preventDefault()
      // Leaving the field first applies its pending value
      field.blur()
      setTimeout(() => { const b = find(); if (b?.disabled) { setMissing(b.dataset.missing ?? 'Required information is missing.'); field.focus() } else b?.click() })
    }
    const key = (e: KeyboardEvent) => {
      const open = document.querySelectorAll('.sheet')
      if (open[open.length - 1] !== el || document.querySelector('.lock')) return
      if (e.key === 'Escape') close.current()
      if (e.key === 'Enter' && !e.defaultPrevented && !e.isComposing && !e.repeat) enter(e)
      if (e.key !== 'Tab') return
      const f = [...el.querySelectorAll<HTMLElement>('button,input,select,textarea,summary,a[href]')].filter(x => !x.hasAttribute('disabled')), a = document.activeElement
      if (e.shiftKey && (a === f[0] || a === el)) { e.preventDefault(); f.at(-1)?.focus() } else if (!e.shiftKey && a === f.at(-1)) { e.preventDefault(); f[0]?.focus() }
    }
    document.addEventListener('keydown', key)
    return () => { release?.(); document.removeEventListener('keydown', key); if (!before?.isConnected) return; if (!ring) { before.dataset.quiet = ''; before.addEventListener('blur', () => delete before.dataset.quiet, { once: true }) } before.focus?.() }
  }, [])
  return (
    <div className="veil" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className={`sheet ${small ? 'small' : ''} ${page ? 'page' : ''}`} role="dialog" aria-modal="true" aria-label={title} ref={ref} tabIndex={-1}>
        <header><div><h2>{title}</h2>{sub && <small>{sub}</small>}</div>{action}<button className="icon-button" aria-label="Close" onClick={onClose}><Icon name="close" />{page && <span>Cancel</span>}</button></header>
        <div className="body" onInput={() => missing && setMissing('')}>{children}{missing && <p className="note bad" role="alert">{missing}</p>}</div>
        {foot && <footer>{foot}</footer>}
      </div>
    </div>
  )
}

export const Field = ({ label, children, hint, icon }: { label: string; children: ReactNode; hint?: ReactNode; icon?: string }) =>
  <label className="field">{icon && <Icon name={icon} />}<span>{label}</span>{children}{hint && <small>{hint}</small>}</label>

// Wide screens show details beside the content instead of in a sheet
const wideQuery = matchMedia('(min-width: 1000px)')
export const useWide = () => useSyncExternalStore(f => { wideQuery.addEventListener('change', f); return () => wideQuery.removeEventListener('change', f) }, () => wideQuery.matches)

// Text input that reports a valid integer amount, or null while the text is not a number.
// On phones the typed digits are cents. Pasted text is read as a normal amount.
export function AmountInput({ value, currency, onChange, onCommit, id, big, label }: { value: number | null; currency: string; onChange?: (v: number | null) => void; onCommit?: (v: number) => void; id: string; big?: boolean; label?: string }) {
  const show = (v: number | null) => (v === null ? '' : editable(v, currency)), [text, setText] = useState(show(value)), typed = useRef(value), cents = !useWide(), input = useRef<HTMLInputElement>(null)
  // The cursor stays behind the last digit after the text was formatted
  useLayoutEffect(() => { const el = input.current; if (cents && el && el === document.activeElement && typed.current !== null) el.setSelectionRange(el.value.length, el.value.length) }, [text])
  const type = (raw: string, kind = '') => {
    const pasted = kind.startsWith('insertFrom') ? parseAmount(raw, currency) : null, t = !cents ? raw : pasted !== null ? editable(pasted, currency) : typeCents(raw, currency, kind.startsWith('delete')), v = parseAmount(t, currency)
    setText(t); typed.current = v; onChange?.(v)
  }
  useEffect(() => { if (value !== typed.current) { typed.current = value; setText(show(value)) } }, [value, currency])
  const commit = () => { const v = parseAmount(text, currency); if (onCommit && v !== null && v !== value) onCommit(v); else if (v === null && onCommit) setText(show(value)) }
  return (
    <span className={`amount ${big ? 'big' : ''}`} style={{ '--len': [...(text || '0.00')].reduce((n, x) => n + (/\d/.test(x) ? 1 : 0.5), 0) } as CSSProperties} onClick={e => { if (e.target !== input.current) input.current?.focus() }}><i>{symbol(currency)}</i>
      <input id={id} aria-label={label} ref={input} inputMode={cents ? 'numeric' : 'decimal'} autoComplete="off" placeholder={digits(currency) ? '0.00' : '0'} value={text} onFocus={e => e.target.select()}
        onChange={e => type(e.target.value, (e.nativeEvent as InputEvent).inputType)}
        onBlur={commit} onKeyDown={e => { if (e.key === 'Enter' && onCommit) (e.target as HTMLElement).blur() }} />
    </span>
  )
}

// Field with a list: typing filters it, a tap or the arrow keys choose.
// value is the id of an option, or with free any text, for which the options are suggestions.
export interface Option { id: string; name: string; group?: string }
const fold = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim(), SHOWN = 80
export function Combo({ id, label, value, options, onChange, free, onDone, placeholder }: { id: string; label?: string; value: string; options: Option[]; onChange: (v: string) => void; free?: boolean; onDone?: (text: string) => void; placeholder?: string }) {
  // Text typed since the field was entered, null before the first change
  const [typed, setTyped] = useState<string | null>(null), [open, setOpen] = useState(false), [at, setAt] = useState(-1), input = useRef<HTMLInputElement>(null), list = useRef<HTMLUListElement>(null), wide = useWide()
  const text = free ? value : typed ?? options.find(o => o.id === value)?.name ?? '', q = typed === null ? '' : fold(text)
  // Names that start with the text come first, then words that start with it, then other parts, then groups
  const rank = (o: Option) => { const n = fold(o.name); return n.startsWith(q) ? 0 : n.split(/[^\p{L}\p{N}]+/u).some(w => w.startsWith(q)) ? 1 : n.includes(q) ? 2 : o.group && fold(o.group).includes(q) ? 3 : 4 }
  const found = !open ? [] : q ? options.map(o => ({ o, r: rank(o) })).filter(x => x.r < 4).sort((x, y) => x.r - y.r).map(x => x.o) : options, same = free && found.length === 1 && found[0].name === text
  const fits = same ? [] : free ? found.slice(0, SHOWN) : found, mark = at >= 0 ? at : !free && q && fits.length ? 0 : -1, shown = open && (fits.length > 0 || (!free && !!q))
  const close = () => { setOpen(false); setTyped(null); setAt(-1) }
  // The field is inside a label. Safari would focus it again after a choice because the chosen entry no longer exists, so the click must not reach the label.
  // A choice by tap or click ends the entry and closes the keyboard. After a choice by key the next Enter saves the form.
  const pick = (o: Option, keys = false) => { flushSync(() => { onChange(o.id); close() }); if (free) onDone?.(o.name); if (!wide || !keys) input.current?.blur() }
  const leave = () => {
    // An emptied field removes the choice, a complete name chooses it, other text is discarded
    if (!free && typed !== null) { const o = options.find(x => fold(x.name) === q); if (!q) onChange(''); else if (o && fold(options.find(x => x.id === value)?.name ?? '') !== q) onChange(o.id) }
    close(); if (free) onDone?.(value)
  }
  const key = (e: ReactKeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (!shown) setOpen(true); else if (fits.length) setAt((mark + (e.key === 'ArrowDown' ? 1 : mark < 0 ? 0 : -1) + fits.length) % fits.length) }
    // On phones Enter always ends the entry: with the marked name, otherwise with the text as typed
    else if (e.key === 'Enter' && !wide) { e.preventDefault(); if (shown && fits[mark] && (at >= 0 || q)) pick(fits[mark], true); else input.current?.blur() }
    else if (e.key === 'Enter' && shown && (fits[mark] || !free) && (at >= 0 || q)) { e.preventDefault(); if (fits[mark]) pick(fits[mark], true) }
    else if (e.key === 'Tab' && shown && fits[mark] && (at >= 0 || !free)) pick(fits[mark], true)
    else if (e.key === 'Escape' && shown) { e.stopPropagation(); e.nativeEvent.stopImmediatePropagation(); close() }
  }
  // The list fits between the field and the keyboard. On phones the field moves to the top of the form first.
  useLayoutEffect(() => {
    const el = input.current, ul = list.current, view = window.visualViewport
    if (!shown || !el || !ul) return
    // The bar that iOS shows above the keyboard can lie over the visible area
    const fit = () => { const end = !view ? innerHeight : view.offsetTop + view.height - (Math.max(innerHeight, document.documentElement.clientHeight) - view.height > 120 ? BAR : 0); ul.style.maxHeight = `${Math.min(340, Math.max(132, end - el.getBoundingClientRect().bottom - 12))}px` }
    const body = el.closest<HTMLElement>('.sheet .body'), narrow = !!body && !matchMedia('(min-width:1000px)').matches, place = () => { if (narrow) body.scrollTop += el.getBoundingClientRect().top - body.getBoundingClientRect().top - 30; fit(); if (!body?.closest('.page') || !narrow) { if (body || wide) ul.scrollIntoView({ block: 'nearest' }) } }
    // Free space below the form lets a field near its end move up as well. After the entry the form returns to its position.
    const start = body?.scrollTop ?? 0
    if (narrow) body.style.paddingBottom = '60vh'
    place(); view?.addEventListener('resize', place); view?.addEventListener('scroll', place)
    // iOS can scroll to the field once more after the keyboard has opened. A touch by the user ends the correction.
    let touched = false
    const touch = () => { touched = true }, late = [120, 400].map(ms => setTimeout(() => { if (!touched) place() }, ms))
    document.addEventListener('touchstart', touch, { passive: true })
    const now = ul.querySelector<HTMLElement>('[aria-current]'); if (now) ul.scrollTop = now.offsetTop - ul.clientHeight / 2
    return () => { view?.removeEventListener('resize', place); view?.removeEventListener('scroll', place); late.forEach(clearTimeout); document.removeEventListener('touchstart', touch); if (narrow) setTimeout(() => { if (body.querySelector('.combo-list')) return; body.style.paddingBottom = ''; if (!body.contains(document.activeElement)) body.scrollTop = start }, 250) }
  }, [shown])
  useEffect(() => { if (at >= 0) list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' }); else if (q && list.current) list.current.scrollTop = 0 }, [at, q])
  return <span className="combo"><input id={id} ref={input} role="combobox" aria-label={label} aria-expanded={shown} aria-controls={`${id}-list`} aria-autocomplete="list" autoComplete="off" autoCorrect="off" spellCheck={false} placeholder={placeholder} size={Math.max(8, (text || placeholder || '').length + 1)} value={text} onKeyDown={key}
    onFocus={e => { setOpen(true); if (!free) e.target.select() }} onClick={() => setOpen(true)} onBlur={leave} onChange={e => { setOpen(true); setAt(-1); setTyped(e.target.value); if (free) onChange(e.target.value) }} />
    {shown && <ul className="combo-list" id={`${id}-list`} role="listbox" ref={list} onPointerDown={e => e.preventDefault()} onMouseDown={e => e.preventDefault()}>
      {fits.map((o, i) => <Fragment key={o.id}>{!q && o.group && o.group !== fits[i - 1]?.group && <li className="combo-group" role="presentation">{o.group}</li>}
        <li role="option" aria-selected={i === mark} aria-current={!free && o.id === value ? true : undefined}><button type="button" tabIndex={-1} onClick={e => { e.preventDefault(); pick(o) }}><span>{o.name}</span>{q && o.group && <small>{o.group}</small>}</button></li></Fragment>)}
      {!fits.length && <li className="combo-group">Nothing found</li>}</ul>}</span>
}
export function CategorySelect({ data, value, onChange, id, income = true, label }: { data: Data; value: string | null; onChange: (v: string | null) => void; id: string; income?: boolean; label?: string }) {
  const options = [...(income ? [{ id: INCOME, name: 'Income: Ready to budget' }] : []), ...orderedCategories(data).flatMap(({ group, cats }) => cats.map(c => ({ id: c.id, name: c.name, group: group.name })))]
  // A hidden category stays visible in the entries that use it
  const own = value && !options.some(o => o.id === value) ? data.category.get(value) : undefined
  return <Combo id={id} label={label} placeholder="Select category" value={value ?? ''} options={own && !own.deleted ? [...options, { id: own.id, name: own.name, group: data.group.get(own.groupId)?.name }] : options} onChange={v => onChange(v || null)} />
}
// Payee with the names in use, the latest first
export function PayeeField({ data, ...rest }: { data: Data; id: string; value: string; onChange: (v: string) => void; onDone?: (v: string) => void }) {
  const options = useMemo(() => [...new Set(live(data.tx).filter(t => t.payee && !t.starting).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)).map(t => t.payee))].map(name => ({ id: name, name })), [])
  return <Combo free options={options} {...rest} />
}
export const Segments = <T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) =>
  <div className="segments" role="group" aria-label={label}>{options.map(([v, text]) => <button type="button" key={v} aria-pressed={v === value} onClick={() => onChange(v)}>{text}</button>)}</div>

export const Money = ({ v, c }: { v: number; c: string }) => <span className={`num ${v < 0 ? 'neg' : ''}`}>{money(v, c)}</span>

// Device storage, sync and rate loading. Absent in the preview.
export interface Services { backend: Backend; sync: Sync; refreshRates: (extra?: string[], force?: boolean, since?: string) => Promise<void>; rateError: () => string
  budgets: { open: (id: string) => Promise<void>; create: (name: string, changes: Change[], notice?: string) => Promise<void>; remove: (id: string) => Promise<void> }
}
export const ServicesContext = createContext<Services | null>(null)
export const useServices = () => useContext(ServicesContext)

// Short message with an optional undo step
export interface Ui { toast: (text: string, undo?: Change[] | (() => void)) => void }
export const UiContext = createContext<Ui>({ toast: () => {} })
export const useUi = () => useContext(UiContext)

// Note that is stored when the field is left
export function NoteBox({ id, value, label, onSave }: { id: string; value: string; label: string; onSave: (v: string) => void }) {
  const [text, setText] = useState(value), last = useRef(text), save = useRef(onSave), stored = useRef(value)
  last.current = text; save.current = onSave
  useEffect(() => { if (value !== stored.current) { stored.current = value; setText(value) } }, [value])
  const store = () => { const v = last.current.trim(); if (v !== stored.current) { stored.current = v; save.current(v) } }
  // Closing a dialog removes the field without leaving it first
  useEffect(() => () => store(), [])
  return <textarea id={id} aria-label={label} placeholder="Add a note" rows={Math.min(8, Math.max(2, text.split('\n').length))} value={text} onChange={e => setText(e.target.value)} onBlur={store} />
}

export async function saveFile(name: string, content: string | Uint8Array<ArrayBuffer>, type: string) {
  const f = new File([content], name, { type })
  // Installed iPhone apps save files through the share menu
  if (navigator.maxTouchPoints > 1 && navigator.canShare?.({ files: [f] }) && !matchMedia('(pointer: fine)').matches) { try { await navigator.share({ files: [f] }) } catch (e) { if ((e as Error).name !== 'AbortError') throw e } return }
  const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000)
}

// Handle on the edge of the side panel. The width is kept per device; a double click restores the original one.
const SIDE = 'budget-side', SIDE_WIDTH = 312, SIDE_MAX = 720
const sideWidth = () => { try { return Number(localStorage.getItem(SIDE)) || SIDE_WIDTH } catch { return SIDE_WIDTH } }
const showSide = (w: number) => document.documentElement.style.setProperty('--side', `${w}px`)
showSide(sideWidth())
export function SideHandle() {
  const [width, setWidth] = useState(sideWidth), [held, setHeld] = useState(false)
  // The main column keeps at least 460 px, as in the style sheet
  const fit = (w: number, box: Element) => Math.round(Math.max(SIDE_WIDTH - 32, Math.min(w, SIDE_MAX, Math.max(SIDE_WIDTH, box.clientWidth - 460))))
  const put = (w: number, keep = true) => { showSide(w); setWidth(w); if (keep) try { localStorage.setItem(SIDE, String(w)) } catch { /* The width then lasts until the app is closed */ } }
  const drag = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button) return
    const el = e.currentTarget, box = el.parentElement!, right = box.getBoundingClientRect().right
    e.preventDefault(); el.setPointerCapture(e.pointerId); setHeld(true)
    let w = width
    const move = (m: PointerEvent) => { w = fit(right - m.clientX, box); put(w, false) }
    const end = () => { el.removeEventListener('pointermove', move); el.removeEventListener('lostpointercapture', end); setHeld(false); put(w) }
    el.addEventListener('pointermove', move); el.addEventListener('lostpointercapture', end)
  }
  return <div className={`side-handle ${held ? 'held' : ''}`} role="separator" aria-orientation="vertical" aria-label="Width of the side panel" aria-valuenow={width} aria-valuemin={SIDE_WIDTH - 32} aria-valuemax={SIDE_MAX} tabIndex={0} onPointerDown={drag} onDoubleClick={() => put(SIDE_WIDTH)}
    onKeyDown={e => { const by = e.key === 'ArrowLeft' ? 20 : e.key === 'ArrowRight' ? -20 : 0; if (by) { e.preventDefault(); put(fit(width + by, e.currentTarget.parentElement!)) } }} />
}
