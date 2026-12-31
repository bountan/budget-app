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
