import { expect, it } from 'vitest'
import { usedCurrencies } from '../src/core/currency'
import { monthsAgo } from '../src/core/dates'
import { emptyData } from '../src/core/types'
import { arrange } from '../src/ui/names'

it('finds the same day some months earlier', () => { expect(monthsAgo('2027-01-02', 3)).toBe('2026-10-02'); expect(monthsAgo('2026-05-31', 3)).toBe('2026-02-28') })

it('lists the currencies of accounts, entries and plans, without unknown ones', () => {
  const d = emptyData(), at = (id: string, x: object) => ({ id, deleted: false, ...x }) as never
  d.account.set('a', at('a', { currency: 'DKK' })); d.account.set('b', at('b', { currency: 'CHF' })); d.tx.set('t', at('t', { origCurrency: 'JPY' })); d.tx.set('u', at('u', { origCurrency: 'XYZ' })); d.schedule.set('s', at('s', { currency: 'USD' }))
  expect(usedCurrencies(d)).toEqual(['DKK', 'CHF', 'USD', 'JPY'])
})

// The calculation takes long while all browser runs use the processor, therefore the higher time limit
it('places names inside the area and without overlaps for many shapes', () => {
  for (const [w, h] of [[320, 330], [300, 240], [335, 270], [500, 250], [1050, 440]]) for (const ring of [true, false]) for (const v of [[74, 6, 5, 4, 4, 3, 2, 1, 1], [20, 18, 15, 12, 10, 9, 8, 8], [50, 50], [100], [97, 1, 1, 1], [94, 3.3, 2.6]]) {
    const sum = v.reduce((a, b) => a + b); let at = 0
    const { R, two, names } = arrange(v.map((x, i) => { const a = ring ? at : i / v.length, z = ring ? (at += x / sum) : (i + 1) / v.length; return { i, a, z, reach: ring ? 1 : Math.max(0.26, Math.sqrt(x / v[0])), name: `Category ${i}`, note: `${x}%`, long: `${x}%, kr. 1000.00` } }), w, h, 12), size = two ? 30 : 15
    expect(R).toBeGreaterThan(Math.min(w, h) * 0.18); expect(names.length).toBeGreaterThanOrEqual(Math.min(v.length, 5))
    const box = names.map(n => { const wide = Math.max(n.name.length, n.note.length) * 6.5; return { l: n.right ? n.x : n.x - wide, r: n.right ? n.x + wide : n.x, y: n.y } })
    box.forEach((b, i) => { expect(b.l).toBeGreaterThan(-8); expect(b.r).toBeLessThan(w + 8); expect(b.y).toBeGreaterThan(0); expect(b.y).toBeLessThan(h); box.slice(i + 1).forEach(o => expect(b.r <= o.l + 1 || o.r <= b.l + 1 || Math.abs(b.y - o.y) >= size - 2).toBe(true)) })
  }
}, 30000)

it('names all of three parts when one of them dominates', () => { const v = [94, 3.3, 2.6]; expect(arrange(v.map((x, i) => ({ i, a: i / 3, z: (i + 1) / 3, reach: Math.max(0.26, Math.sqrt(x / 94)), name: `Category ${i}`, note: `${x}%`, long: `${x}%, kr. 1000.00` })), 1040, 440, 11.5).names.length).toBe(3) })
