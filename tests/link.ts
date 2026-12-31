// Installing the app again with another icon: link in the connected app, page in the browser, first start of the new app.
// Run after the build: node tests/link.ts [path to Chrome]
import assert from 'node:assert/strict'
import { connect, device, finish, url } from './device.ts'

const shot = (p: any, name: string) => p.screenshot({ path: `/tmp/s/l-${name}.png` })
const copying = (c: any) => c.addInitScript(() => { Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t: string) => { (window as any).copied = t } } }) })
// Without sync the link names only the icon
const a = await device(false, copying), p = a.p; await p.click('text=Start with an empty budget'); await a.tab('Settings'); assert.equal(await p.locator('.body').evaluate((b: any) => { const r = [...b.children].map((e: any) => e.getBoundingClientRect()); return r.filter((x, i) => i && x.top < r[i - 1].bottom - 1).length }), 0); await p.click('.sheet >> text=App icon'); await p.click('text=Copy link for this icon'); assert.ok((await p.evaluate(() => (window as any).copied)).endsWith('.html')); await a.close()
await a.tab('Accounts'); await p.click('main >> text=Add account'); await p.fill('#account-name', 'Everyday'); await p.fill('#account-start', '50000'); await p.click('text=Save account'); await connect(a)
await a.tab('Settings'); await p.click('.sheet >> text=App icon'); await p.click('.segments >> text=Winter'); await p.click('[aria-label="Two-tone leaves, winter"]'); await p.waitForSelector('text=enter the passphrase'); await shot(p, 'settings'); await p.click('text=Copy link for this icon')
const link: string = await p.evaluate(() => (window as any).copied); assert.match(link, /app-rnd-duo-winter\.html#link=[\w-]+$/); assert.ok(!link.includes('good') && !Buffer.from(link.split('#link=')[1], 'base64url').toString().includes('o/data'))
// The page in the browser hides the connection from the address and survives a reload
const b = await device(); await b.p.goto(link); await b.p.waitForSelector('text=Add this icon'); assert.ok(b.p.url().endsWith('app-rnd-duo-winter.html')); assert.equal(await b.p.getAttribute('link[rel="apple-touch-icon"]', 'href'), './icons/rnd-duo-winter-180.png'); await shot(b.p, 'install'); await b.p.reload(); await b.p.waitForSelector('text=Add this icon')
const cookies = await b.c.cookies(); assert.deepEqual(cookies.map((c: any) => [c.name, c.secure, c.sameSite, c.path]), [['budget-link', true, 'Strict', '/budget-app/']]); assert.ok(cookies[0].expires - Date.now() / 1000 <= 86400)
await b.p.click('text=Open the budget here instead'); await b.p.waitForSelector('text=Set up the budget')
// The new app receives only the cookies
const fresh = async (c: any) => { await c.addCookies(cookies); await c.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true })) }
const n = await device(false, fresh); await n.p.waitForSelector('text=Connect the budget'); await shot(n.p, 'enter'); assert.equal(await n.p.locator('input').count(), 1)
await n.p.fill('#link-passphrase', 'a wrong test phrase'); await n.p.press('#link-passphrase', 'Enter'); await n.p.waitForSelector('text=The passphrase is not correct.'); await n.p.fill('#link-passphrase', 'a long test phrase'); await n.p.press('#link-passphrase', 'Enter'); await n.p.waitForSelector('.tabs', { timeout: 20000 })
await n.tab('Accounts'); await n.p.waitForSelector('main >> text=Everyday'); assert.equal((await n.c.cookies()).length, 0); assert.equal(await n.p.getAttribute('link[rel=icon]', 'href'), './icons/rnd-duo-winter-180.png')
// The connection stays after a restart and carries changes to the first device
await n.p.reload(); await n.p.waitForSelector('.tabs'); await n.tab('Accounts'); await n.p.click('main >> text=Add account'); await n.p.fill('#account-name', 'Second'); await n.p.click('text=Save account'); await a.close(); await a.tab('Accounts'); await p.waitForSelector('main >> text=Second', { timeout: 30000 })
// The link can be declined
const m = await device(false, fresh); await m.p.click('text=Set up without this connection'); await m.p.waitForSelector('text=Set up the budget'); assert.equal((await m.c.cookies()).length, 0)
await finish('Link run')
