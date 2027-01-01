// Simulated devices in Chrome with stand-ins for GitHub and the rate service. Shared by the browser runs.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { chromium } from 'playwright-core'
import { github } from './github.ts'
import { plan } from './plan.ts'

const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' }
// A changed service worker stands for a new version on the server
export const release = { note: '' }
export const server = http.createServer((q, r) => {
  const f = path.join('docs', q.url!.split('?')[0].replace(/^\/budget-app\//, '').replace(/^$/, 'index.html'))
  if (!q.url!.startsWith('/budget-app/') || !fs.existsSync(f)) { r.writeHead(404); return r.end() }
  r.writeHead(200, { 'content-type': types[path.extname(f)] ?? 'text/plain' }); r.end(f.endsWith('sw.js') ? fs.readFileSync(f, 'utf8') + release.note : fs.readFileSync(f))
}).listen(0)
export const url = `http://localhost:${(server.address() as any).port}/budget-app/`, hub = github(), cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
export const browser = await chromium.launch({ executablePath: process.argv[2] ?? '/usr/bin/google-chrome' }), errors: string[] = []
export const today = new Date(), iso = (n: number) => new Date(today.getTime() - n * 86400000).toISOString().slice(0, 10)
// prepare runs before the first page is opened
export async function device(wide = false, prepare?: (c: any) => Promise<unknown>) {
  const c = await browser.newContext(wide ? { viewport: { width: 1360, height: 820 } } : { viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true }), p = await c.newPage(); p.setDefaultTimeout(10000)
  p.on('pageerror', e => errors.push(e.message)); p.on('console', m => m.type() === 'error' && !/Failed to load resource|ERR_/.test(m.text()) && errors.push(m.text()))
  await c.route('https://api.github.com/**', async r => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors })
    const h = await r.request().allHeaders(), x = await hub.get(r.request().url(), { method: r.request().method(), headers: { Authorization: h.authorization }, body: r.request().postData() ?? undefined } as any)
    await r.fulfill({ status: x.status, headers: { ...cors, 'content-type': 'application/json' }, body: await x.text() })
  })
  await c.route('https://api.ynab.com/**', r => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors })
    const path = new URL(r.request().url()).pathname, ok = r.request().headers().authorization === 'Bearer ynab'
    return r.fulfill({ status: ok ? 200 : 401, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(!ok ? { error: { detail: 'Unauthorized' } } : { data: path === '/v1/plans' ? { plans: [{ id: 'p1', name: 'Home' }, { id: 'p2', name: 'Other' }] } : { plan: plan(iso) } }) })
  })
  await c.route('https://api.frankfurter.dev/**', r => {
    const q = new URL(r.request().url()).searchParams, value: Record<string, number> = { DKK: 7.5, CHF: 0.9375, USD: 1.2, CAD: 1.5 }, rows = []
    for (let d = q.get('from')!; d <= q.get('to')!; d = new Date(Date.parse(d) + 86400000).toISOString().slice(0, 10)) for (const x of q.get('quotes')!.split(',')) rows.push({ date: d, base: 'EUR', quote: x, rate: value[x] })
    return r.fulfill({ headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(rows) })
  })
  await prepare?.(c)
  await p.goto(url)
  return { c, p, tab: async (t: string) => { await p.click('.tabs [aria-label=Menu]'); await p.click(t === 'Settings' ? '.rail-settings' : t === 'Transactions' ? '.rail-main >> text=Transactions' : `.rail >> text="${t}"`) }, close: () => p.click('.sheet [aria-label=Close]') }
}
export const connect = async (d: Awaited<ReturnType<typeof device>>) => {
  await d.tab('Settings'); await d.p.click('.sheet >> text="Sync"'); await d.p.fill('#repo', 'https://github.com/o/data'); await d.p.fill('#token', 'good'); await d.p.fill('#passphrase', 'a long test phrase'); await d.p.click('.sheet .primary')
  await d.p.waitForSelector('text=Last exchange', { timeout: 20000 }); await d.close()
}
export const finish = async (name: string) => { assert.deepEqual(errors, []); console.log(`${name} passed`); await browser.close(); server.close() }

// Chooses from a field with a list: typing filters, a click on the first match selects
export async function choose(p: any, field: string, name: string) {
  await p.click(field); await p.fill(field, name); await p.locator('.combo-list [role=option] button').filter({ has: p.locator(`span:text-is("${name}")`) }).first().click()
}

// Opens the list of groups and categories
export async function edit(p: any) {
  await p.waitForSelector('.budget'); if (await p.isVisible('.budget .toolbar')) return p.click('.toolbar >> text=Edit')
  await p.click('.more > button'); await p.click('text=Adjust budget'); await p.click('text=Categories and groups')
}
