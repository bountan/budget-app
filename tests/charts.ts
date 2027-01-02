// Tag preview, savings rate per period, width of lists, pictures of reports, names beside chart parts and currency rates. Run after the build: node tests/charts.ts
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { device, errors, finish } from './device.ts'

const now = new Date(), month = (n: number) => new Date(Date.UTC(now.getFullYear(), now.getMonth() - n, 1)).toISOString().slice(0, 7), kr = (v: number) => Math.round(v * 100)
const at = '000000000000001-0000-test', rec = (k: string, id: string, f: object) => ({ k, id, f: Object.fromEntries(Object.entries(f).map(([x, v]) => [x, [v, at]])) })
const records: unknown[] = [rec('settings', 'main', { currency: 'DKK' }), rec('account', 'a', { name: 'Everyday account', currency: 'DKK', kind: 'cash', sort: 0 }), rec('group', 'g', { name: 'All', sort: 0 }), ...['Rent', 'Groceries', 'Travel'].map((name, sort) => rec('category', `c${sort}`, { name, groupId: 'g', sort }))]
let n = 0; const pay = (m: number, payee: string, v: number, c: string, tags?: string[]) => records.push(rec('tx', `${month(m)}-${n++}`, { accountId: 'a', date: `${month(m)}-01`, amount: kr(v), payee, categoryId: c, ...(tags ? { tags } : {}) }))
for (let m = 14; m >= 0; m--) { pay(m, 'Employer', 20000, 'income'); pay(m, 'Harbor Housing', -8000, 'c0'); pay(m, 'Corner Market', m > 5 ? -9000 : -3000 - m * 100, 'c1') }
for (let m = 9; m > 0; m--) pay(m, `Station ${m}`, -100 * m, 'c2', m % 2 ? ['Coast'] : ['Coast', 'Hills'])
// Accounts in two other currencies. Yen is only selected in the report.
records.push(rec('account', 'f', { name: 'Swiss account', currency: 'CHF', kind: 'cash', sort: 1 }), rec('tx', `${month(2)}-f1`, { accountId: 'f', date: `${month(2)}-03`, amount: 50000, payee: 'Opening balance', categoryId: 'income', starting: true }), rec('tx', `${month(1)}-f2`, { accountId: 'a', date: `${month(1)}-03`, amount: -7000, payee: 'Software', categoryId: 'c2', origAmount: -1000, origCurrency: 'USD' }))
const many = ['Gifts', 'Sports', 'Clothing', 'A category with a rather long name', 'Phone', 'Books', 'Garden']; many.forEach((name, i) => { records.push(rec('group', `h${i}`, { name, sort: i + 1 }), rec('category', `d${i}`, { name: `${name} 1`, groupId: `h${i}`, sort: 0 })); pay(0, 'Shop', -900 + i * 120, `d${i}`) })
// Rates that rise by the same amount every day, or no answer
const calls: URL[] = []; let down = false
const rates = async (c: any) => { await c.route('https://api.frankfurter.dev/**', (r: any) => {
  const u = new URL(r.request().url()), q = u.searchParams, rows = [], start = Date.parse('2020-01-01'), base: Record<string, number> = { DKK: 7.5, CHF: 0.9, USD: 1.1, JPY: 160 }; calls.push(u); if (down) return r.fulfill({ status: 503, headers: { 'access-control-allow-origin': '*' }, body: '' })
  for (let d = Date.parse(q.get('from')!); d <= Date.parse(q.get('to')!); d += 86400000 * (q.get('group') ? 7 : 1)) for (const x of q.get('quotes')!.split(',')) rows.push({ date: new Date(d).toISOString().slice(0, 10), base: 'EUR', quote: x, rate: base[x] * (x === 'DKK' ? 1 : 1 + (d - start) / 86400000 / 10000) })
  return r.fulfill({ headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' }, body: JSON.stringify(rows) })
}) }
const file = { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ app: 'budget', version: 1, records })) }

