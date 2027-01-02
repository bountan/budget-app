// Shared interface elements.
import { CSSProperties, Fragment, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent, ReactNode, createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { BAR, followKeyboard } from './viewport'
import { flushSync } from 'react-dom'
import { digits, editable, isSum, parseAmount, sumOf, symbol, typeSum } from '../core/money'
import { conceal, money, useConcealed } from './amounts'
import { Data, INCOME, live } from '../core/types'
import { orderedCategories } from '../core/targets'
import type { Backend } from '../data/backend'
import { Change, store } from '../data/store'
import type { Sync } from '../data/sync'
import { CROWNS, SIGNS } from './signs'

export const useStore = () => { useSyncExternalStore(store.subscribe, () => `${store.version}|${store.tick}`); return store }

// The style sheet decides where the circle is visible
export const Icon = ({ name }: { name: string }) => <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">{CROWNS[name] && <circle className="crown" cx={CROWNS[name][0]} cy={CROWNS[name][1]} r="9.6" />}<path d={SIGNS[name]} fill={name === 'dots' ? 'currentColor' : undefined} /></svg>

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
    // The entry form on wide screens also saves from a closed selection list, the type of entry and the form itself.
    const closed = (x: HTMLElement) => x.tagName === 'SELECT' && !(CSS.supports('selector(:open)') && x.matches(':open'))
    const enter = (e: KeyboardEvent) => {
      const field = e.target as HTMLInputElement
      if (!(page && wideQuery.matches && (field === el || field === document.body || closed(field) || field.closest('.mode'))) && (field.tagName !== 'INPUT' || /^(checkbox|radio|file|color|button)$/.test(field.type) || field.closest('form'))) return
      const find = () => [field.closest('.panel'), el.querySelector(':scope > footer'), el.querySelector(':scope > .body')].map(x => x?.querySelector<HTMLButtonElement>('button.primary:not([type=button])')).find(Boolean)
      if (!find() || find()!.dataset.enter === 'off') return
      e.preventDefault()
      // Leaving the field first applies its pending value
      field.blur()
      setTimeout(() => { const b = find(); if (b?.disabled) { setMissing(b.dataset.missing ?? 'Required information is missing.'); field.focus() } else b?.click() })
    }
    // The Tab key starts at the amount of the entry form, also after a click on the type of entry. The line below the amount is no stop on the way to the payee.
    let tabbed = false
    const pointed = () => { tabbed = false }, amount = () => (page ? el.querySelector<HTMLElement>('.amount.big input') : null)
    el.addEventListener('pointerdown', pointed)
    const key = (e: KeyboardEvent) => {
      const open = document.querySelectorAll('.sheet')
      if (open[open.length - 1] !== el || document.querySelector('.lock')) return
      if (e.key === 'Escape') close.current()
      if (e.key === 'Enter' && !e.defaultPrevented && !e.isComposing && !e.repeat) enter(e)
      if (e.key !== 'Tab') return
      const f = [...el.querySelectorAll<HTMLElement>('button,input,select,textarea,summary,a[href]')].filter(x => !x.hasAttribute('disabled')), a = document.activeElement, first = amount(), next = first && a === first ? f[f.indexOf(first) + 1] : null
      const to = e.shiftKey || !first ? null : a === el || a === document.body || (!tabbed && a?.closest('.mode')) ? first : next?.matches('.rate-line') ? f[f.indexOf(next) + 1] : null
      tabbed = true
      if (to) { e.preventDefault(); to.focus() } else if (e.shiftKey && (a === f[0] || a === el)) { e.preventDefault(); f.at(-1)?.focus() } else if (!e.shiftKey && a === f.at(-1)) { e.preventDefault(); f[0]?.focus() }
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
// The same as a single reading, for calculations outside of components
export const isWide = () => wideQuery.matches
export const useWide = () => useSyncExternalStore(f => { wideQuery.addEventListener('change', f); return () => wideQuery.removeEventListener('change', f) }, () => wideQuery.matches)

// Touch devices below the wide layout show the number keys of the app instead of a system keyboard
export const touchPad = matchMedia('(pointer: coarse)').matches

// Text input that reports a valid integer amount, or null while the text is not a number.
// On phones the typed digits are cents. Pasted text is read as a normal amount.
// lead stands before the number in place of the currency sign.
// An empty field shows no number. Its blank placeholder lets the style sheet tell it from a filled one.
export function AmountInput({ value, currency, onChange, onCommit, id, big, label, lead }: { lead?: ReactNode; value: number | null; currency: string; onChange?: (v: number | null) => void; onCommit?: (v: number) => void; id: string; big?: boolean; label?: string }) {
  const show = (v: number | null) => (v === null ? '' : editable(v, currency)), [text, setText] = useState(show(value)), typed = useRef(value), cents = !useWide(), input = useRef<HTMLInputElement>(null)
  // The cursor stays behind the last digit after the text was formatted
  useLayoutEffect(() => { const el = input.current; if (cents && el && el === document.activeElement && typed.current !== null) el.setSelectionRange(el.value.length, el.value.length) }, [text])
  const type = (raw: string, kind = '') => {
    const pasted = kind.startsWith('insertFrom') ? parseAmount(raw, currency) : null, t = !cents ? raw : pasted !== null ? editable(pasted, currency) : typeSum(raw, currency, kind.startsWith('delete')), v = cents && isSum(t) ? sumOf(t, currency) : parseAmount(t, currency)
    setText(t); typed.current = v; onChange?.(v)
  }
  useEffect(() => { if (value !== typed.current) { typed.current = value; setText(show(value)) } }, [value, currency])
  // A sum is replaced by its result when the field is left
  const commit = () => { const v = cents && isSum(text) ? sumOf(text, currency) : parseAmount(text, currency); if (cents && isSum(text)) setText(show(v)); if (onCommit && v !== null && v !== value) onCommit(v); else if (v === null && onCommit) setText(show(value)) }
  return (
    <span className={`amount ${big ? 'big' : ''}`} style={{ '--len': [...(text || '0.00')].reduce((n, x) => n + (/[\d+-]/.test(x) ? 1 : 0.5), 0) } as CSSProperties} onClick={e => { if (e.target !== input.current && (e.target as HTMLElement).tagName !== 'SELECT') input.current?.focus() }}>{lead ?? <i>{symbol(currency)}</i>}
      <input id={id} aria-label={label} ref={input} inputMode={cents ? (touchPad ? 'none' : 'numeric') : 'decimal'} autoComplete="off" placeholder=" " value={text} onFocus={e => { if (!cents || !touchPad) e.target.select() }}
        onChange={e => type(e.target.value, (e.nativeEvent as InputEvent).inputType)}
        onBlur={commit} onKeyDown={e => { if (e.key === 'Enter' && onCommit) (e.target as HTMLElement).blur() }} />
    </span>
  )
}

// Field with a list: typing filters it, a tap or the arrow keys choose.
// value is the id of an option, or with free any text, for which the options are suggestions.
export interface Option { id: string; name: string; group?: string }
const fold = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim(), SHOWN = 80
// Part of the screen height that stays visible above the keyboard, corrected by every opened keyboard
let typing = .55
export function Combo({ id, label, value, options, onChange, free, onDone, placeholder }: { id: string; label?: string; value: string; options: Option[]; onChange: (v: string) => void; free?: boolean; onDone?: (text: string) => void; placeholder?: string }) {
  // Text typed since the field was entered, null before the first change
  const [typed, setTyped] = useState<string | null>(null), [open, setOpen] = useState(false), [at, setAt] = useState(-1), input = useRef<HTMLInputElement>(null), list = useRef<HTMLUListElement>(null), wide = useWide()
  const text = free ? value : typed ?? options.find(o => o.id === value)?.name ?? '', q = typed === null ? '' : fold(text)
  // Touch devices show the present choice as light print while the field is open, so that typing replaces it without a selection
  const light = touchPad && !free && open && typed === null
  // Names that start with the text come first, then words that start with it, then other parts, then groups
  const rank = (o: Option) => { const n = fold(o.name); return n.startsWith(q) ? 0 : n.split(/[^\p{L}\p{N}]+/u).some(w => w.startsWith(q)) ? 1 : n.includes(q) ? 2 : o.group && fold(o.group).includes(q) ? 3 : 4 }
  const found = !open ? [] : q ? options.map(o => ({ o, r: rank(o) })).filter(x => x.r < 4).sort((x, y) => x.r - y.r).map(x => x.o) : options, same = free && found.length === 1 && found[0].name === text
  const fits = same ? [] : free ? found.slice(0, SHOWN) : found, mark = at >= 0 ? at : !free && q && fits.length ? 0 : -1, shown = open && (fits.length > 0 || (!free && !!q))
  const close = () => { setOpen(false); setTyped(null); setAt(-1) }
  // The field is inside a label. Safari would focus it again after a choice because the chosen entry no longer exists, so the click must not reach the label.
  // A choice by tap or click ends the entry and closes the keyboard. After a choice by key the next Enter saves the form, in the entry form the same one.
  const pick = (o: Option, keys = false) => { flushSync(() => { onChange(o.id); close() }); if (free) onDone?.(o.name); if (!wide || !keys) input.current?.blur() }
  const leave = () => {
    // An emptied field removes the choice, a complete name chooses it, other text is discarded
    if (!free && typed !== null) { const o = options.find(x => fold(x.name) === q); if (!q) onChange(''); else if (o && fold(options.find(x => x.id === value)?.name ?? '') !== q) onChange(o.id) }
    close(); if (free) onDone?.(value)
  }
  const key = (e: ReactKeyboardEvent) => {
    // The delete key removes the choice shown in light print
    if (light && e.key === 'Backspace') setTyped('')
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (!shown) setOpen(true); else if (fits.length) setAt((mark + (e.key === 'ArrowDown' ? 1 : mark < 0 ? 0 : -1) + fits.length) % fits.length) }
    // On phones Enter always ends the entry: with the marked name, otherwise with the text as typed
    else if (e.key === 'Enter' && !wide) { e.preventDefault(); if (shown && fits[mark] && (at >= 0 || q)) pick(fits[mark], true); else input.current?.blur() }
    else if (e.key === 'Enter' && shown && (fits[mark] || !free) && (at >= 0 || q)) { if (!fits[mark] || !input.current?.closest('.sheet.page')) e.preventDefault(); if (fits[mark]) pick(fits[mark], true) }
    else if (e.key === 'Tab' && shown && fits[mark] && (at >= 0 || !free)) pick(fits[mark], true)
    else if (e.key === 'Escape' && shown) { e.stopPropagation(); e.nativeEvent.stopImmediatePropagation(); close() }
  }
  // The list takes the free space above or below the field, so that the form keeps its position
  useLayoutEffect(() => {
    const el = input.current, ul = list.current, view = window.visualViewport
    if (!shown || !el || !ul) return
    const body = el.closest<HTMLElement>('.sheet .body'), narrow = !matchMedia('(min-width:1000px)').matches
    // A short sheet would cut the list off. Without the list its content fits, so nothing in it can scroll away.
    const sheet = body?.parentElement, short = !!body && !(narrow && body.closest('.page')) && (ul.style.display = 'none', body.scrollHeight <= body.clientHeight + 1)
    ul.style.display = ''; if (short) sheet?.classList.add('spill')
    const place = () => {
      const full = Math.max(innerHeight, document.documentElement.clientHeight), keys = !!view && full - view.height > 120, f = el.getBoundingClientRect()
      // The bar that iOS shows above the keyboard can lie over the visible area. Before the keyboard is open, its usual height counts, so that the list does not change sides.
      let end = view ? view.offsetTop + view.height - (keys ? BAR : 0) : innerHeight
      if (keys) typing = (view.height - BAR) / full; else if (narrow && touchPad) end = Math.max(f.bottom, full * typing)
      const top = Math.max(view?.offsetTop ?? 0, short ? 0 : body?.getBoundingClientRect().top ?? 0), label = el.parentElement?.previousElementSibling?.getBoundingClientRect(), edge = label && label.top < f.top && label.bottom <= f.top + 8 ? label.top : f.top
      const below = end - f.bottom - 12, above = edge - top - 12, up = narrow && below < Math.min(ul.scrollHeight, 220) && above > below
      ul.style.bottom = up ? `${f.bottom - edge + 4}px` : ''; ul.style.top = up ? 'auto' : ''; ul.style.maxHeight = `${Math.min(340, Math.max(132, up ? above : below))}px`
      if (wide && !short) ul.scrollIntoView({ block: 'nearest' })
    }
    place(); view?.addEventListener('resize', place); view?.addEventListener('scroll', place)
    const late = [130, 410, 710].map(ms => setTimeout(place, ms)), now = ul.querySelector<HTMLElement>('[aria-current]'); if (now) ul.scrollTop = now.offsetTop - ul.clientHeight / 2
    return () => { sheet?.classList.remove('spill'); view?.removeEventListener('resize', place); view?.removeEventListener('scroll', place); late.forEach(clearTimeout) }
  }, [shown])
  useEffect(() => { if (at >= 0) list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' }); else if (q && list.current) list.current.scrollTop = 0 }, [at, q])
  return <span className="combo"><input id={id} ref={input} role="combobox" aria-label={label} aria-expanded={shown} aria-controls={`${id}-list`} aria-autocomplete="list" autoComplete="off" autoCorrect="off" spellCheck={false} placeholder={(light && text) || placeholder} size={Math.max(8, (text || placeholder || '').length + 1)} value={light ? '' : text} onKeyDown={key}
    // Focus without scrolling keeps iOS from moving the full-screen form
    onMouseDown={e => { const el = e.currentTarget; if (touchPad && el.closest('.page') && document.activeElement !== el) { e.preventDefault(); el.focus({ preventScroll: true }) } }}
    onFocus={e => { setOpen(true); if (!free && !touchPad) e.target.select() }} onClick={() => setOpen(true)} onBlur={leave} onChange={e => { setOpen(true); setAt(-1); setTyped(e.target.value); if (free) onChange(e.target.value) }} />
    {/* Chrome makes scrollable lists a stop of the Tab key unless a tabIndex says otherwise */}
    {shown && <ul tabIndex={-1} className="combo-list" id={`${id}-list`} role="listbox" ref={list} onPointerDown={e => e.preventDefault()} onMouseDown={e => e.preventDefault()}>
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

// Hides or shows all amounts on this device
export function Conceal() {
  const on = useConcealed(), label = on ? 'Show amounts' : 'Hide amounts'
  return <button className="icon-button conceal" aria-label={label} title={label} aria-pressed={on} onClick={() => conceal(!on)}><Icon name={on ? 'eyeoff' : 'eye'} /></button>
}
export const Money = ({ v, c }: { v: number; c: string }) => <span className={`num ${v < 0 ? 'neg' : ''}`}>{money(v, c)}</span>

// Device storage, sync and rate loading. Absent in the preview.
export interface Services { backend: Backend; sync: Sync; refreshRates: (extra?: string[], force?: boolean, since?: string) => Promise<void>; rateError: () => string
  budgets: { open: (id: string) => Promise<void>; create: (name: string, changes: Change[], notice?: string) => Promise<void>; remove: (id: string) => Promise<void> }
}
export const ServicesContext = createContext<Services | null>(null)
export const useServices = () => useContext(ServicesContext)

// Short message with an optional undo step
// Phones show a message with Undo only after a deletion. 'note' always shows the text, because it tells something the screen does not. 'edit' marks an ordinary change without Undo.
export type Notice = 'deleted' | 'note' | 'edit'
export interface Ui { toast: (text: string, undo?: Change[] | (() => void), kind?: Notice) => void }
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

// The ring around the focused element only shows while the Tab key moves the focus, not after a click
addEventListener('keydown', e => { if (e.key === 'Tab' && !e.altKey && !e.ctrlKey && !e.metaKey) document.documentElement.toggleAttribute('data-keys', true) }, true)
addEventListener('pointerdown', () => document.documentElement.removeAttribute('data-keys'), true)

// Width of the sidebar on wide screens, per device. It is reduced to signs by hand, and by itself in narrow windows.
const NAV = 'budget-nav', NAV_SLIM = 'budget-nav-slim', NAV_WIDTH = 252, NAV_MIN = 200, NAV_MAX = 400, SLIM = 58, narrowQuery = matchMedia('(max-width: 1179px)')
const noted = (key: string) => { try { return localStorage.getItem(key) } catch { return null } }, note = (key: string, v: string) => { try { localStorage.setItem(key, v) } catch { /* The state then lasts until the app is closed */ } }
export function useNav() {
  const [width, setWidth] = useState(() => Number(noted(NAV)) || NAV_WIDTH), [small, setSmall] = useState(() => noted(NAV_SLIM) === '1'), [opened, setOpened] = useState(false)
  const narrow = useSyncExternalStore(f => { narrowQuery.addEventListener('change', f); return () => narrowQuery.removeEventListener('change', f) }, () => narrowQuery.matches), slim = narrow ? !opened : small
  useLayoutEffect(() => document.documentElement.style.setProperty('--nav', `${slim ? SLIM : width}px`), [slim, width])
  const fold = (v: boolean) => { if (narrow) setOpened(!v); else { setSmall(v); note(NAV_SLIM, v ? '1' : '0') } }
  // Below the smallest width only the signs remain
  const put = (w: number) => { const less = w < NAV_MIN - 50; if (less !== slim) fold(less); if (!less) { const v = Math.round(Math.min(NAV_MAX, Math.max(NAV_MIN, w))); setWidth(v); note(NAV, String(v)) } }
  return { width: slim ? SLIM : width, slim, fold, put }
}
export function NavHandle({ width, put }: { width: number; put: (w: number) => void }) {
  const [held, setHeld] = useState(false), last = useRef(put)
  last.current = put
  const drag = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button) return
    const el = e.currentTarget, move = (m: PointerEvent) => last.current(m.clientX), end = () => { el.removeEventListener('pointermove', move); el.removeEventListener('lostpointercapture', end); setHeld(false) }
    e.preventDefault(); el.setPointerCapture(e.pointerId); setHeld(true); el.addEventListener('pointermove', move); el.addEventListener('lostpointercapture', end)
  }
  return <div className={`nav-handle ${held ? 'held' : ''}`} role="separator" aria-orientation="vertical" aria-label="Width of the sidebar" aria-valuenow={width} aria-valuemin={SLIM} aria-valuemax={NAV_MAX} tabIndex={0} onPointerDown={drag} onDoubleClick={() => put(NAV_WIDTH)}
    onKeyDown={e => { const by = e.key === 'ArrowRight' ? 20 : e.key === 'ArrowLeft' ? -20 : 0; if (by) { e.preventDefault(); put(width === SLIM ? (by > 0 ? NAV_MIN : 0) : width === NAV_MIN && by < 0 ? 0 : width + by) } }} />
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
