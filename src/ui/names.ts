// Places the names of chart parts directly beside them and finds the largest circle that leaves room for the names.
export interface Part { i: number; a: number; z: number; reach: number; name: string; note: string; long: string }
export interface Name { i: number; x: number; y: number; right: boolean; name: string; note: string; line: string }
export interface Layout { R: number; two: boolean; names: Name[] }

const turnOf = (dx: number, dy: number) => (Math.atan2(dx, -dy) / 2 / Math.PI + 1) % 1
const within = (p: Part, turn: number) => (turn - p.a + 2) % 1 <= p.z - p.a
const short = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 2).trimEnd()}...` : t)

// Moves values apart to a minimum distance and keeps every cluster around its own middle
function spread(want: number[], gap: number, low: number, high: number) {
  const runs: { at: number; n: number }[] = [], start = (at: number, n: number) => Math.max(low, Math.min(at, high - (n - 1) * gap))
  for (const y of want) {
    runs.push({ at: start(y, 1), n: 1 })
    for (let b = runs.at(-1)!, a = runs.at(-2); a && a.at + a.n * gap > b.at; b = runs.at(-1)!, a = runs.at(-2)) { const n = a.n + b.n; runs.splice(-2, 2, { n, at: start((a.at * a.n + (b.at - a.n * gap) * b.n) / n, n) }) }
  }
  return runs.flatMap(r => Array.from({ length: r.n }, (_, i) => r.at + i * gap))
}

// One attempt with a given radius. Names directly above or below the center can stand on either side. Null when a name has no room or its line would cross a part.
function attempt(parts: Part[], named: Part[], R: number, w: number, h: number, size: number, two: boolean, letters: number, swap: boolean): Name[] | null {
  const tall = two ? size * 2.5 : size * 1.25, outline = parts.flatMap(p => Array.from({ length: Math.ceil((p.z - p.a) * 120) + 2 }, (_, i) => { const t = (p.a + (p.z - p.a) * i / (Math.ceil((p.z - p.a) * 120) + 1)) * 2 * Math.PI; return [0.55, 0.8, 1].map(k => [Math.sin(t) * p.reach * R * k, -Math.cos(t) * p.reach * R * k]) }).flat()), out: Name[] = []
  for (const to of [1, -1]) {
    const side = named.map(p => { const t = (p.a + p.z) * Math.PI, r = p.reach * R; return { p, t, r, y: -Math.cos(t) * (r + size * 0.8), s: Math.sin(t) } }).filter(p => ((p.s >= 0) !== (swap && Math.abs(p.s) < 0.3) ? 1 : -1) === to).sort((a, b) => a.y - b.y)
    if (side.length * tall > h) return null
    const ys = spread(side.map(p => p.y), tall, -h / 2 + tall / 2, h / 2 - tall / 2)
    for (let i = 0; i < side.length; i++) {
      const { p, t, r, s } = side[i], y = ys[i], from = [Math.sin(t) * (r + 3), -Math.cos(t) * (r + 3)]
      let near = Math.max(4, Math.abs(s) * (r + 8), ...outline.filter(o => o[0] * to > 0 && Math.abs(o[1] - y) < tall / 2 + 2).map(o => o[0] * to + 8))
      const far = Math.hypot(near - Math.abs(from[0]), y - from[1]) > size * 1.3
      if (far) near += 6
      const name = short(p.name, letters), note = two && letters > 20 ? p.long : p.note, wide = (two ? Math.max(name.length, note.length * 0.9) : name.length + 1 + note.length) * size * 0.56
      if (near + wide > w / 2 - 1) return null
      const end = [(near - 4) * to, y]
      if (far) for (let k = 1; k <= 10; k++) { const x = from[0] + (end[0] - from[0]) * k / 10, q = from[1] + (end[1] - from[1]) * k / 10, over = parts.find(o => within(o, turnOf(x, q))); if (over && Math.hypot(x, q) < over.reach * R + 1) return null }
      out.push({ i: p.i, x: w / 2 + near * to, y: h / 2 + y, right: to > 0, name, note, line: far ? `M${(w / 2 + from[0]).toFixed(1)} ${(h / 2 + from[1]).toFixed(1)}L${(w / 2 + end[0]).toFixed(1)} ${(h / 2 + end[1]).toFixed(1)}` : '' })
    }
  }
  return out
}

// Tiny parts lose their name first, then long names are shortened, then the circle becomes smaller. Larger parts lose their name only when nothing else helps.
export function arrange(parts: Part[], w: number, h: number, size: number): Layout {
  const most = Math.max(20, Math.min(w, h) / 2 - 4), area = (p: Part) => (p.z - p.a) * p.reach ** 2, sum = parts.reduce((n, p) => n + area(p), 0), order = [...parts].sort((a, b) => area(b) - area(a)), main = order.filter(p => area(p) > sum * 0.035).length
  const largest = (named: Part[], two: boolean, letters: number, least: number): Layout | null => { for (let R = most; R >= least; R -= 3) { const names = attempt(parts, named, R, w, h, size, two, letters, false) ?? attempt(parts, named, R, w, h, size, two, letters, true); if (names) return { R, two, names } } return null }
  const pick = (from: number, to: number, share: number): Layout | null => {
    for (let n = from; n >= to; n--) for (const letters of [w > 620 ? 40 : 24, 14, 10, 8]) {
      const named = order.slice(0, n), a = largest(named, true, letters, most * share), b = largest(named, false, letters, most * share)
      if (a || b) return a && (!b || b.R < a.R * (w > 620 ? 1.3 : 1.12)) ? a : b
    }
    return null
  }
  return (w >= 180 && h >= 90 && (pick(parts.length, main, 0.66) ?? pick(parts.length, main, 0.4) ?? pick(main - 1, 1, 0.4))) || { R: most, two: false, names: [] }
}
