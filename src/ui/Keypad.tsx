// Number keys for amounts on touch phones. The keypad of iOS has neither signs nor a key that ends the entry, and its keys cannot be arranged.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Icon } from './kit'

const isAmount = (e: Element | null): e is HTMLInputElement => e instanceof HTMLInputElement && e.inputMode === 'none'
// Works like a key of the system: the selection is replaced, and the field receives an ordinary input event
function press(el: HTMLInputElement, key: string) {
  // A sign continues the present amount, also when it is selected
  const end = el.value.length, sign = /[-+]/.test(key), to = sign ? end : el.selectionEnd ?? end, from = sign ? end : el.selectionStart ?? to, back = key === 'back'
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
    look(); document.addEventListener('mousedown', down, true); document.addEventListener('mouseup', free, true); document.addEventListener('focusin', look); document.addEventListener('focusout', look); document.addEventListener('pointerup', up)
    return () => { document.removeEventListener('mousedown', down, true); document.removeEventListener('mouseup', free, true); document.removeEventListener('focusin', look); document.removeEventListener('focusout', look); document.removeEventListener('pointerup', up) }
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
      // The frozen parts of the budget list cover its upper end
      const top = a.top + 10 + (field.closest('.budget') ? [document.querySelector('.ready-bar'), field.closest('.group')?.querySelector('.head')].reduce((n, e) => n + (e?.getBoundingClientRect().height ?? 0), 0) : 0)
      if (f.bottom > end) area.scrollTop += f.bottom - end; else if (f.top < top) area.scrollTop -= top - f.top
    }
    // The second run follows the keyboard of iOS when it closes at the same moment
    show(); const late = setTimeout(show, 400)
    return () => { clearTimeout(late); root.classList.remove('padded'); root.style.removeProperty('--pad') }
  }, [field])
  if (!field) return null
  return <div className="pad" ref={box} role="group" aria-label="Number keys" onMouseDown={e => e.preventDefault()}>
    {['7', '8', '9', '+', '4', '5', '6', '-', '1', '2', '3', 'done', '0', 'back'].map(k => k === 'done'
      ? <button key={k} type="button" tabIndex={-1} className="done" onClick={() => field.blur()}>Done</button>
      : <button key={k} type="button" tabIndex={-1} aria-label={{ back: 'Delete digit', '+': 'Plus', '-': 'Minus' }[k] ?? k} className={{ '+': 'op', '-': 'op', back: 'op', '0': 'middle' }[k]} onPointerDown={() => press(field, k)}>{k === 'back' ? <Icon name="back" /> : k === '-' ? '\u2212' : k}</button>)}</div>
}