await Promise.all([true, false].map(async wide => {
  const a = await device(wide, rates), p = a.p, tag = wide ? 'w' : 'p', report = async (name: string) => { await p.click('.reports .pick >> nth=0'); await p.click(`.picker [role=option] >> text="${name}"`); await p.waitForTimeout(250) }
  await p.click('text=Restore a backup file'); await p.setInputFiles('#backup-file', file); await p.click('text=Replace all current data'); await p.waitForSelector('text=Backup restored'); await p.locator('.sheet').waitFor({ state: 'detached' }).catch(() => a.close())
  if (wide) await p.click('.rail-main >> text=Reports'); else await a.tab('Reports')
  // The picture is a vector file with the texts of the report, without controls and embedded pages. Phones do not offer it.
  const picture = async (name: string) => {
    if (!wide) { assert.equal(await p.locator('[aria-label="Save as image"]').count(), 0); return }
    const [d] = await Promise.all([p.waitForEvent('download'), p.click('[aria-label="Save as image"]')]), path = `/tmp/s/picture-${tag}-${name}.svg`; await d.saveAs(path); assert.match(d.suggestedFilename(), /^[a-z-]+-\d{4}-\d{2}\.svg$/)
    const text = fs.readFileSync(path, 'utf8'), page = (await p.locator('.report').first().boundingBox())!, part = p.locator('.report .shares'), box = await part.count() ? (await part.boundingBox())! : page, r = await p.evaluate(([t, box]: any) => { const d = new DOMParser().parseFromString(t, 'image/svg+xml'), e = d.documentElement, all = [...d.querySelectorAll('*')]; return { w: Number(e.getAttribute('width')), h: Number(e.getAttribute('height')), outline: all.filter(x => x.localName === 'rect' && !x.closest('g') && Number(x.getAttribute('width')) > box - 2 && (x.hasAttribute('stroke') || Number(x.getAttribute('height')) < 3)).length, names: [...new Set(all.map(x => x.localName))], loose: all.filter(x => [...x.attributes].some(a => /var\(|oklch|light-dark|color-mix|NaN|undefined/.test(a.value))).length, words: [...d.querySelectorAll('text')].map(x => x.textContent).join(' ') } }, [text, box.width])
    assert.ok(Math.abs(r.w - box.width - 56) < 1 && r.h > 120, `${r.w} ${r.h}`); assert.equal(r.outline, 0); assert.equal(r.loose, 0); assert.ok(r.names.every(x => ['svg', 'style', 'rect', 'g', 'text', 'tspan', 'path', 'line', 'circle', 'polyline', 'polygon', 'defs', 'linearGradient', 'stop', 'title'].includes(x)), r.names.join())
    assert.ok(r.words.includes(await p.innerText('.report h2'))); assert.ok(!/Groups Categories/.test(r.words)); assert.equal(await p.locator('.reports').count(), 1)
  }
  await report('Spending trends'); await picture('trends')
  await report('By tag'); const list = p.locator('.tags-list'); assert.equal(await p.locator('.latest').count(), 0)
  await list.locator('text=Coast').click(); const lines = await p.locator('.latest p').allInnerTexts(); assert.equal(lines.length, 6); assert.match(lines[0], /Station 1\s+kr\.\s100\.00/); assert.match(lines[5], /Station 6/)
  await p.screenshot({ path: `/tmp/s/charts-${tag}-tag.png` }); assert.ok(await p.evaluate(() => { const r = document.querySelector('.latest')!.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && document.documentElement.scrollWidth <= innerWidth }))
  await list.locator('text=Hills').click(); assert.match((await p.locator('.latest p').allInnerTexts())[0], /Station 2/); await p.click('.report .figure'); assert.equal(await p.locator('.latest').count(), 0); await picture('tags')
  // Only the list is narrow, title, tools and lines keep their place in every view
  const place = () => p.evaluate(() => ['.reports .toolbar', '.report', '.report h2', '.report-title'].map(q => { const r = document.querySelector(q)!.getBoundingClientRect(); return [q, Math.round(r.left), q === '.report h2' ? 0 : Math.round(r.width)].join() }).join(' ')), plain = await place()
  if (wide) assert.ok((await p.locator('.report .shares').boundingBox())!.width <= 780)
  // Timeline of tags, payees and income. Entries with several tags are one part, so that every entry counts once.
  for (const name of ['By tag', 'By payee', 'Income flow']) {
    await report(name); if (wide) assert.equal(await place(), plain, name); const sum = await p.innerText('.report .figure'); await p.click('.views [aria-label=Timeline]'); await p.waitForTimeout(250); if (wide) assert.equal(await place(), plain, name)
    assert.equal(await p.locator('.report .figure').first().innerText(), sum, name); assert.equal(await p.locator('.chart svg circle').count(), 0, name); assert.ok(await p.locator('.chart rect.part').count() > 1, name); assert.equal(await p.locator('.report .shares').count(), 0); await p.screenshot({ path: `/tmp/s/charts-${tag}-${name.replace(/ /g, '')}.png` })
    const parts = await p.locator('.legend button').count(); if (parts) { const first = await p.locator('.legend button').first().innerText(); await p.locator('.legend button').first().click(); await p.waitForSelector(`.crumbs >> text=${first}`); await p.click('.crumbs button') }
  }
  await report('By tag'); await p.click('.views [aria-label=Bars]')
  // Figures of the savings rate belong to the selected period and agree with the end of the curve
  await report('Savings rate'); const seen: string[] = []; for (const v of ['6', '12', '0']) { await p.selectOption('#span', v); await p.waitForTimeout(100); seen.push(await p.innerText('.report .figure')) }
  assert.equal(new Set(seen).size, 3, seen.join()); assert.ok(seen.every(x => /^\+\d+(\.\d)?%$/.test(x)), seen.join()); await picture('savings')
  // Curves take the color scheme
  const line = () => p.evaluate(() => getComputedStyle(document.querySelector('.chart svg path[stroke]')!).stroke), before = await line(); await p.evaluate(() => document.documentElement.style.setProperty('--hue', '45')); assert.notEqual(await line(), before); await p.evaluate(() => document.documentElement.style.setProperty('--chroma', '.07')); await p.screenshot({ path: `/tmp/s/charts-${tag}-savings.png` })
  await report('By category'); if (wide) { await p.evaluate(() => { document.documentElement.dataset.theme = 'dark' }); await p.waitForTimeout(100) } await picture('category')
  // The names stand beside the parts without overlapping, and no list repeats them
  const names = async (box: string) => { const l = await p.locator(`${box} .shares-chart svg text:not([text-anchor=middle])`).evaluateAll((x: any[]) => x.map(e => { const r = e.getBoundingClientRect(), s = e.closest('svg').getBoundingClientRect(); return { x: r.x, r: r.right, y: r.y, b: r.bottom, in: r.x >= s.x - 1 && r.right <= s.right + 1 && r.y >= s.y - 2 && r.bottom <= s.bottom + 2 } })); assert.ok(l.every(q => q.in), JSON.stringify(l)); l.forEach((q, i) => l.slice(i + 1).forEach(o => assert.ok(q.r <= o.x || o.r <= q.x || q.b <= o.y + 3 || o.b <= q.y + 3, JSON.stringify([q, o])))); return l.length }
  for (const v of ['Radial', 'Ring']) { await p.click(`.views [aria-label=${v}]`); await p.waitForTimeout(150); assert.ok(await names('.report') >= (wide ? 8 : 6)); await p.screenshot({ path: `/tmp/s/charts-${tag}-${v}.png` }) } assert.equal(await p.locator('.report .shares').count(), 0)
  // Currency rates: the currencies of the budget, others on request, for the selected days
  await p.evaluate(() => { delete document.documentElement.dataset.theme }); const from = (await p.evaluate(() => performance.now()), calls.length); await report('Currency rates'); await p.waitForSelector('.rate-chart path'); const codes = () => p.locator('.rates section p:first-child b').allInnerTexts(); assert.deepEqual(await codes(), ['CHF in DKK', 'USD in DKK'])
  assert.match(await p.innerText('.rates section >> nth=0'), /kr\.\s6\.\d{4}[\s\S]*-\d\.\d\d%/); assert.ok(calls.length > from)
  await p.click('.filter .pick'); await p.click('.filter >> text=JPY, Japanese yen'); await p.keyboard.press('Escape'); await p.waitForSelector('.rates >> text=100 JPY'); await p.selectOption('#span', '1'); await p.waitForTimeout(400); const box = (await p.locator('.rate-chart svg').first().boundingBox())!
  await p.mouse.move(box.x + box.width * 0.6, box.y + 60); if (!wide) await p.touchscreen.tap(box.x + box.width * 0.6, box.y + 60); assert.match(await p.innerText('.rate-chart .tip'), /^kr\.\s\d\.\d{4}\s+\d+ \w{3} \d{4}$/); await p.screenshot({ path: `/tmp/s/charts-${tag}-rates.png` })
  await p.selectOption('#span', '60'); await p.waitForTimeout(400); assert.ok(calls.some(u => u.searchParams.get('group') === 'week')); await p.waitForSelector('.rate-chart path'); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); await picture('rates')
  assert.equal(await p.evaluate(async () => { const r = indexedDB.open('budget-shared'); return new Promise(f => { r.onsuccess = () => { const d = r.result; if (!d.objectStoreNames.contains('rates')) return f('none'); const q = d.transaction('rates').objectStore('rates').get('JPY'); q.onsuccess = () => f(q.result ? 'stored' : 'none') }; r.onerror = () => f('none') }) }), 'none')
  await p.reload(); if (wide) await p.click('.rail-main >> text=Reports'); else await a.tab('Reports'); await report('Currency rates'); await p.waitForSelector('.rates >> text=100 JPY')
  // One chart per row, and no check mark behind the selected report
  const left = await p.locator('.rates section').evaluateAll((l: any[]) => [...new Set(l.map(e => Math.round(e.getBoundingClientRect().left)))]); assert.equal(left.length, 1); await p.click('.reports .pick >> nth=0'); assert.equal(await p.locator('.picker [aria-selected=true] .icon').count(), 1); await p.click('.picker [aria-selected=true] button')
  // Target currency and direction of the pair. The budget currency is the target on every visit, the selection of currencies stays.
  const head = () => p.locator('.rates section').evaluateAll((l: any[]) => l.map(e => e.querySelector('p').innerText.split('\n')[0].trim() + ' ' + e.querySelector('.rate-now b').innerText.replace(/\s/g, ' ')))
  const target = (v: string) => p.selectOption('[aria-label="Target currency"]', v), one = await head(); assert.equal(await p.inputValue('[aria-label="Target currency"]'), 'DKK'); assert.match(one[0], /^CHF in DKK.* kr\. 6\.\d{4}$/)
  await p.click('[aria-label="Swap currencies"]'); const two = await head(), num = (x: string) => Number(x.match(/[\d.]+$/)![0]); assert.match(two[0], /^DKK in CHF/); assert.ok(Math.abs(num(one[0]) * num(two[0]) - 1) < 0.001, `${one[0]} ${two[0]}`); await p.screenshot({ path: `/tmp/s/charts-${tag}-swapped.png` }); await p.click('[aria-label="Swap currencies"]')
  await target('USD'); await p.waitForSelector('.rates >> text=DKK in USD'); assert.deepEqual((await head()).map(x => x.replace(/^100 /, '').slice(0, 10)), ['DKK in USD', 'CHF in USD', 'JPY in USD']); await p.screenshot({ path: `/tmp/s/charts-${tag}-target.png` })
  if (wide) await p.click('.rail-main >> text=Reports'); else await a.tab('Reports'); if (!wide) await p.waitForSelector('.snapshot'); assert.equal(await p.innerText('.pick b >> nth=0'), wide ? 'Currency rates' : 'Dashboard'); await report('Currency rates'); await p.waitForSelector('.rates >> text=100 JPY in DKK'); assert.equal((await head()).length, 3)
  // Widgets
  if (wide) await p.click('.rail-main >> text=Dashboard'); else await a.tab('Reports')
  await p.click('text=Add widget'); await p.selectOption('#widget-report', 'rates'); await p.click('.sheet .primary'); await p.waitForSelector('.widget .rate-chart path'); await p.locator('.widget').last().scrollIntoViewIfNeeded(); await p.screenshot({ path: `/tmp/s/charts-${tag}-widget.png` })
  const age = p.locator('.widget', { hasText: 'Money age' }); await age.scrollIntoViewIfNeeded(); assert.match(await age.innerText(), /days? vs 3 months ago/); await names('.widget'); await p.evaluate(() => scrollTo(0, 0)); await p.screenshot({ path: `/tmp/s/charts-${tag}-overview.png` })
}))
// Without an answer of the service the stored rates stand in
down = true; const d = await device(true, rates); await d.p.click('text=Start with an empty budget'); await d.p.click('.rail-main >> text=Reports'); await d.p.click('.reports .pick >> nth=0'); await d.p.click('.picker [role=option] >> text="Currency rates"'); await d.p.waitForSelector('text=No other currency selected'); await d.p.click('.filter .pick'); await d.p.click('.filter >> text=CHF, Swiss franc'); await d.p.waitForSelector('text=The rates could not be loaded'); errors.splice(0)
await finish('Chart run')
