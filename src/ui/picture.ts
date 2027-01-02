// Saves a report as an SVG file. Texts, areas and charts become plain vector elements with fixed colors, so drawing and office programs can open and edit the file.
import { saveFile } from './kit'

const NS = 'http://www.w3.org/2000/svg', EDGE = 28
// Controls that have no meaning in a picture
const TOOLS = '.segments,.views,.stepper,.tip,.lit,.picture,select'
const n = (v: number) => String(+v.toFixed(2))
const make = (name: string, attrs: Record<string, string | number>, text?: string) => { const e = document.createElementNS(NS, name); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, typeof v === 'number' ? n(v) : v); if (text !== undefined) e.textContent = text; return e }

// Any CSS color as hexadecimal value and opacity, because most programs do not know newer notations
const canvas = document.createElement('canvas'), seen = new Map<string, [string, number]>(); canvas.width = canvas.height = 1
const pen = canvas.getContext('2d', { willReadFrequently: true })!
function color(css: string): [string, number] {
  const old = seen.get(css); if (old) return old
  pen.clearRect(0, 0, 1, 1); pen.fillStyle = '#000'; pen.fillStyle = css; pen.fillRect(0, 0, 1, 1)
  const [r, g, b, a] = pen.getImageData(0, 0, 1, 1).data, v: [string, number] = [`#${[r, g, b].map(x => x.toString(16).padStart(2, '0')).join('')}`, Math.round(a / 2.55) / 100]
  seen.set(css, v); return v
}
const paint = (e: Element, key: 'fill' | 'stroke' | 'stop', css: string, opacity = 1) => { const [c, a] = color(css), all = a * opacity; e.setAttribute(key === 'stop' ? 'stop-color' : key, c); if (all < 1) e.setAttribute(`${key}-opacity`, n(all)) }

