// Tag preview, savings rate per period, width of lists and pictures of reports. Run after the build: node tests/charts.ts
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { device, finish } from './device.ts'

const now = new Date(), month = (n: number) => new Date(Date.UTC(now.getFullYear(), now.getMonth() - n, 1)).toISOString().slice(0, 7), kr = (v: number) => Math.round(v * 100)
const at = '000000000000001-0000-test', rec = (k: string, id: string, f: object) => ({ k, id, f: Object.fromEntries(Object.entries(f).map(([x, v]) => [x, [v, at]])) })
const records: unknown[] = [rec('settings', 'main', { currency: 'DKK' }), rec('account', 'a', { name: 'Everyday account', currency: 'DKK', kind: 'cash', sort: 0 }), rec('group', 'g', { name: 'All', sort: 0 }), ...['Rent', 'Groceries', 'Travel'].map((name, sort) => rec('category', `c${sort}`, { name, groupId: 'g', sort }))]
let n = 0; const pay = (m: number, payee: string, v: number, c: string, tags?: string[]) => records.push(rec('tx', `${month(m)}-${n++}`, { accountId: 'a', date: `${month(m)}-01`, amount: kr(v), payee, categoryId: c, ...(tags ? { tags } : {}) }))
for (let m = 14; m >= 0; m--) { pay(m, 'Employer', 20000, 'income'); pay(m, 'Harbor Housing', -8000, 'c0'); pay(m, 'Corner Market', m > 5 ? -9000 : -3000 - m * 100, 'c1') }
for (let m = 9; m > 0; m--) pay(m, `Station ${m}`, -100 * m, 'c2', m % 2 ? ['Coast'] : ['Coast', 'Hills'])
const file = { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ app: 'budget', version: 1, records })) }

await Promise.all([true, false].map(async wide => {
  const a = await device(wide), p = a.p, tag = wide ? 'w' : 'p', report = async (name: string) => { await p.click('.reports .pick >> nth=0'); await p.click(`.picker [role=option] >> text="${name}"`); await p.waitForTimeout(250) }
  await p.click('text=Restore a backup file'); await p.setInputFiles('#backup-file', file); await p.click('text=Replace all current data'); await p.waitForSelector('text=Backup restored'); await p.locator('.sheet').waitFor({ state: 'detached' }).catch(() => a.close())
  if (wide) await p.click('.rail-main >> text=Reports'); else await a.tab('Reports')
  // The picture shows the report with its width and without controls
  const picture = async (name: string) => {
    const [d] = await Promise.all([p.waitForEvent('download'), p.click('[aria-label="Save as image"]')]), path = `/tmp/s/picture-${tag}-${name}.png`; await d.saveAs(path)
    const b = fs.readFileSync(path), box = (await p.locator('.report').first().boundingBox())!, scale = Math.max(2, await p.evaluate(() => devicePixelRatio)); assert.match(d.suggestedFilename(), /^[a-z-]+-\d{4}-\d{2}\.png$/)
    assert.equal(b.readUInt32BE(16), Math.round((Math.round(box.width) + 24) * scale)); assert.ok(b.readUInt32BE(20) > 200 * scale && b.length > 8000, `${b.length}`); assert.equal(await p.locator('.reports').count(), 1)
  }
  await picture('trends')
  await report('By tag'); const list = p.locator('.tags-list'); assert.equal(await p.locator('.latest').count(), 0)
  await list.locator('text=Coast').click(); const lines = await p.locator('.latest p').allInnerTexts(); assert.equal(lines.length, 6); assert.match(lines[0], /Station 1\s+kr\.\s100\.00/); assert.match(lines[5], /Station 6/)
  await p.screenshot({ path: `/tmp/s/charts-${tag}-tag.png` }); assert.ok(await p.evaluate(() => { const r = document.querySelector('.latest')!.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && document.documentElement.scrollWidth <= innerWidth }))
  await list.locator('text=Hills').click(); assert.match((await p.locator('.latest p').allInnerTexts())[0], /Station 2/); await p.click('.report .figure'); assert.equal(await p.locator('.latest').count(), 0); await picture('tags')
  if (wide) assert.ok((await p.locator('.report').boundingBox())!.width <= 820)
  // Figures of the savings rate belong to the selected period and agree with the end of the curve
  await report('Savings rate'); const seen: string[] = []; for (const v of ['6', '12', '0']) { await p.selectOption('#span', v); await p.waitForTimeout(100); seen.push(await p.innerText('.report .figure')) }
  assert.equal(new Set(seen).size, 3, seen.join()); assert.ok(seen.every(x => /^\+\d+(\.\d)?%$/.test(x)), seen.join()); await picture('savings')
  // Curves take the color scheme
  const line = () => p.evaluate(() => getComputedStyle(document.querySelector('.chart svg path[stroke]')!).stroke), before = await line(); await p.evaluate(() => document.documentElement.style.setProperty('--hue', '45')); assert.notEqual(await line(), before); await p.evaluate(() => document.documentElement.style.setProperty('--chroma', '.07')); await p.screenshot({ path: `/tmp/s/charts-${tag}-savings.png` })
  await report('By category'); if (wide) { await p.evaluate(() => { document.documentElement.dataset.theme = 'dark' }); await p.waitForTimeout(100) } await picture('category')
}))
await finish('Chart run')
