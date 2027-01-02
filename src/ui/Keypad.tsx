// Number keys for amounts on touch phones. The keypad of iOS has neither signs nor a key that ends the entry, and its keys cannot be arranged.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Icon } from './kit'

const isAmount = (e: Element | null): e is HTMLInputElement => e instanceof HTMLInputElement && e.inputMode === 'none'
// Field whose amount is still as it was when the field was entered. The first digit replaces it, without a visible selection.
let fresh: HTMLInputElement | null = null
const mark = (el: HTMLInputElement | null) => { fresh?.removeAttribute('data-fresh'); fresh = el; el?.setAttribute('data-fresh', '') }
// iOS selects text after a long press or a double tap. In amount fields every selection ends at once.
const collapse = () => { const el = document.activeElement; if (isAmount(el) && el.selectionStart !== el.selectionEnd) el.setSelectionRange(el.value.length, el.value.length) }
// Works like a key of the system: the field receives an ordinary input event
function press(el: HTMLInputElement, key: string) {
  // A sign and the delete key continue the present amount
  const end = el.value.length, back = key === 'back', first = el === fresh, last = first || /[-+]/.test(key), to = last ? end : el.selectionEnd ?? end, from = first && /\d/.test(key) ? 0 : last ? end : el.selectionStart ?? to
  mark(null)
  if (back && !to) return
  el.setRangeText(back ? '' : key, back && from === to ? from - 1 : from, to, 'end')
  el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: back ? 'deleteContentBackward' : 'insertText', data: back ? null : key }))
}
export function Keypad() {
  const [field, setField] = useState<HTMLInputElement | null>(null), box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // While a button is pressed the keypad stays, otherwise the button would move away before the click is complete
    let held = false
    const look = () => setTimeout(() => { if (isAmount(document.activeElement)) setField(document.activeElement); else if (!held) setField(null) })
    const down = () => { held = true }, free = () => { held = false; look() }
    // iOS leaves a field active after a tap on an empty place
    const up = (e: PointerEvent) => { const t = e.target as HTMLElement; if (isAmount(document.activeElement) && !t.closest?.('.pad,.amount,label,button,input,select,textarea')) document.activeElement.blur() }
    const enter = (e: FocusEvent) => { const el = e.target as Element; if (isAmount(el)) mark(el) }, exit = () => mark(null)
    // Digits of a connected keyboard and pasted amounts replace the present amount as well
    const before = (e: InputEvent) => { const el = e.target as Element; if (!isAmount(el) || el !== fresh) return; if (/\d/.test(e.data ?? '') || e.inputType.startsWith('insertFrom')) el.setRangeText('', 0, el.value.length); mark(null) }
    const watch: [string, EventListener][] = [['selectionchange', collapse], ['select', collapse], ['focusin', enter as EventListener], ['focusout', exit], ['beforeinput', before as EventListener]]; watch.forEach(([k, f]) => document.addEventListener(k, f, true))
    look(); document.addEventListener('mousedown', down, true); document.addEventListener('mouseup', free, true); document.addEventListener('focusin', look); document.addEventListener('focusout', look); document.addEventListener('pointerup', up)
    return () => { watch.forEach(([k, f]) => document.removeEventListener(k, f, true)); document.removeEventListener('mousedown', down, true); document.removeEventListener('mouseup', free, true); document.removeEventListener('focusin', look); document.removeEventListener('focusout', look); document.removeEventListener('pointerup', up) }
  }, [])
  // The page ends above the keys, and the active field is moved into the visible part
  useLayoutEffect(() => {
    const root = document.documentElement
    if (!field) return
    root.classList.add('padded'); root.style.setProperty('--pad', `${box.current!.offsetHeight}px`)
    const show = () => {
      const area = field.closest<HTMLElement>('.sheet>.body,.view'), pad = box.current
      if (!area || !pad) return
      const f = (field.closest('.row') ?? field).getBoundingClientRect(), a = area.getBoundingClientRect(), end = Math.min(a.bottom, pad.getBoundingClientRect().top) - 10
      // The amount left of a split stays visible below its parts while they fit
      const left = field.closest('.split')?.parentElement?.querySelector('.left')?.getBoundingClientRect().bottom ?? 0, low = left - f.top < end - a.top - 20 ? Math.max(f.bottom, left) : f.bottom
      // The frozen parts of the budget list cover its upper end
      const top = a.top + 10 + (field.closest('.budget') ? [document.querySelector('.ready-bar'), field.closest('.group')?.querySelector('.head')].reduce((n, e) => n + (e?.getBoundingClientRect().height ?? 0), 0) : 0)
      if (low > end) area.scrollTop += low - end; else if (f.top < top) area.scrollTop -= top - f.top
    }
    // The second run follows the keyboard of iOS when it closes at the same moment
    show(); const late = setTimeout(show, 400)
    return () => { clearTimeout(late); root.classList.remove('padded'); root.style.removeProperty('--pad') }
  }, [field])
  // Every finger counts by itself and at the moment it touches, also while another one still rests on a key.
  // The handled touch produces no click and no gesture of the system, which would wait for the other finger.
  useEffect(() => {
    const pad = box.current
    if (!field || !pad) return
    const down = new Map<number, HTMLElement>(), over = (t: Touch) => (t.target as Element).closest<HTMLElement>('[data-key]')
    const start = (e: TouchEvent) => { e.preventDefault(); for (const t of e.changedTouches) { const b = over(t); if (!b) continue; down.set(t.identifier, b); b.classList.add('down'); if (b.dataset.key !== 'done') press(field, b.dataset.key!) } }
    const end = (e: TouchEvent) => { for (const t of e.changedTouches) { const b = down.get(t.identifier); down.delete(t.identifier); if (!b) continue; if (![...down.values()].includes(b)) b.classList.remove('down'); if (e.type === 'touchend' && b.dataset.key === 'done') field.blur() } }
    pad.addEventListener('touchstart', start, { passive: false }); pad.addEventListener('touchend', end); pad.addEventListener('touchcancel', end)
    return () => { pad.removeEventListener('touchstart', start); pad.removeEventListener('touchend', end); pad.removeEventListener('touchcancel', end) }
  }, [field])
  if (!field) return null
  return <div className="pad" ref={box} role="group" aria-label="Number keys" onMouseDown={e => e.preventDefault()}>
    {['7', '8', '9', '+', '4', '5', '6', '-', '1', '2', '3', 'done', '0', 'back'].map(k => k === 'done'
      ? <button key={k} data-key={k} type="button" tabIndex={-1} className="done" onClick={() => field.blur()}>Done</button>
      : <button key={k} data-key={k} type="button" tabIndex={-1} aria-label={{ back: 'Delete digit', '+': 'Plus', '-': 'Minus' }[k] ?? k} className={{ '+': 'op', '-': 'op', back: 'op', '0': 'middle' }[k]} onPointerDown={e => { if (e.pointerType !== 'touch') press(field, k) }}>{k === 'back' ? <Icon name="back" /> : k === '-' ? '\u2212' : k}</button>)}</div>
}
