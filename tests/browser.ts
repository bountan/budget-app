// Walks through the built app in Chrome with two simulated devices. GitHub and the rate service are replaced by local stand-ins.
// Run after the build: node tests/browser.ts [path to Chrome]
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { connect, device, finish, iso, server, today, url, edit } from './device.ts'
import { zip } from './zip.ts'
import { unzip } from '../src/core/zip.ts'

const a = await device()
await a.p.click('text=Start with an empty budget')
await a.tab('Accounts'); await a.p.click('text=Add account'); await a.p.fill('#account-name', 'Swiss'); await a.p.selectOption('#account-currency', 'CHF'); await a.p.fill('#account-start', '1 000.00'); await a.p.click('text=Save account')
await a.p.waitForSelector('main >> text=kr.\u00a08000.00')
await a.tab('Budget'); await edit(a.p); await a.p.fill('[aria-label="Add group"]', 'Daily'); await a.p.press('[aria-label="Add group"]', 'Enter'); await a.p.fill('[aria-label="Add to Daily"]', 'Food'); await a.p.press('[aria-label="Add to Daily"]', 'Enter'); await a.close()
await a.p.click('.row .name >> text=Food'); await a.p.click('.sheet .link'); for (const k of ['4', '0', '0', '0', '0', 'Plus', '1', '0', '0', '0', '0']) await a.p.click(`.keypad [aria-label="${k}"]`); await a.p.click('.keypad .primary')
assert.match(await a.p.innerText('.ready'), /7500\.00/)
// Bank file with a manual entry that has to be recognized
await a.p.click('.fab'); await a.p.fill('#amount', '12.50'); await a.p.fill('#payee', 'Coop'); await a.p.click('#category'); await a.p.locator('.combo-list [role=option] button').nth(1).click(); await a.p.click('.sheet footer .primary')
await a.tab('Accounts'); await a.p.click('main >> .card >> text=Swiss'); await a.p.click('[aria-label="Account options"]'); await a.p.click('.sheet >> text=Import bank file')
await a.p.setInputFiles('#bank-file', { name: 'bank.csv', mimeType: 'text/csv', buffer: Buffer.from(`Date;Text;Amount\n${iso(1)};Coop;-12.50\n${iso(2)};B\u00e4ckerei;-7.50\n`, 'latin1') })
await a.p.waitForSelector('text=1 new, 1 complete existing entries, 0 already imported'); await a.p.waitForSelector('.import >> text=Bäckerei')
await a.p.screenshot({ path: '/tmp/s/import.png' }); await a.p.click('text=Import 2 lines')
assert.match(await a.p.innerText('.balance'), /SFr\.\s987\.50/)
await connect(a)
const b = await device()
await connect(b); await b.tab('Accounts'); await b.p.waitForSelector('main >> text=SFr.\u00a0987.50')
// Offline entry, restart without network, then exchange
await b.p.evaluate(() => navigator.serviceWorker.ready); await b.p.waitForTimeout(500)
await b.c.setOffline(true); server.closeAllConnections(); await b.p.reload(); await b.p.waitForSelector('.tabs')
await b.p.click('.fab'); await b.p.fill('#amount', '500'); await b.p.fill('#payee', 'Kiosk'); await b.p.click('.sheet footer .primary'); await b.p.waitForTimeout(300); await b.p.reload()
await b.tab('Transactions'); await b.p.waitForSelector('main >> text=Kiosk')
await b.c.setOffline(false); await b.p.waitForTimeout(500)
await b.tab('Settings'); await b.p.click('.sheet >> text=Sync'); await b.p.waitForTimeout(500); await b.p.screenshot({ path: '/tmp/s/sync.png' }); await b.close()
await a.tab('Settings'); await a.p.click('.sheet >> text=Sync'); await a.p.click('text=Sync now'); await a.p.waitForTimeout(700); await a.close(); await a.tab('Transactions'); await a.p.waitForSelector('main >> text=Kiosk')
// Imported rows wait for review, also on the second device
await b.tab('Transactions'); await b.p.click('.banner'); await b.p.click('.tx-acts [aria-label=Edit] >> nth=0'); await b.p.click('#category'); await b.p.locator('.combo-list [role=option] button').nth(1).click(); await b.p.click('.sheet footer .primary')
// A monthly payment planned for tomorrow appears under Planned
await a.p.click('.fab'); await a.p.fill('#amount', '2000'); await a.p.fill('#payee', 'Phone plan'); await a.p.fill('#date', iso(-1)); await a.p.selectOption('#repeat', 'month'); await a.p.click('.sheet footer .primary')
await a.tab('Transactions'); await a.p.click('.plans > button'); await a.p.waitForSelector('.planned >> text=Phone plan')
// The form starts with the last account and the last currency of that account
await a.p.click('.fab'); await a.p.selectOption('#currency', 'DKK'); await a.p.fill('#amount', '3000'); await a.p.fill('#payee', 'Train'); await a.p.click('.sheet footer .primary')
await a.p.click('.fab'); assert.equal(await a.p.inputValue('#currency'), 'DKK'); assert.match(await a.p.innerText('#account option:checked'), /Swiss/); await a.close()
// An exceptional currency without a daily rate needs the booked amount and is not preselected later
await a.p.click('.fab'); await a.p.selectOption('#currency', 'other'); await a.p.fill('#other-currency', 'vnd'); await a.p.fill('#amount', '9000000'); await a.p.fill('#payee', 'Market'); await a.p.click('.sheet footer .primary'); await a.p.waitForSelector('text=No exchange rate for VND'); await a.p.fill('#booked', '300'); await a.p.press('#booked', 'Enter'); await a.p.waitForSelector('.sheet', { state: 'detached' }); await a.tab('Transactions'); await a.p.waitForSelector('main >> text=-VND')
await a.p.click('.fab'); assert.equal(await a.p.inputValue('#currency'), 'DKK'); assert.deepEqual(await a.p.locator('#currency option').allInnerTexts(), ['DKK', 'CHF', 'EUR', 'SEK', 'NOK', 'CAD', 'USD', 'Other']); await a.close()
// Dashboard: a widget is removed, the others stay after a restart
await a.tab('Overview'); const widgets = await a.p.locator('.widget').count(); await a.p.click('.overview-head >> text=Edit'); await a.p.click('.widget header .icon-button >> nth=0'); await a.p.click('text=Remove widget'); await a.p.click('.toast >> text=Undo'); assert.equal(await a.p.locator('.widget').count(), widgets); await a.p.click('.widget header .icon-button >> nth=0'); await a.p.click('text=Remove widget'); await a.p.waitForTimeout(300); await a.p.reload()
await a.tab('Overview'); assert.equal(await a.p.locator('.widget').count(), widgets - 1); await a.tab('Reports')
await a.p.click('.pick'); await a.p.click('[role=option] >> text=Money age'); await a.p.waitForSelector('.report >> text=Money age')
await a.tab('Settings'); await a.p.screenshot({ path: '/tmp/s/settings.png' }); await a.p.click('text=Backup')
const [saved] = await Promise.all([a.p.waitForEvent('download'), a.p.click('text=Save backup file')]), file = JSON.parse(fs.readFileSync(await saved.path(), 'utf8'))
assert.ok(file.records.length > 5); assert.ok(!JSON.stringify(file).includes('a long test phrase')); assert.ok(Object.keys(file.rates.CHF ?? {}).length)
// The complete budget as an Excel file
const [book] = await Promise.all([a.p.waitForEvent('download'), a.p.click('text=Save Excel file')]), sheets = await unzip(new Uint8Array(fs.readFileSync(await book.path()))); assert.match(book.suggestedFilename(), /^budget-.*\.xlsx$/); assert.equal(sheets.length, 14); assert.match(new TextDecoder().decode(sheets.find(x => x.name === 'xl/worksheets/sheet1.xml')!.bytes), /Kiosk/)
await a.p.screenshot({ path: '/tmp/s/backup-page.png' })
// Every icon has a start page that opens the same budget
await a.p.click('.sheet [aria-label="Back to settings"]'); await a.p.click('.sheet >> text=App icon'); await a.p.click('.segments >> text=Winter'); assert.equal(await a.p.locator('.icon-list button').count(), 10); await a.p.click('[aria-label="Two-tone leaves, winter"]'); assert.equal(await a.p.getAttribute('link[rel=manifest]', 'href'), './rnd-duo-winter.webmanifest'); await a.p.waitForTimeout(300); await a.p.screenshot({ path: '/tmp/s/icons-page.png' })
const start = await a.c.newPage(); await start.goto(`${url}app-rnd-duo-winter.html`); await start.waitForSelector('main'); assert.match(await start.getAttribute('link[rel=apple-touch-icon]', 'href') ?? '', /rnd-duo-winter/); await start.close()
// A YNAB archive replaces the budget, also on the second device
await a.p.click('.sheet [aria-label="Back to settings"]'); await a.p.click('.sheet >> text=Import from YNAB')
const register = `"Account","Flag","Date","Payee","Category Group/Category","Category Group","Category","Memo","Outflow","Inflow","Cleared"\n${Array.from({ length: 30 }, (_, i) => `"Checking","","${iso(i).split('-').reverse().join('/')}","Shop ${i}","Food: Groceries","Food","Groceries","","kr. 10.00","kr. 0.00","Cleared"`).join('\n')}\n`
await a.p.click('.segments >> text=Export file'); await a.p.setInputFiles('#ynab-files', { name: 'export.zip', mimeType: 'application/zip', buffer: zip({ 'Home - Register.csv': register, 'Home - Plan.csv': `"Month","Category Group/Category","Category Group","Category","Assigned","Activity","Available"\n"${today.toLocaleString('en-US', { month: 'short' })} ${today.getFullYear()}","Food: Groceries","Food","Groceries","kr. 500.00","kr. 0.00","kr. 0.00"\n` }) })
await a.p.waitForSelector('text=1 in 1 groups'); await a.p.screenshot({ path: '/tmp/s/ynab.png' }); assert.ok(await a.p.isDisabled('text=Import budget')); await a.p.check('#ynab-replace'); await a.p.click('text=Import budget'); await a.p.waitForSelector('text=30 transactions, 1 categories'); await a.close()
await b.p.waitForSelector('main >> text=Shop 0', { timeout: 30000 }).catch(async () => { await b.tab('Transactions'); await b.p.waitForSelector('main >> text=Shop 0', { timeout: 20000 }) })
assert.equal(await b.p.locator('main >> text=Kiosk').count(), 0)
// The layout of the overview belongs to one device
await b.tab('Overview'); assert.equal(await b.p.locator('.widget').count(), widgets); await a.tab('Overview'); assert.equal(await a.p.locator('.widget').count(), widgets - 1)
await finish('Browser run')
