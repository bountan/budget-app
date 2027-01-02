// Multiplies every font size in px of the style sheets by --text, so that the text size of the settings applies to all pages.
import type { CSSOptions } from 'vite'

const scaled = (d: { value: string }) => { if (!d.value.includes('--text')) d.value = d.value.replace(/\d*\.?\d+px/g, 'calc($&*var(--text,1))') }
export const textSize: CSSOptions = { postcss: { plugins: [{
  postcssPlugin: 'text-size',
  Declaration: { 'font-size': scaled, font: scaled },
}] } }
