// Rounded axis steps with as little empty space as possible
export const scale = (low: number, high: number, most: number) => {
  const span = Math.max(high - low, 1e-9), p = 10 ** Math.floor(Math.log10(span)), fits = [0.1, 0.2, 0.25, 0.5, 1, 2, 5, 10].map(k => { const step = k * p, from = Math.floor(low / step + 1e-9), n = Math.max(1, Math.ceil(high / step - 1e-9) - from); return { step, from, n } }).filter(x => x.n <= most)
  const { step, from, n } = fits.reduce((x, y) => (y.step * y.n < x.step * x.n * 0.95 || (x.n > 5 && y.n > 2 && y.step * y.n <= x.step * x.n) ? y : x))
  return Array.from({ length: n + 1 }, (_, i) => (from + i) * step)
}
