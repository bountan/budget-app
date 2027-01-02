// Right edges of amounts in the transaction list and in the budget table.
// Run after the build: node tests/amounts.ts [path to Chrome]
import assert from 'node:assert/strict'
import { device, finish, edit } from './device.ts'

const a = await device(true), p = a.p
await p.click('text=Start with an empty budget'); await p.click('.rail-title'); await p.click('main >> text=Add account'); await p.fill('#account-name', 'Swiss'); await p.selectOption('#account-currency', 'CHF'); await p.fill('#account-start', '9000'); await p.click('text=Save account')
for (const [v, c] of [['210', 'DKK'], ['31.4', 'DKK'], ['4100.35', 'DKK'], ['12', 'CHF'], ['1500', 'EUR']]) { await p.click('.fab'); await p.fill('#amount', v); await p.selectOption('#currency', c); await p.fill('#payee', 'Shop'); await p.fill('#memo', 'Some text in the memo'); await p.click('.sheet footer .primary'); await p.waitForSelector('.sheet', { state: 'detached' }) }
// All right edges of the elements, measured at the end of the text
const measured = (q: string): Promise<number[]> => p.evaluate((q: string) => [...document.querySelectorAll(q)].map(e => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect().right }), q)
// Differences below one pixel come from the fractional width of characters
const edges = async (q: string) => { const l = await measured(q), low = Math.min(...l); return Math.max(...l) - low < 1 ? [low] : l }
await p.click('.rail-main >> text=Transactions')
for (const width of [1360, 1000, 390]) {
  await p.setViewportSize({ width, height: 800 }); await p.waitForSelector('.tx .second', { state: width < 1000 ? 'attached' : 'detached' }); assert.equal((await edges('.tx .booked')).length, 1, `booked ${width} ${await measured('.tx .booked')}`); const small = width < 1000 ? '.tx .others small:last-child' : '.tx .worth'; assert.equal((await measured(small)).length, width < 1000 ? 3 : 6, `small ${width}`); if (width >= 1000) { assert.equal((await measured('.tx .orig')).length, 1); for (const c of ['.orig', '.worth', '.booked']) assert.equal((await edges(`.txs ${c}`)).length, 1, `${c} ${width} ${await measured(`.txs ${c}`)}`) } assert.equal((await edges(small)).length, 1, `original ${width} ${await measured(small)}`)
  assert.ok(await p.evaluate(() => [...document.querySelectorAll('.tx-main')].every(e => e.scrollWidth <= e.clientWidth && [...e.querySelectorAll('.amount-cell')].every(x => x.scrollWidth <= x.clientWidth + 1))), `fits ${width}`); await p.screenshot({ path: `/tmp/s/a-${width}.png` })
}
await p.setViewportSize({ width: 1360, height: 820 }); await p.click('.rail-main >> text=Budget'); await edit(p); const add = async (label: string, name: string) => { await p.fill(`[aria-label="${label}"]`, name); await p.press(`[aria-label="${label}"]`, 'Enter') }; await add('Add group', 'Daily'); await add('Add to Daily', 'Food'); await add('Add to Daily', 'Rent'); await a.close()
await p.fill('.cell >> nth=0', '4200'); await p.press('.cell >> nth=0', 'Enter'); await p.keyboard.press('Escape')
const inner = await p.evaluate(() => [...document.querySelectorAll('.cell')].map(e => e.getBoundingClientRect().right - parseFloat(getComputedStyle(e).paddingRight) - 1)), head = await measured('.head .num:not(.wide)')
for (const x of inner) assert.ok(Math.abs(x - head[0]) < 1, `${x} ${head[0]}`); for (const x of await measured('.available .pill')) assert.ok(Math.abs(x - head[1]) < 1, `${x} ${head[1]}`); await p.screenshot({ path: '/tmp/s/a-budget.png' })
await finish('Amount run')
