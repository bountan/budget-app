// Balance check, planned transfers, several entries at once, export, notes, order, lock, photos and loan plan in the built app.
// Run after the build: node tests/features.ts [path to Chrome]
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { choose, connect, device, finish, iso, edit } from './device.ts'

const shot = (d: { p: any }, name: string) => d.p.screenshot({ path: `/tmp/s/f-${name}.png` })
const a = await device(), p = a.p, save = '.sheet footer .primary'
// Phones read typed digits as cents
const cents = (v: string) => Number(v).toFixed(2)
const account = async (name: string, cur: string, start: string, kind = 'cash') => { await p.click('main >> text=Add account'); await p.fill('#account-name', name); await p.selectOption('#account-currency', cur); await p.selectOption('#account-kind', kind); await p.fill('#account-start', cents(start)); await p.click('text=Save account') }
await p.click('text=Start with an empty budget')
await a.tab('Accounts'); await account('Main', 'DKK', '5000'); await account('Swiss', 'CHF', '1000'); await account('Second', 'DKK', '100'); await account('Car loan', 'DKK', '-100000', 'tracking')
await a.tab('Budget'); await edit(p)
const add = async (label: string, name: string) => { await p.fill(`[aria-label="${label}"]`, name); await p.press(`[aria-label="${label}"]`, 'Enter') }
await add('Add group', 'Daily'); await add('Add to Daily', 'Food'); await add('Add to Daily', 'Home'); await add('Add group', 'Later'); await add('Add to Later', 'Travel')
// Order by dragging and by keyboard
const names = () => p.locator('.edit-group input[aria-label$="name"]').evaluateAll((l: any[]) => l.map(x => x.value).join())
const drag = async (from: string, to: string, below: boolean) => { const x = (await p.locator(`[aria-label="Move ${from}"]`).boundingBox())!, y = (await p.locator(`[aria-label="Move ${to}"]`).boundingBox())!; await p.mouse.move(x.x + 9, x.y + 9); await p.mouse.down(); await p.mouse.move(x.x + 9, x.y + 25, { steps: 3 }); await p.mouse.move(x.x + 9, y.y + (below ? y.height - 4 : 4), { steps: 6 }); if (from === 'Food') await shot(a, 'drag'); await p.mouse.up() }
await drag('Food', 'Travel', true); assert.equal(await names(), 'Daily,Home,Later,Travel,Food')
await drag('Later', 'Daily', false); assert.equal(await names(), 'Later,Travel,Food,Daily,Home')
await p.focus('[aria-label="Move Food"]'); await p.keyboard.press('ArrowUp'); assert.equal(await names(), 'Later,Food,Travel,Daily,Home'); await p.keyboard.press('ArrowUp'); await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowDown'); assert.equal(await names(), 'Later,Travel,Daily,Food,Home'); await a.close()
// Notes
await p.click('.row .name >> text=Food'); await p.fill('#category-note', 'Without restaurants'); await a.close(); await p.waitForSelector('.sheet', { state: 'detached' }); assert.equal(await p.locator('.has-note').count(), 0)
await p.click('.more > button'); await p.click('text=Adjust budget'); await p.click('text=Month overview'); await p.fill('#month-note', 'Holiday month'); await a.close(); await p.waitForSelector('.month-note >> text=Holiday month'); await shot(a, 'notes')
// Photo of a receipt
const picture = Buffer.from(await p.evaluate(() => { const c = document.createElement('canvas'); c.width = 3000; c.height = 2000; const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, 3000, 2000); g.fillStyle = '#222'; g.font = '300px sans-serif'; g.fillText('Receipt', 300, 900); return c.toDataURL('image/png').split(',')[1] }), 'base64')
const entry = async (amount: string, payee: string, more?: () => Promise<unknown>) => { await p.click('.fab'); await p.selectOption('#account', { label: 'Main' }); await p.selectOption('#currency', 'DKK'); await p.fill('#amount', cents(amount)); await p.fill('#payee', payee); await more?.(); await p.click(save) }
await entry('50', 'Shop', async () => { await p.setInputFiles('#photo', { name: 'r.png', mimeType: 'image/png', buffer: picture }); await p.waitForSelector('.photo-row img'); await shot(a, 'photo') })
await entry('70', 'Shop two'); await entry('30', 'Shop three')
// Planned transfer between currencies and planned foreign entry
await p.click('.fab'); await p.selectOption('#account', { label: 'Main' }); await p.click('.mode >> text=Transfer'); await p.fill('#amount', '800.00'); await p.selectOption('#account-to', { label: 'Swiss' }); await p.selectOption('#repeat', 'month'); await shot(a, 'transfer'); await p.click(save)
await p.click('.fab'); await p.selectOption('#account', { label: 'Main' }); await p.selectOption('#currency', 'CHF'); await p.fill('#amount', '10.00'); await p.fill('#payee', 'Swiss magazine'); await p.fill('#date', iso(-3)); await p.selectOption('#repeat', 'month'); await p.click(save)
await a.tab('Transactions'); await p.click('.plans > button'); await p.waitForSelector('.planned >> text=Swiss magazine'); await p.waitForSelector('.planned >> text=Transfer to Swiss'); await shot(a, 'calendar')
await p.click('.planned >> text=Swiss magazine'); assert.equal(await p.inputValue('#amount'), '10.00'); assert.equal(await p.inputValue('#currency'), 'CHF'); await a.close()
await a.tab('Accounts'); assert.match(await p.innerText('main'), /Swiss\s+CHF\s+SFr\.\s1100\.00/)
// Balance check: the difference is found and entered
await p.click('main >> .card >> text=Main'); await p.click('[aria-label=Reconcile]'); await p.fill('#bank-balance', '4080.00'); await p.waitForSelector('.mini >> text=Shop three'); await shot(a, 'check'); await p.click('text=Enter adjustment'); assert.match(await p.innerText('.balance'), /4080\.00[\s\S]*reconciled on/)
await p.click('[aria-label=Reconcile]'); await p.fill('#bank-balance', '4080.00'); await p.click('text=Confirm for today')
// Several entries
await a.tab('Transactions'); await p.click('[aria-label=Search]'); await p.fill('#search', 'shop'); await p.click('[aria-label="Select several"]'); await p.click('text=Select all 3'); await p.click('.bulk >> text=Category'); await choose(p, '#bulk-category', 'Food'); await shot(a, 'bulk'); await p.click('.sheet .primary'); await p.waitForSelector('.sheet', { state: 'detached' }); assert.equal(await p.locator('.toast').count(), 0); assert.equal(await p.locator('.tx .chip >> text=Food').count(), 3)
await p.click('[aria-label="Select several"]'); await p.click('.tx >> text=Shop two'); await shot(a, 'select'); await p.click('.bulk >> text=Account'); await p.selectOption('#bulk-account', { label: 'Second (DKK)' }); await p.click('.sheet .primary'); await p.waitForSelector('.tx >> text=Second')
// Export of the filtered list
await p.click('[aria-label="Export as CSV"]'); await shot(a, 'export')
await p.evaluate(() => { (navigator as any).canShare = () => false })
const [csv] = await Promise.all([p.waitForEvent('download'), p.click('text=Save file')]), text = fs.readFileSync(await csv.path(), 'utf8'); assert.equal(text.trim().split('\r\n').length, 4); assert.match(text, /Second;Shop two;Daily;Food;;-70,00;DKK/)
// Loan plan
await a.tab('Accounts'); await p.click('main >> .card >> text=Car loan'); await p.click('[aria-label="Account options"]'); await p.click('.sheet >> text=Loan plan'); await p.fill('#loan-rate', '6'); await p.fill('#loan-payment', '1000.00'); await p.fill('#loan-extra', '500.00'); await p.waitForSelector('text=Paid off'); await shot(a, 'loan'); await p.click('text=Save plan')
// A second device receives everything, including the photo
await connect(a)
const b = await device(true); await b.p.click('.rail-settings'); await b.p.click('.sheet >> text="Sync"'); await b.p.fill('#repo', 'o/data'); await b.p.fill('#token', 'good'); await b.p.fill('#passphrase', 'a long test phrase'); await b.p.click('.sheet .primary'); await b.p.waitForSelector('text=Last exchange', { timeout: 20000 }); await shot(b, 'sync'); await b.close()
await b.p.waitForSelector('.month-note >> text=Holiday month'); await shot(b, 'budget-wide'); await b.p.click('.rail >> text=Transactions'); await b.p.click('.tx >> text="Shop"'); await b.p.click('.photo-row button'); await b.p.waitForSelector('img.large'); await shot(b, 'photo-wide'); await b.p.keyboard.press('Escape'); await b.p.waitForTimeout(100); await b.p.keyboard.press('Escape')
await b.p.click('[aria-label="Select several"]'); await b.p.click('.tx >> text="Shop"'); await shot(b, 'bulk-wide'); await b.p.click('.bulk >> text=Delete'); await b.p.waitForSelector('text=1 transaction deleted'); await b.p.click('.toast >> text=Undo'); await b.p.waitForSelector('.tx >> text="Shop"')
// App lock with code and device confirmation
const cdp = await b.c.newCDPSession(b.p); await cdp.send('WebAuthn.enable'); await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } })
await b.p.click('.rail-settings'); await b.p.click('.sheet >> text=App lock'); await b.p.fill('#lock-code', '4821'); await b.p.fill('#lock-again', '4821'); await b.p.click('.sheet .primary'); await b.p.click('#lock-passkey'); await b.p.waitForFunction(() => JSON.parse(localStorage['budget-lock']).passkey); await shot(b, 'lock-page'); await b.close()
await b.p.reload(); await b.p.waitForSelector('.lock'); assert.equal(await b.p.locator('.app').count(), 0); await shot(b, 'lock'); await b.p.fill('#unlock', '1111'); await b.p.click('.lock .primary'); await b.p.waitForSelector('text=The code is wrong'); await b.p.fill('#unlock', '4821'); await b.p.click('.lock .primary'); await b.p.waitForSelector('.app')
await b.p.reload(); await b.p.click('text=Use Face ID or fingerprint'); await b.p.waitForSelector('.app')
await b.p.click('.rail-settings'); await b.p.click('.sheet >> text=App lock'); await b.p.fill('#lock-off', '4821'); await b.p.click('.sheet .danger'); await b.p.waitForSelector('#lock-code')
await finish('Feature run')