// Distance from the top of a text box to its baseline
const rise = (s: CSSStyleDeclaration) => { pen.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`; return pen.measureText('x').fontBoundingBoxAscent }
const family = (s: CSSStyleDeclaration) => `${s.fontFamily.split(',')[0].replace(/["']/g, '')}, Figtree, Concealed, Concealed Large, Helvetica, Arial, sans-serif`
const font = (e: Element, s: CSSStyleDeclaration) => { e.setAttribute('font-family', family(s)); e.setAttribute('font-size', n(parseFloat(s.fontSize))); e.setAttribute('font-weight', s.fontWeight); if (parseFloat(s.letterSpacing)) e.setAttribute('letter-spacing', n(parseFloat(s.letterSpacing))); if (s.fontVariantNumeric !== 'normal') e.setAttribute('style', `font-variant-numeric:${s.fontVariantNumeric}`) }

// Charts and signs keep their shapes. Styles from rules and variables become attributes.
let count = 0
function drawing(el: SVGSVGElement, x: number, y: number, opacity: number) {
  const copy = el.cloneNode(true) as SVGSVGElement, out = make('g', { transform: `translate(${n(x)} ${n(y)})` }), box = el.viewBox.baseVal, zoom = box?.width ? el.getBoundingClientRect().width / box.width : 1, old = [...el.querySelectorAll<SVGElement>('*')], fresh = [...copy.querySelectorAll<SVGElement>('*')], ids = new Map<string, string>()
  for (const e of fresh) if (e.id) { const id = `p${++count}`; ids.set(e.id, id); e.id = id }
  if (zoom !== 1) out.setAttribute('transform', `translate(${n(x)} ${n(y)}) scale(${+zoom.toFixed(4)})`)
  old.forEach((e, i) => {
    const s = getComputedStyle(e), f = fresh[i]
    if (s.display === 'none' || s.visibility === 'hidden') { f.remove(); return }
    f.removeAttribute('class'); f.removeAttribute('style'); for (const a of [...f.attributes]) if (/^(data|aria)-|^role$|^tabindex$/.test(a.name)) f.removeAttribute(a.name)
    if (e.tagName === 'stop') { paint(f, 'stop', s.stopColor, Number(s.stopOpacity)); return }
    if (/^(g|defs|linearGradient|title)$/.test(e.tagName)) { if (Number(s.opacity) < 1) f.setAttribute('opacity', s.opacity); return }
    for (const key of ['fill', 'stroke'] as const) {
      const v = s[key], link = v.match(/url\("?#([^")]+)"?\)/)
      if (link) f.setAttribute(key, `url(#${ids.get(link[1]) ?? link[1]})`); else if (v === 'none') f.setAttribute(key, 'none'); else paint(f, key, v, Number(key === 'fill' ? s.fillOpacity : s.strokeOpacity))
    }
    if (s.stroke !== 'none') { f.setAttribute('stroke-width', n(parseFloat(s.strokeWidth) / (s.vectorEffect === 'non-scaling-stroke' ? zoom : 1))); f.setAttribute('stroke-linejoin', s.strokeLinejoin); f.setAttribute('stroke-linecap', s.strokeLinecap); if (s.strokeDasharray !== 'none') f.setAttribute('stroke-dasharray', s.strokeDasharray.replace(/px/g, '')) }
    if (Number(s.opacity) < 1) f.setAttribute('opacity', s.opacity)
    if (e.tagName === 'text' || e.tagName === 'tspan') { font(f, s); f.setAttribute('text-anchor', s.textAnchor) }
  })
  out.append(...copy.childNodes); if (opacity < 1) out.setAttribute('opacity', n(opacity))
  return out
}

// One element per line of a text. Cut texts end with three dots as on the page. Texts at the right edge of their row are anchored there, so that they stay aligned in another font.
function words(node: Text, el: Element, s: CSSStyleDeclaration, left: number, top: number, opacity: number): Element[] {
  const t = node.data, range = document.createRange(), rows: { text: string; x: number; y: number; r: number }[] = []
  let end = Infinity; const row = el.parentElement!.getBoundingClientRect()
  for (let p: Element | null = el; p && !p.matches('.report'); p = p.parentElement) { const c = getComputedStyle(p); if (c.textOverflow === 'ellipsis' && p.scrollWidth > p.clientWidth) { end = p.getBoundingClientRect().right; break } }
  for (let i = 0; i < t.length; i++) {
    range.setStart(node, i); range.setEnd(node, i + 1); const q = range.getClientRects()[0], old = rows.at(-1)
    if (!q || (!q.width && /\s/.test(t[i]))) continue
    if (old && Math.abs(old.y - q.top) < 2) { old.text += t[i]; old.r = q.right } else if (/\s/.test(t[i])) continue; else rows.push({ text: t[i], x: q.left, y: q.top, r: q.right })
    const last = rows.at(-1)!, room = parseFloat(s.fontSize) * 0.7
    if (last.r > end - room && i < t.length - 1) { last.text = `${last.text.slice(0, -1).trimEnd()}...`; break }
  }
  return rows.filter(r => r.text.trim()).map(r => { const right = Math.abs(r.r - row.right) < 1.5 && r.x - row.left > 4, e = make('text', { x: (right ? r.r : r.x) - left, y: r.y - top + rise(s), ...(right ? { 'text-anchor': 'end' } : {}) }, r.text.replace(/\s+$/, '')); font(e, s); paint(e, 'fill', s.color, opacity); if (s.textDecorationLine.includes('underline')) e.setAttribute('text-decoration', 'underline'); return e })
}

function walk(el: Element, out: Element, left: number, top: number, above: number) {
  const s = getComputedStyle(el), q = el.getBoundingClientRect(), opacity = above * Number(s.opacity)
  if (s.display === 'none' || s.visibility === 'hidden' || !opacity) return
  if (el instanceof SVGSVGElement) { out.append(drawing(el, q.left - left, q.top - top, opacity)); return }
  if (s.display !== 'contents' && q.width && q.height) {
    const x = q.left - left, y = q.top - top, sides = [s.borderTopWidth, s.borderRightWidth, s.borderBottomWidth, s.borderLeftWidth].map(parseFloat), tones = [s.borderTopColor, s.borderRightColor, s.borderBottomColor, s.borderLeftColor], full = sides.every((b, i) => b > 0 && b === sides[0] && tones[i] === tones[0]) && color(tones[0])[1] > 0, b = full ? sides[0] : 0, r = Math.max(0, Math.min((s.borderTopLeftRadius.endsWith('%') ? parseFloat(s.borderTopLeftRadius) / 100 * q.width : parseFloat(s.borderTopLeftRadius)) - b / 2, q.width / 2, q.height / 2))
    if (full || color(s.backgroundColor)[1]) {
      const e = make('rect', { x: x + b / 2, y: y + b / 2, width: q.width - b, height: q.height - b, ...(r ? { rx: r } : {}) })
      if (color(s.backgroundColor)[1]) paint(e, 'fill', s.backgroundColor, opacity); else e.setAttribute('fill', 'none')
      if (full) { paint(e, 'stroke', s.borderTopColor, opacity); e.setAttribute('stroke-width', n(b)) }
      out.append(e)
    }
    // Separate lines at single sides
    if (!full) [[x, y, q.width, sides[0], s.borderTopColor], [x + q.width - sides[1], y, sides[1], q.height, s.borderRightColor], [x, y + q.height - sides[2], q.width, sides[2], s.borderBottomColor], [x, y, sides[3], q.height, s.borderLeftColor]].forEach(([a, c, w, h, tone]) => { if (Math.min(w as number, h as number) > 0 && color(tone as string)[1]) { const e = make('rect', { x: a as number, y: c as number, width: w as number, height: h as number }); paint(e, 'fill', tone as string, opacity); out.append(e) } })
  }
  for (const c of el.childNodes) if (c instanceof Text) out.append(...words(c, el, s, left, top, opacity)); else if (c instanceof Element) walk(c, out, left, top, opacity)
}

// The fonts in use are part of the file. Programs that do not read them use an installed font.
const encode = (b: Blob) => new Promise<string>((done, fail) => { const r = new FileReader(); r.onload = () => done(r.result as string); r.onerror = () => fail(r.error); r.readAsDataURL(b) })
async function fonts() {
  const out: string[] = []
  for (const sheet of document.styleSheets) for (const rule of sheet.cssRules) {
    if (!(rule instanceof CSSFontFaceRule)) continue
    const url = rule.cssText.match(/url\("?([^")]+)"?\)/), area = (v: string) => v.replace(/\s/g, '').toLowerCase(), used = [...document.fonts].some(f => f.status === 'loaded' && area(f.unicodeRange) === area(rule.style.getPropertyValue('unicode-range') || 'U+0-10FFFF'))
    if (url && used) out.push(rule.cssText.replace(url[0], `url("${url[1].startsWith('data:') ? url[1] : await encode(await (await fetch(new URL(url[1], sheet.href ?? location.href))).blob())}")`))
  }
  return out.join('\n')
}

// Lists are narrower than the page, so their pictures end with the list
export async function savePicture(part: HTMLElement, name: string) {
  const css = await fonts(), frame = document.createElement('main'), copy = part.cloneNode(true) as HTMLElement, list = part.querySelector<HTMLElement>('.shares,.differences,.goals')
  copy.querySelectorAll(TOOLS).forEach(e => e.remove()); copy.style.cssText = `margin:0;padding:0;border:0;max-width:none;width:${Math.min(part.offsetWidth, list?.offsetWidth ?? Infinity)}px`; copy.querySelectorAll<HTMLElement>('.report-title').forEach(e => { e.style.minHeight = '0' })
  // The copy without controls is measured and removed again before the page is drawn
  frame.className = 'reports'; frame.style.cssText = 'position:fixed;left:0;top:0;margin:0;padding:0'; frame.append(copy); part.closest('.reports')!.parentElement!.append(frame)
  const box = copy.getBoundingClientRect(), w = box.width + 2 * EDGE, h = box.height + 2 * EDGE, svg = make('svg', { width: w, height: h, viewBox: `0 0 ${n(w)} ${n(h)}` }), ground = make('rect', { width: w, height: h })
  try { paint(ground, 'fill', getComputedStyle(document.body).backgroundColor); svg.append(make('style', {}, css), ground); walk(copy, svg, box.left - EDGE, box.top - EDGE, 1) } finally { frame.remove() }
  await saveFile(`${name}.svg`, `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(svg)}`, 'image/svg+xml')
}
