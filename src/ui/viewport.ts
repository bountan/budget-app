// Height of the app on an iPhone Home Screen and scroll position of the page.

// iOS can keep reporting a height that is too small after the keyboard was open. Elements at the lower edge then float above it.
// The largest height seen for the current width is the real one. --short is the missing part and stays 0 while the difference is a keyboard.
const KEYBOARD = 120
export function measure(seen: Map<number, number>, width: number, height: number) {
  const full = Math.max(height, seen.get(width) ?? 0), gap = full - height
  seen.set(width, full)
  return { full, short: gap <= KEYBOARD ? gap : 0 }
}
export function watchViewport() {
  const root = document.documentElement.style, seen = new Map<number, number>()
  // Only Safari on iOS knows this property, and it is true only for an app opened from the Home Screen
  if ((navigator as { standalone?: boolean }).standalone) {
    const update = () => { const { full, short } = measure(seen, innerWidth, innerHeight); root.setProperty('--full', `${full}px`); root.setProperty('--short', `${short}px`) }
    update(); addEventListener('resize', update); visualViewport?.addEventListener('resize', update)
  }
  // iOS moves the whole page up for the keyboard. On phones the page itself never scrolls, so it returns to the top afterwards.
  addEventListener('focusout', () => setTimeout(() => {
    if (scrollY > 0 && matchMedia('(max-width:999px)').matches && document.querySelector('.app') && !/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName ?? '')) scrollTo(0, 0)
  }, 100))
}
// Phones scroll inside the view, wide screens scroll the page
export const toTop = () => { document.querySelector('.view')?.scrollTo(0, 0); scrollTo(0, 0) }

// iOS lays the keyboard over the page and moves the page up, so that the upper part leaves the screen.
// A page-sized form instead takes exactly the area that stays visible, and its content keeps its position. It moves only as far as the active field would otherwise be covered.
export function followKeyboard(veil: HTMLElement, body: HTMLElement) {
  const view = window.visualViewport
  if (!view) return () => {}
  // Scroll position at the time the field was entered
  let start: number | null = null
  // While the keyboard leaves, iOS reports several heights and its bar stays visible for a moment.
  // The form then takes its full size at once, and its button returns when the keyboard is gone.
  let leaving = 0
  const shut = () => Math.max(innerHeight, document.documentElement.clientHeight) - view.height <= KEYBOARD
  const settle = (rounds: number) => { leaving = window.setTimeout(() => { if (!shut() && rounds) return settle(rounds - 1); veil.classList.add('calm'); veil.classList.remove('keys'); leaving = 0; fit() }, 350) }
  const leave = () => {
    if (leaving || !veil.classList.contains('keys') || /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName ?? '')) return
    stop(); veil.style.height = `${Math.max(innerHeight, document.documentElement.clientHeight)}px`; settle(2)
  }
  // The next field is active only after the event, and the first height can be reported before this timer
  const soon = () => setTimeout(leave)
  const fit = () => {
    leave()
    if (leaving) { veil.style.top = `${view.offsetTop}px`; return }
    const open = Math.max(innerHeight, document.documentElement.clientHeight) - view.height > KEYBOARD && matchMedia('(max-width:999px)').matches, s = veil.style
    veil.classList.toggle('keys', open)
    s.top = open ? `${view.offsetTop}px` : ''; s.height = open ? `${view.height}px` : ''; s.bottom = open ? 'auto' : ''
    const field = document.activeElement
    if (!open || !field || !body.contains(field)) return
    if (start !== null) body.scrollTop = start
    const f = field.getBoundingClientRect(), b = body.getBoundingClientRect()
    if (f.top < b.top + 24) body.scrollTop -= b.top + 24 - f.top; else if (f.bottom > b.bottom - BAR) body.scrollTop += f.bottom - b.bottom + BAR
  }
  // iOS can scroll to the field once more after the keyboard has opened. A touch by the user ends the correction.
  let late: number[] = []
  const stop = () => { late.forEach(clearTimeout); late = []; start = null }, enter = () => { clearTimeout(leaving); leaving = 0; veil.classList.remove('calm'); stop(); start = body.scrollTop; late = [120, 400, 700].map(ms => window.setTimeout(fit, ms)) }
  body.addEventListener('focusin', enter); body.addEventListener('focusout', soon); body.addEventListener('touchstart', stop, { passive: true })
  fit(); view.addEventListener('resize', fit); view.addEventListener('scroll', fit)
  return () => { clearTimeout(leaving); stop(); body.removeEventListener('focusin', enter); body.removeEventListener('focusout', soon); body.removeEventListener('touchstart', stop); view.removeEventListener('resize', fit); view.removeEventListener('scroll', fit) }
}
// Height of the bar with arrows and checkmark that iOS shows above the keyboard
export const BAR = 64
