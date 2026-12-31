// Gliding across a chart with a finger.
import { RefObject, useEffect, useRef } from 'react'

// Calls away when something outside the element is touched or clicked
export function useAway(ref: RefObject<HTMLElement | null>, active: boolean, away: () => void) {
  const latest = useRef(away)
  latest.current = away
  useEffect(() => {
    if (!active) return
    const down = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) latest.current() }
    document.addEventListener('pointerdown', down, true)
    return () => document.removeEventListener('pointerdown', down, true)
  }, [active])
}

const HOLD = 220, SLOP = 8
// Reports the position of the finger after a short hold or as soon as it moves sideways. Vertical movements scroll the page as usual.
export function useGlide(ref: RefObject<HTMLElement | null>, at: (x: number, y: number) => void) {
  const latest = useRef(at)
  latest.current = at
  useEffect(() => {
    const el = ref.current!
    let timer = 0, x = 0, y = 0, state: 'off' | 'wait' | 'glide' = 'off'
    const begin = () => { clearTimeout(timer); state = 'glide'; latest.current(x, y) }
    const start = (e: TouchEvent) => { clearTimeout(timer); if (e.touches.length > 1) { state = 'off'; return } x = e.touches[0].clientX; y = e.touches[0].clientY; state = 'wait'; timer = window.setTimeout(begin, HOLD) }
    const move = (e: TouchEvent) => {
      if (state === 'off') return
      const t = e.touches[0], dx = Math.abs(t.clientX - x), dy = Math.abs(t.clientY - y)
      if (state === 'wait') { if (dy > SLOP && dy >= dx) { clearTimeout(timer); state = 'off'; return } if (dx <= SLOP) return }
      x = t.clientX; y = t.clientY
      if (e.cancelable) e.preventDefault()
      begin()
    }
    // Lifting the finger after gliding keeps the note and is not a tap
    const end = (e: TouchEvent) => { clearTimeout(timer); if (state === 'glide' && e.cancelable) e.preventDefault(); state = 'off' }
    const stop = () => { clearTimeout(timer); state = 'off' }
    el.addEventListener('touchstart', start, { passive: true }); el.addEventListener('touchmove', move, { passive: false }); el.addEventListener('touchend', end, { passive: false }); el.addEventListener('touchcancel', stop)
    return () => { stop(); el.removeEventListener('touchstart', start); el.removeEventListener('touchmove', move); el.removeEventListener('touchend', end); el.removeEventListener('touchcancel', stop) }
  }, [])
}
