// Approval of imported entries, category lists, date fields and the focus after closing a form.
// Run after the build: node tests/review.ts [path to Chrome]
import assert from 'node:assert/strict'
import { device, finish } from './device.ts'

const iso = (ago: number) => new Date(Date.now() - ago * 86400000).toISOString().slice(0, 10), a = await device(true), p = a.p
await p.click('text=Start with an empty budget'); await p.click('.toolbar >> text=Edit')
const add = async (label: string, name: string) => { await p.fill(`[aria-label="${label}"]`, name); await p.press(`[aria-label="${label}"]`, 'Enter') }
await add('Add group', 'Daily'); await add('Add to Daily', 'Food'); await add('Add to Daily', 'Fun'); await a.close()
await p.click('.rail-title'); await p.click('main >> text=Add account'); await p.fill('#account-name', 'Everyday'); await p.fill('#account-start', '5000'); await p.click('text=Save account')
// The calendar opens on a click in the date field, and category names come without amounts
await p.evaluate(() => { (window as any).opened = 0; HTMLInputElement.prototype.showPicker = function () { (window as any).opened++ } })
await p.click('.fab'); await p.fill('#amount', '75'); await p.fill('#payee', 'Green Shop'); await p.click('#date', { position: { x: 30, y: 10 } }); assert.equal(await p.evaluate(() => (window as any).opened), 1)
assert.deepEqual(await p.locator('#category optgroup option').allInnerTexts(), ['Food', 'Fun']); await p.fill('#date', iso(4)); await p.selectOption('#category', { label: 'Food' }); await p.click('.sheet footer .primary'); await p.waitForSelector('.sheet', { state: 'detached' })
// One row matches the manual entry, two are new
await p.click('.rail-accounts >> text=Everyday'); await p.click('text=Import bank file')
await p.setInputFiles('.sheet input[type=file]', { name: 'bank.csv', mimeType: 'text/csv', buffer: Buffer.from(`Date;Text;Amount;Balance\n${iso(3)};GREEN SHOP 12;-75,00;1,00\n${iso(2)};Corner Bar;-40,00;1,00\n${iso(1)};Ticket Office;-55,00;1,00\n${iso(1)};Corner Bar;-22,00;1,00\n`) })
await p.waitForSelector('text=3 new, 1 complete'); await p.click('.sheet footer .primary, .sheet .body > .primary'); await p.waitForSelector('.sheet', { state: 'detached' })
await p.click('.banner'); await p.waitForSelector('.reviewing .tx'); const row = (t: string) => p.locator('.reviewing .tx', { hasText: t }).first(), count = () => p.locator('.reviewing .tx').count()
assert.equal(await count(), 4); assert.match(await row('Green Shop').locator('.bank-line').innerText(), /Matches the bank entry .*GREEN SHOP/i); await p.screenshot({ path: '/tmp/s/r-list.png' })
await p.setViewportSize({ width: 390, height: 800 }); await p.waitForTimeout(150); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); await p.screenshot({ path: '/tmp/s/r-phone.png' }); await p.setViewportSize({ width: 1360, height: 850 })
// Without a category the approval asks for one. The choice also applies to the other entry of the payee.
await row('Corner Bar').locator('.approve').click(); await p.waitForSelector('text=Select a category first'); assert.equal(await count(), 4)
await row('Corner Bar').locator('select').selectOption({ label: 'Fun' }); await p.waitForSelector('text=Also applied to 1 waiting entry'); await row('Corner Bar').locator('.approve').click(); await p.waitForSelector('text=Transaction approved'); assert.equal(await count(), 3)
// Editing, rejecting with undo, separating
await row('Ticket Office').locator('[aria-label=Edit]').click(); await p.fill('#memo', 'Two seats'); await p.selectOption('#category', { label: 'Fun' }); await p.click('text=Save and approve'); await p.waitForSelector('.sheet', { state: 'detached' }); assert.equal(await count(), 2)
await row('Corner Bar').locator('[aria-label=Reject]').click(); await p.waitForSelector('text=Transaction rejected'); assert.equal(await count(), 1); await p.click('text=Undo'); assert.equal(await count(), 2)
await row('Green Shop').locator('[aria-label=Separate]').click(); await p.waitForSelector('text=Entries separated'); assert.equal(await p.locator('.bank-line').count(), 0); assert.equal(await count(), 2)
await row('GREEN SHOP').locator('select').selectOption({ label: 'Food' }); await p.click('text=Approve all 2'); await p.waitForSelector('text=Everything is reviewed')
await p.click('.filters button').catch(() => {}); await p.click('.rail-accounts >> text=Everyday'); await p.waitForSelector('.txs'); assert.equal(await p.locator('.tx').count(), 6); assert.equal(await p.locator('.tx-acts').count(), 0)
// No outline stays at an entry that was opened with the mouse, the keyboard keeps it
const outline = () => p.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle)
await p.click('.tx-main >> nth=1'); await p.waitForSelector('.sheet'); await p.keyboard.press('Escape'); await p.waitForSelector('.sheet', { state: 'detached' }); assert.equal(await outline(), 'none')
await p.keyboard.press('Tab'); assert.notEqual(await outline(), 'none'); await p.keyboard.press('Shift+Tab'); await p.keyboard.press('Enter'); await p.waitForSelector('.sheet'); await p.keyboard.press('Escape'); await p.waitForSelector('.sheet', { state: 'detached' }); assert.notEqual(await outline(), 'none')
await finish('Review run')
