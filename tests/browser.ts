// Walks through the built app in Chrome with two simulated devices. GitHub and the rate service are replaced by local stand-ins.
// Run after the build: node tests/browser.ts [path to Chrome]
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { chromium } from 'playwright-core'
import { github } from './github.ts'
import { zip } from './zip.ts'

const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' }
const server = http.createServer((q, r) => {
  const f = path.join('docs', q.url!.split('?')[0].replace(/^\/budget-app\//, '').replace(/^$/, 'index.html'))
  if (!q.url!.startsWith('/budget-app/') || !fs.existsSync(f)) { r.writeHead(404); return r.end() }
  r.writeHead(200, { 'content-type': types[path.extname(f)] ?? 'text/plain' }); r.end(fs.readFileSync(f))
}).listen(0)
const url = `http://localhost:${(server.address() as any).port}/budget-app/`, hub = github(), cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
const browser = await chromium.launch({ executablePath: process.argv[2] ?? '/usr/bin/google-chrome' }), errors: string[] = []
const today = new Date(), iso = (n: number) => new Date(today.getTime() - n * 86400000).toISOString().slice(0, 10)
async function device() {
  const c = await browser.newContext({ viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true }), p = await c.newPage(); p.setDefaultTimeout(10000)
  p.on('pageerror', e => errors.push(e.message)); p.on('console', m => m.type() === 'error' && !/Failed to load resource|ERR_/.test(m.text()) && errors.push(m.text()))
  await c.route('https://api.github.com/**', async r => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors })
    const h = await r.request().allHeaders(), x = await hub.get(r.request().url(), { method: r.request().method(), headers: { Authorization: h.authorization }, body: r.request().postData() ?? undefined } as any)
    await r.fulfill({ status: x.status, headers: { ...cors, 'content-type': 'application/json' }, body: await x.text() })
  })
  await c.route('https://api.frankfurter.dev/**', r => {
    const q = new URL(r.request().url()).searchParams, value: Record<string, number> = { DKK: 7.5, CHF: 0.9375, USD: 1.2 }, rows = []
    for (let d = q.get('from')!; d <= q.get('to')!; d = new Date(Date.parse(d) + 86400000).toISOString().slice(0, 10)) for (const x of q.get('quotes')!.split(',')) rows.push({ date: d, base: 'EUR', quote: x, rate: value[x] })
    return r.fulfill({ headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(rows) })
  })
  await p.goto(url)
  return { c, p, tab: async (t: string) => { await p.click('.tabs [aria-label=Menu]'); await p.click(`.rail >> text="${t}"`) }, close: () => p.click('.sheet [aria-label=Close]') }
}
const connect = async (d: Awaited<ReturnType<typeof device>>) => {
  await d.tab('Settings'); await d.p.click('.sheet >> text=Sync'); await d.p.fill('#repo', 'https://github.com/o/data'); await d.p.fill('#token', 'good'); await d.p.fill('#passphrase', 'a long test phrase'); await d.p.click('.sheet .primary')
  await d.p.waitForSelector('text=Last exchange', { timeout: 20000 }); await d.close()
}
const a = await device()
await a.p.click('text=Start with an empty budget')
await a.tab('Accounts'); await a.p.click('text=Add account'); await a.p.fill('#account-name', 'Swiss'); await a.p.selectOption('#account-currency', 'CHF'); await a.p.fill('#account-start', '1 000.00'); await a.p.click('text=Save account')
await a.p.waitForSelector('main >> text=kr.\u00a08000.00')
await a.tab('Budget'); await a.p.click('.toolbar >> text=Edit'); await a.p.fill('[aria-label="Add group"]', 'Daily'); await a.p.press('[aria-label="Add group"]', 'Enter'); await a.p.fill('[aria-label="Add to Daily"]', 'Food'); await a.p.press('[aria-label="Add to Daily"]', 'Enter'); await a.close()
await a.p.click('[aria-label="Budgeted for Food"]'); for (const k of ['4', '0', '0', 'Plus', '1', '0', '0']) await a.p.click(`.keypad [aria-label="${k}"]`); await a.p.click('.keypad .primary')
assert.match(await a.p.innerText('.ready'), /7500\.00/)
// Bank file with a manual entry that has to be recognized
await a.p.click('.fab'); await a.p.fill('#amount', '12.50'); await a.p.fill('#payee', 'Coop'); await a.p.selectOption('#category', { index: 2 }); await a.p.click('.sheet footer .primary')
await a.tab('Accounts'); await a.p.click('main >> .card >> text=Swiss'); await a.p.click('text=Import bank file')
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
await b.p.click('.fab'); await b.p.fill('#amount', '5'); await b.p.fill('#payee', 'Kiosk'); await b.p.click('.sheet footer .primary'); await b.p.waitForTimeout(300); await b.p.reload()
await b.tab('Transactions'); await b.p.waitForSelector('main >> text=Kiosk')
await b.c.setOffline(false); await b.p.waitForTimeout(500)
await b.tab('Settings'); await b.p.click('.sheet >> text=Sync'); await b.p.waitForTimeout(500); await b.p.screenshot({ path: '/tmp/s/sync.png' }); await b.close()
await a.tab('Settings'); await a.p.click('.sheet >> text=Sync'); await a.p.click('text=Sync now'); await a.p.waitForTimeout(700); await a.close(); await a.tab('Transactions'); await a.p.waitForSelector('main >> text=Kiosk')
// Imported rows wait for review, also on the second device
await b.p.click('.banner'); await b.p.click('.approve >> nth=0'); await b.p.selectOption('#category', { index: 2 }); await b.p.click('.sheet footer .primary')
// A monthly payment planned for tomorrow appears in the calendar
await a.p.click('.fab'); await a.p.fill('#amount', '20'); await a.p.fill('#payee', 'Phone plan'); await a.p.fill('#date', iso(-1)); await a.p.selectOption('#repeat', 'month'); await a.p.click('.sheet footer .primary')
await a.tab('Calendar'); await a.p.waitForSelector('.planned >> text=Phone plan')
// The form starts with the last account and the last currency of that account
await a.p.click('.fab'); await a.p.selectOption('#currency', 'DKK'); await a.p.fill('#amount', '30'); await a.p.fill('#payee', 'Train'); await a.p.click('.sheet footer .primary')
await a.p.click('.fab'); assert.equal(await a.p.inputValue('#currency'), 'DKK'); assert.match(await a.p.innerText('#account option:checked'), /Swiss/); await a.close()
// An exceptional currency without a daily rate needs the booked amount and is not preselected later
await a.p.click('.fab'); await a.p.selectOption('#currency', 'other'); await a.p.fill('#other-currency', 'vnd'); await a.p.fill('#amount', '90000'); await a.p.fill('#payee', 'Market'); assert.ok(await a.p.isDisabled('.sheet footer .primary')); await a.p.fill('#booked', '3'); await a.p.click('.sheet footer .primary'); await a.tab('Transactions'); await a.p.waitForSelector('main >> text=-VND')
await a.p.click('.fab'); assert.equal(await a.p.inputValue('#currency'), 'DKK'); assert.deepEqual(await a.p.locator('#currency option').allInnerTexts(), ['DKK', 'CHF', 'EUR', 'SEK', 'NOK', 'CAD', 'USD', 'Other']); await a.close()
// Dashboard: a widget is removed, the others stay after a restart
await a.tab('Reports'); const widgets = await a.p.locator('.widget').count(); await a.p.click('.toolbar >> text=Edit'); await a.p.click('.widget header .icon-button >> nth=0'); await a.p.click('text=Remove widget'); await a.p.waitForTimeout(300); await a.p.reload()
await a.tab('Reports'); assert.equal(await a.p.locator('.widget').count(), widgets - 1)
await a.p.click('.pick'); await a.p.click('[role=option] >> text=Money age'); await a.p.waitForSelector('.report >> text=Money age')
await a.tab('Settings'); await a.p.screenshot({ path: '/tmp/s/settings.png' }); await a.p.click('text=Backup')
const [saved] = await Promise.all([a.p.waitForEvent('download'), a.p.click('text=Save backup file')]), file = JSON.parse(fs.readFileSync(await saved.path(), 'utf8'))
assert.ok(file.records.length > 5); assert.ok(!JSON.stringify(file).includes('a long test phrase'))
// Every icon has a start page that opens the same budget
await a.p.click('.sheet [aria-label="Back to settings"]'); await a.p.click('.sheet >> text=App icon'); await a.p.click('[aria-label="Rising coin"]'); assert.equal(await a.p.getAttribute('link[rel=manifest]', 'href'), './rising-coin.webmanifest'); await a.p.waitForTimeout(300); await a.p.screenshot({ path: '/tmp/s/icons-page.png' })
const start = await a.c.newPage(); await start.goto(`${url}app-rising-coin.html`); await start.waitForSelector('main'); assert.match(await start.getAttribute('link[rel=apple-touch-icon]', 'href') ?? '', /rising-coin/); await start.close()
// A YNAB archive replaces the budget, also on the second device
await a.p.click('.sheet [aria-label="Back to settings"]'); await a.p.click('.sheet >> text=Import from YNAB')
const register = `"Account","Flag","Date","Payee","Category Group/Category","Category Group","Category","Memo","Outflow","Inflow","Cleared"\n${Array.from({ length: 30 }, (_, i) => `"Checking","","${iso(i).split('-').reverse().join('/')}","Shop ${i}","Food: Groceries","Food","Groceries","","kr. 10.00","kr. 0.00","Cleared"`).join('\n')}\n`
await a.p.setInputFiles('#ynab-files', { name: 'export.zip', mimeType: 'application/zip', buffer: zip({ 'Home - Register.csv': register, 'Home - Plan.csv': `"Month","Category Group/Category","Category Group","Category","Assigned","Activity","Available"\n"${today.toLocaleString('en-US', { month: 'short' })} ${today.getFullYear()}","Food: Groceries","Food","Groceries","kr. 500.00","kr. 0.00","kr. 0.00"\n` }) })
await a.p.waitForSelector('text=1 in 1 groups'); await a.p.screenshot({ path: '/tmp/s/ynab.png' }); assert.ok(await a.p.isDisabled('text=Import budget')); await a.p.check('#ynab-replace'); await a.p.click('text=Import budget'); await a.p.waitForSelector('text=30 transactions, 1 categories'); await a.close()
await b.p.waitForSelector('main >> text=Shop 0', { timeout: 30000 }).catch(async () => { await b.tab('Transactions'); await b.p.waitForSelector('main >> text=Shop 0', { timeout: 20000 }) })
assert.equal(await b.p.locator('main >> text=Kiosk').count(), 0)
assert.deepEqual(errors, [])
console.log('Browser run passed'); await browser.close(); server.close()
