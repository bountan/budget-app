// Spending trends with many categories and refunds. Run after the build: node tests/trends.ts
import assert from 'node:assert/strict'
import { device, finish } from './device.ts'

const a = await device(true), p = a.p, now = new Date(), month = (n: number) => { const d = new Date(Date.UTC(now.getFullYear(), now.getMonth() - n, 1)); return d.toISOString().slice(0, 7) }
// 30 categories in three groups. Every group has a category with the same name.
const at = '000000000000001-0000-test', rec = (k: string, id: string, f: object) => ({ k, id, f: Object.fromEntries(Object.entries(f).map(([x, v]) => [x, [v, at]])) }), records: unknown[] = [rec('settings', 'main', { currency: 'DKK' }), rec('account', 'a', { name: 'Main', currency: 'DKK', kind: 'cash', sort: 0 })]
let n = 0; const pay = (m: number, c: string, amount: number) => records.push(rec('tx', `${month(m)}-${n++}`, { accountId: 'a', date: `${month(m)}-01`, amount, payee: 'Shop', categoryId: c }))
for (let g = 0; g < 3; g++) { records.push(rec('group', `g${g}`, { name: `Group ${g}`, sort: g })); for (let i = 0; i < 10; i++) { const c = `c${g * 10 + i}`; records.push(rec('category', c, { name: i ? `Part ${g * 10 + i}` : 'Other', groupId: `g${g}`, sort: i })); for (let m = 0; m < 6; m++) pay(m, c, -(g * 10 + i < 20 ? 30000 + (g * 10 + i) * 1000 : 900)) } }
// Paid in one month and refunded in the next one
pay(3, 'c29', -500000); pay(2, 'c29', 600000)
await p.click('text=Restore a backup file'); await p.setInputFiles('#backup-file', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ app: 'budget', version: 1, records })) }); await p.click('text=Replace all current data'); await p.waitForSelector('text=Backup restored'); await a.close()
const shot = (x: string) => p.screenshot({ path: `/tmp/s/trends-${x}.png` }), names = () => p.locator('.legend li').allInnerTexts(), note = () => p.innerText('.part-tip')
await p.click('.rail-main >> text=Reports'); await p.click('.reports .pick'); await p.click('.picker >> text="Spending trends"'); await p.waitForSelector('text=Average monthly spending'); await p.click('.segments >> text=Categories'); await p.waitForTimeout(250)
// Only parts below one percent are combined, no color is used twice, and the legend names the six largest parts and the rest
const l = await names(); assert.equal(l.length, 7); assert.equal(l.at(-1), 'All others'); assert.ok(l.includes('Part 19'), l.join()); assert.equal(new Set(await p.locator('.chart rect.part').evaluateAll(x => x.map(e => getComputedStyle(e).fill))).size, 22)
// The circle lies on the top of every bar, the refund below zero
const places = await p.evaluate(() => { const r = [...document.querySelectorAll('.chart rect.part')].map(e => e.getBoundingClientRect()), zero = document.querySelector('.chart .zero')!.getBoundingClientRect().y; return [...document.querySelectorAll('.chart svg circle')].map(c => { const q = c.getBoundingClientRect(), x = q.x + q.width / 2, own = r.filter(b => b.x < x && b.right > x); return { off: Math.abs(q.y + q.height / 2 - Math.min(...own.map(b => b.y))), below: own.filter(b => b.y > zero - 1).length, x, y: q.y + q.height / 2, r: q.width } }) })
assert.equal(places.length, 6); for (const c of places) assert.ok(c.off < 1.5, JSON.stringify(c)); assert.deepEqual(places.map(c => c.below), [0, 0, 0, 1, 0, 0])
await p.mouse.move(places[3].x, places[3].y); assert.match(await note(), /Total\s+kr\.\s1\s?990\.00\s+.* less kr\.\s5991\.00 refunds/); await shot('circle')
await p.mouse.move(places[3].x, places[3].y + 400); await shot('all')
// The combined rest opens into its parts and contains no further rest
await p.click('.legend >> text=All others'); await p.waitForSelector('.crumbs >> text=All others'); await p.waitForTimeout(250); const rest = await names(); assert.equal(rest.length, 6); assert.ok(!rest.includes('All others')); await shot('rest')
await p.click('.legend >> text=Part 25'); await p.waitForSelector('.crumbs >> text=Part 25'); assert.equal(await p.locator('.crumbs button').count(), 2)
// Phones name the six largest parts and combine the others, and the axis takes little space
await p.setViewportSize({ width: 390, height: 797 }); await p.click('.crumbs button >> nth=0'); await p.waitForTimeout(300); const brief = await names(); assert.equal(brief.length, 7); assert.equal(brief.at(-1), 'All others')
const edge = await p.evaluate(() => { const c = document.querySelector('.chart')!.getBoundingClientRect(), z = document.querySelector('.chart .zero')!.getBoundingClientRect(), tops = [...document.querySelectorAll('.chart svg circle')].map(e => e.getBoundingClientRect().y); return { left: z.x - c.x, top: Math.min(...tops) - c.y, wide: document.querySelector('.report')!.scrollWidth - document.querySelector('.report')!.clientWidth } }); assert.ok(edge.left < 55 && edge.top < 20 && edge.wide <= 0, JSON.stringify(edge)); await shot('phone')
await p.click('.legend >> text=All others'); await p.waitForSelector('.crumbs >> text=All others'); await p.waitForTimeout(250); assert.ok(!(await names()).includes('All others'))
await finish('Trend run')
