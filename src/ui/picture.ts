// Saves a part of the page as a picture. The browser draws the copied part inside an SVG, so the picture looks like the page.
import { saveFile } from './kit'

const text = (b: Blob) => new Promise<string>((done, fail) => { const r = new FileReader(); r.onload = () => done(r.result as string); r.onerror = () => fail(r.error); r.readAsDataURL(b) })
let styles: Promise<string> | undefined
// All style rules as one text. A picture cannot load files, so the fonts become part of the text.
const allStyles = () => styles ??= (async () => {
  const out: string[] = []
  for (const sheet of document.styleSheets) for (const rule of sheet.cssRules) {
    if (!(rule instanceof CSSFontFaceRule)) { out.push(rule.cssText); continue }
    const url = rule.cssText.match(/url\("?([^")]+)"?\)/)
    // Fonts that the page has not needed so far are left out
    const used = [...document.fonts].some(f => f.status === 'loaded' && f.unicodeRange.replace(/\s/g, '').toLowerCase() === (rule.style.getPropertyValue('unicode-range') || 'U+0-10FFFF').replace(/\s/g, '').toLowerCase())
    if (url && used) out.push(rule.cssText.replace(url[0], `url("${url[1].startsWith('data:') ? url[1] : await text(await (await fetch(new URL(url[1], sheet.href ?? location.href))).blob())}")`))
  }
  return out.join('\n')
})()
// Controls that have no meaning in a picture
const TOOLS = '.segments,.views,.stepper,.tip,.lit,.picture,select', EDGE = 12

export async function savePicture(part: HTMLElement, name: string) {
  const css = await allStyles().catch(e => { styles = undefined; throw e }), root = document.documentElement, page = document.createElement('body'), frame = document.createElement('main'), copy = part.cloneNode(true) as HTMLElement
  copy.querySelectorAll(TOOLS).forEach(e => e.remove()); copy.style.cssText = `margin:0;max-width:none;width:${part.offsetWidth}px`
  // The height without the controls is measured outside of the visible area
  frame.className = 'reports'; frame.style.cssText = 'position:fixed;left:0;top:0;visibility:hidden;pointer-events:none'; frame.append(copy); part.closest('.reports')!.parentElement!.append(frame)
  const w = part.offsetWidth + 2 * EDGE, h = copy.offsetHeight + 2 * EDGE
  frame.remove(); frame.style.cssText = `position:absolute;left:${EDGE}px;top:${EDGE}px;margin:0;padding:0`; page.append(frame)
  // The SVG is as wide as the window, so the same rules for wide or narrow screens apply. Only the part is drawn.
  const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg'), style = document.createElementNS(ns, 'style'), box = document.createElementNS(ns, 'foreignObject'), width = Math.max(innerWidth, w), dark = getComputedStyle(root).colorScheme === 'dark' || (root.dataset.theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches)
  style.textContent = css; svg.setAttribute('width', String(width)); svg.setAttribute('height', String(h)); svg.setAttribute('style', root.getAttribute('style') ?? ''); svg.setAttribute('data-theme', dark ? 'dark' : 'light')
  box.setAttribute('width', String(width)); box.setAttribute('height', String(h)); box.append(page); svg.append(style, box)
  const img = new Image(); img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`; await img.decode()
  const canvas = document.createElement('canvas'), cx = canvas.getContext('2d')!, scale = Math.max(2, devicePixelRatio)
  canvas.width = Math.round(w * scale); canvas.height = Math.round(h * scale); cx.fillStyle = getComputedStyle(document.body).backgroundColor; cx.fillRect(0, 0, canvas.width, canvas.height); cx.scale(scale, scale); cx.drawImage(img, 0, 0, width, h)
  const blob = await new Promise<Blob | null>(done => canvas.toBlob(done, 'image/png')); if (!blob) throw new Error('The picture could not be created.')
  await saveFile(`${name}.png`, new Uint8Array(await blob.arrayBuffer()), 'image/png')
}
