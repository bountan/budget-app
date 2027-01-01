// Fixed costs, changes and goal progress on both widths. Run after the build: node tests/insights.ts
import assert from 'node:assert/strict'
import { connect, device, finish } from './device.ts'

const now = new Date(), month = (n: number) => new Date(Date.UTC(now.getFullYear(), now.getMonth() - n, 1)).toISOString().slice(0, 7)
const at = '000000000000001-0000-test', rec = (k: string, id: string, f: object) => ({ k, id, f: Object.fromEntries(Object.entries(f).map(([x, v]) => [x, [v, at]])) }), kr = (v: number) => Math.round(v * 100)
const records: unknown[] = [rec('settings', 'main', { currency: 'DKK' }), rec('account', 'a', { name: 'Everyday account', currency: 'DKK', kind: 'cash', sort: 0 }), rec('group', 'g', { name: 'All', sort: 0 })]
const cats: [string, string, object?][] = [['rent', 'Rent'], ['power', 'Electricity'], ['ins', 'Insurance'], ['media', 'Film and music'], ['food', 'Groceries'], ['rest', 'Restaurant'], ['cloth', 'Clothing'], ['trip', 'Summer trip', { type: 'bydate', amount: kr(9000), currency: 'DKK', due: month(-4) }], ['laptop', 'New laptop', { type: 'bydate', amount: kr(12000), currency: 'DKK', due: month(-12) }], ['bike', 'Bicycle', { type: 'bydate', amount: kr(6000), currency: 'DKK' }], ['res', 'Reserve', { type: 'bydate', amount: kr(30000), currency: 'DKK' }]]
cats.forEach(([id, name, target], sort) => records.push(rec('category', id, { name, groupId: 'g', sort, target: target ?? null })))
let n = 0; const pay = (m: number, d: string, payee: string, v: number, c: string) => records.push(rec('tx', `${month(m)}-${n++}`, { accountId: 'a', date: `${month(m)}-${d}`, amount: -kr(v), payee, categoryId: c })), as = (m: number, c: string, v: number) => records.push(rec('assign', `${month(m)}:${c}`, { amount: kr(v), currency: 'DKK' }))
records.push(rec('tx', `${month(13)}-open`, { accountId: 'a', date: `${month(13)}-01`, amount: kr(400000), payee: 'Opening balance', categoryId: 'income', starting: true }))
for (let m = 13; m > 0; m--) {
  pay(m, '01', 'Harbor Housing', 6900, 'rent'); pay(m, '03', 'Nordic Power', 380 + m * 37 % 90, 'power'); pay(m, '07', 'Film streaming', m > 9 ? 129 : 149, 'media'); if (m < 4) pay(m, '12', 'Podcast app', 39, 'media')
  for (const d of ['04', '10', '13', '21', '26']) pay(m, d, 'Corner Market', 250 + (m * 31 + Number(d) * 17) % 190, 'food')
  for (let i = 0; i < (m === 1 ? 9 : 6); i++) pay(m, String(9 + i * 2).padStart(2, '0'), m === 1 && i > 5 ? 'Pizzeria' : 'Bistro', m === 1 ? 190 : 180, 'rest')
  if (m > 1 && m % 2) pay(m, '17', 'Coat Shop', 900, 'cloth')
}
pay(13, '15', 'Contents insurance', 3720, 'ins'); pay(1, '15', 'Contents insurance', 3720, 'ins')
records.push(rec('schedule', 'p1', { accountId: 'a', payee: 'Harbor Housing', amount: -kr(6900), start: `${month(-1)}-01`, every: 'month', categoryId: 'rent' }))
for (const m of [3, 2, 1]) { as(m, 'trip', 600); as(m, 'laptop', 1000) } as(5, 'bike', 600); as(5, 'res', 30000)
const file = { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ app: 'budget', version: 1, records })) }

for (const wide of [false, true]) {
  const a = await device(wide), p = a.p, shot = (x: string) => p.screenshot({ path: `/tmp/s/ins-${wide ? 'w' : 'p'}-${x}.png`, fullPage: true }), text = (s: string) => p.innerText(s), report = async (name: string) => { await p.click('.reports .pick >> nth=0'); await p.click(`.picker [role=option] >> text="${name}"`); await p.waitForTimeout(250) }
  // No part may be wider than the page
  const fits = async () => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.report *')].every(e => e.getBoundingClientRect().right <= innerWidth + 1)))
  await p.click('text=Restore a backup file'); await p.setInputFiles('#backup-file', file); await p.click('text=Replace all current data'); await p.waitForSelector('text=Backup restored'); await p.locator('.sheet').waitFor({ state: 'detached' }).catch(() => a.close())
  if (wide) await p.click('.rail-main >> text=Reports'); else await a.tab('Reports')
  await report('Fixed costs')
  assert.match(await text('.report'), /Fixed and subscriptions, per month\s+kr\.\s6900\.00/); assert.match(await text('.payments'), /Possible recurring payments\s+5 new/); await fits(); await shot('fixed-new')
  const found = (name: string) => p.locator('.found li', { hasText: name }), known = (name: string) => p.locator('.payments > ul:not(.found) li', { hasText: name })
  await found('Nordic Power').locator('text=Fixed').click(); await found('Contents insurance').locator('text=Fixed').click(); await found('Film streaming').locator('text=Subscription').click(); await found('Podcast app').locator('text=Ignore').click(); await found('Coat Shop').locator('text=Ignore').click(); await p.waitForTimeout(150)
  assert.equal(await p.locator('.found').count(), 0); assert.match(await known('Contents insurance').innerText(), /kr\.\s310\.00[\s\S]*kr\.\s3720\.00 yearly/); assert.match(await known('Film streaming').innerText(), /kr\.\s129\.00 until \w+ \d{4}, \+16%/); assert.match(await text('.payments'), /Ignored\s*2/); await fits()
  await p.mouse.move(5, 5); await shot('fixed')
  // The type can be changed on the payment, and a change can be taken back
  const figure = await text('.report .figure'); await known('Film streaming').locator('select').selectOption('variable'); await p.waitForTimeout(100); assert.notEqual(await text('.report .figure'), figure); if (wide) await p.click('.toast >> text=Undo'); else { await p.click('.tabs [aria-label=Menu]'); await p.click('.rail [aria-label=Undo]'); await p.locator('.scrim').click({ position: { x: 10, y: 300 } }) } await p.waitForTimeout(100); assert.equal(await text('.report .figure'), figure)
  await report('What changed'); if (now.getDate() > 7) await p.click('[aria-label="Previous month"]'); await p.waitForTimeout(150)
  const rows = await p.locator('.differences .name').allInnerTexts(); assert.ok(rows.includes('Restaurant') && !rows.includes('Insurance') && !rows.includes('Rent'), rows.join())
  await p.click('.differences >> text=Restaurant'); assert.match(await text('.reasons'), /More purchases\s+9 instead of 6\s+\+kr\.\s540\.00[\s\S]*Amount per purchase\s+kr\.\s190\.00 instead of kr\.\s180\.00\s+\+kr\.\s90\.00[\s\S]*Pizzeria/); await fits(); await shot('changed')
  await p.click('.segments >> text=Previous year'); await p.waitForTimeout(150); assert.match(await text('.report'), /compared to \w+ \d{4}/)
  await report('Goal progress'); const states = await p.locator('.goals .badge-text').allInnerTexts(); assert.match(states[0], /months? late/); assert.deepEqual(states.slice(1), ['On time', 'Paused', 'Reached']); assert.match(await text('.goals'), /per month instead of kr\.\s600\.00 restores the date/); assert.equal(await p.locator('#span').count(), 0); await fits(); await shot('goals')
  // All three as widgets
  if (wide) await p.click('.rail-main >> text=Overview'); else await a.tab('Overview')
  for (const r of ['fixed', 'changed', 'goals']) { await p.click('text=Add widget'); await p.selectOption('#widget-report', r); await p.click('.sheet .primary') }
  await p.waitForTimeout(300); assert.equal(await p.locator('.widget').count(), 11); await p.locator('.widget').last().scrollIntoViewIfNeeded(); await p.screenshot({ path: `/tmp/s/ins-${wide ? 'w' : 'p'}-widgets.png` })
  if (!wide) continue
  // The selection reaches another device
  await connect({ ...a, tab: async () => { await p.click('.rail-settings') } } as any); const b = await device(); await connect(b); await b.tab('Reports'); await b.p.click('.reports .pick >> nth=0'); await b.p.click('.picker [role=option] >> text="Fixed costs"'); await b.p.waitForTimeout(250); assert.equal(await b.p.locator('.found').count(), 0); assert.equal(await b.p.locator('.report .figure').first().innerText(), figure)
}
await finish('Insight run')
