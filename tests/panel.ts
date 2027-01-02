// Side panel, automatic budgeting, goal types and bars on the budget page of the built app.
// Run after the build: node tests/panel.ts [path to Chrome]
import assert from 'node:assert/strict'
import { device, finish, edit } from './device.ts'

const a = await device(true), p = a.p, shot = (name: string) => p.screenshot({ path: `/tmp/s/k-${name}.png` })
await p.click('text=Start with an empty budget'); await p.click('.rail-title'); await p.click('main >> text=Add account'); await p.fill('#account-name', 'Main'); await p.fill('#account-start', '90000'); await p.click('text=Save account')
await p.click('.rail-main >> text=Budget'); await edit(p)
const add = async (label: string, name: string) => { await p.fill(`[aria-label="${label}"]`, name); await p.press(`[aria-label="${label}"]`, 'Enter') }, names = ['Food', 'Rent', 'A category with a rather long name', 'Trip', 'Books', 'Sports', 'Gifts', 'Train', 'Phone', 'Garden']
await add('Add group', 'Daily'); for (const n of names) await add('Add to Daily', n)
await a.close()
const cells = p.locator('.row input.cell'); assert.equal(await cells.count(), names.length)
for (const [i, v] of ['18000', '6900', '1234.5', '11250.5', '43.1', '5', '52.4', '690', '348', '20'].entries()) { await cells.nth(i).fill(v); await cells.nth(i).press('Enter') }
// Amounts form two columns with a common right edge, nothing scrolls sideways
await p.click('.auto >> text=Reset to zero'); await p.waitForSelector('.plan')
const edges = (n: number) => p.locator(`.plan td:nth-child(${n})`).evaluateAll((l: any[]) => [...new Set(l.map(e => Math.round(e.getBoundingClientRect().right)))].length)
assert.deepEqual([await edges(2), await edges(3)], [1, 1]); const fits = () => p.locator('.plan').evaluate((e: any) => e.scrollWidth <= e.clientWidth); assert.ok(await fits()); await p.locator('.plan').scrollIntoViewIfNeeded(); await shot('auto')
// The panel follows the pointer, keeps its width after a restart and leaves room for the table
const width = async () => Math.round((await p.locator('.side').boundingBox())!.width), drag = async (by: number) => { const h = (await p.locator('.side-handle').boundingBox())!, x = h.x + h.width / 2; await p.mouse.move(x, 300); await p.mouse.down(); await p.mouse.move(x + by / 2, 310); await p.mouse.move(x + by, 320); await p.mouse.up() }
const before = await width(); await drag(-150); const wider = await width(); assert.ok(Math.abs(wider - before - 150) < 8, `${before} ${wider}`); assert.ok(await fits()); await shot('wide')
await p.reload(); await p.waitForSelector('.side'); assert.equal(await width(), wider); await drag(-900); assert.ok(await p.locator('.budget').evaluate((e: any) => e.clientWidth >= 459)); await p.dblclick('.side-handle'); assert.equal(await width(), before)
await p.focus('.side-handle'); await p.keyboard.press('ArrowLeft'); assert.equal(await width(), before + 20)
// Three goal types, the amount to reach with and without a date
await p.click('.row .name >> text=Trip'); await p.click('.side >> text=Add a goal'); assert.deepEqual(await p.locator('#target-type option').allInnerTexts(), ['Reach an amount', 'Set aside each month', 'Refill each month'])
await p.selectOption('#target-type', 'bydate'); await p.fill('#target-amount', '20000'); await shot('goal'); await p.selectOption('#target-when', 'any'); assert.equal(await p.locator('#target-every').count(), 0); await p.click('text=Save goal'); await p.waitForSelector('.side >> text=/^Reach kr\\.\\s20.000\\.00$/'); await p.waitForSelector('.row >> text=/11.250\\.50 of kr\\.\\s20.000/')
await p.click('.side >> text=/^Reach kr/'); assert.equal(await p.inputValue('#target-when'), 'any'); await p.selectOption('#target-when', 'month'); await p.click('text=Save goal'); await p.waitForSelector('.side >> text=/^Reach .* by /')
// A goal is muted for one month and back, rows have no marks, overspending shows only in the amounts
await p.click('.row .name >> text=Books'); await p.click('.side >> text=Add a goal'); await p.selectOption('#target-type', 'monthly'); await p.fill('#target-amount', '500'); await p.click('text=Save goal')
const books = p.locator('.row', { hasText: 'Books' }); await books.locator('.title-line >> text=/needed$/').waitFor(); assert.equal(await books.locator('.pill.yellow').count(), 1); await shot('goal-open')
await p.click('.side >> text=/^Mute for /'); await books.locator('.title-line >> text=Goal muted').waitFor(); assert.equal(await books.locator('.pill.green').count(), 1); assert.equal(await p.locator('.side .callout').count(), 0); await shot('goal-muted')
await p.click('[aria-label="Next month"]'); await books.locator('.title-line >> text=/needed$/').waitFor(); await p.click('[aria-label="Previous month"]'); await p.reload(); await books.locator('.title-line >> text=Goal muted').waitFor()
await books.locator('.name').click(); await p.click('.side >> text=/^Unmute for /'); await books.locator('.title-line >> text=/needed$/').waitFor()
await p.fill('#budget-search', 'Sports'); const sports = p.locator('.row', { hasText: 'Sports' }); await sports.locator('input.cell').fill('-1000'); await sports.locator('input.cell').press('Enter'); await sports.locator('.pill.red').waitFor(); assert.equal((await sports.innerText()).includes('Overspent'), false); await shot('overspent')
const on = () => p.locator('.filters [aria-pressed=true]').innerText()
// A click on the active filter or on its notice shows all categories again; the card fills the row beside the month without a sign at the amount
for (const press of [() => p.click('.ready-line.red'), () => p.click('.filters >> text=Available'), () => p.click('.filters >> text=Goals')]) { await press(); assert.notEqual(await on(), 'All'); await press(); assert.equal(await on(), 'All') }
const side = (q: string) => p.locator(q).first().evaluate((e: any) => { const r = e.getBoundingClientRect(); return [r.left, r.right, r.top, r.bottom].map(Math.round) }), [month, card, table] = [await side('.month'), await side('.ready'), await side('.columns')]
assert.ok(card[0] - month[1] < 30 && card[1] === table[1] && card[2] < month[3] && card[3] > month[2], `${month} ${card} ${table}`); assert.equal(await p.locator('.ready-main .icon').count(), 0); await shot('header')
await sports.locator('input.cell').fill('5'); await sports.locator('input.cell').press('Enter'); await p.fill('#budget-search', ''); assert.equal(await p.locator('.budget .goal, .row .icon').count(), 0)
await p.click('.row .name >> text=Trip'); assert.equal(await p.locator('.rail-head, .budget-switch, .rail-group').count(), 0); assert.equal(await p.locator('.rail-end [aria-label=Undo], .rail-end [aria-label=Redo]').count(), 0)
await p.click('.rail-settings'); await shot('settings');
// Every sidebar color leaves the texts readable in both appearances, the choice stays after a restart and can be taken back
const contrast = () => p.evaluate(() => {
  const cx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!, rgb = (c: string, under?: string) => { cx.clearRect(0, 0, 1, 1); for (const x of [under, c]) if (x) { cx.fillStyle = x; cx.fillRect(0, 0, 1, 1) } return [...cx.getImageData(0, 0, 1, 1).data].slice(0, 3) }
  const lum = (c: number[]) => { const [r, g, b] = c.map(v => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b }, side = getComputedStyle(document.querySelector('.rail')!).backgroundColor
  return Math.min(...['.rail-main button', '.rail-main [aria-current]', '.rail-accounts .num', '.rail-accounts .name', '.sync-line'].map(q => { const e = document.querySelector(q)!, s = getComputedStyle(e), own = getComputedStyle(e.closest('button')!).backgroundColor, l = [lum(rgb(s.color)), lum(rgb(own, side))].sort((x, y) => y - x); return (l[0] + 0.05) / (l[1] + 0.05) }))
})
for (const look of ['Dark', 'Light']) { await p.click(`.sheet [aria-label=Appearance] >> text=${look}`); for (const name of ['Plain', 'Slate', 'Plum', 'Clay', 'Sand', 'Sage', 'Mist', 'Stone']) { await p.click(`[aria-label="Color scheme"] [aria-label=${name}]`); assert.equal(await p.locator('[aria-label="Color scheme"] [aria-pressed=true]').count(), 1); const c = await contrast(); assert.ok(c >= 4.5, `${look} ${name} ${c}`) } }
await p.fill('[aria-label="Own color"]', '#2f4a3d'); await p.locator('.swatch-own.on').waitFor(); assert.ok(await contrast() >= 4.5)
await p.click('[aria-label="Color scheme"] [aria-label=Slate]'); await shot('side-settings'); await p.reload(); await p.waitForSelector('.rail'); assert.equal(await p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--rail')), '#4a5b6d'); await shot('side')
// A stored side bar color with another button color becomes one scheme; a stored color without side bar color stays as it is
const stored = async (v: object) => { await p.evaluate(x => localStorage.setItem('budget-scheme', JSON.stringify(x)), v); await p.reload(); await p.waitForSelector('.rail'); await p.click('.rail-settings'); return p.evaluate(() => [document.documentElement.dataset.side ?? '', document.documentElement.style.getPropertyValue('--hue'), document.querySelector('[aria-label="Color scheme"] [aria-pressed=true]')?.getAttribute('aria-label') ?? '']) }
assert.deepEqual(await stored({ color: '#007069', ground: 'warm', side: '#4a5b6d' }), ['dark', '250.1', 'Slate']); await p.keyboard.press('Escape')
const kept = await stored({ color: '#007069', ground: 'warm' }); assert.equal(kept[0], ''); assert.ok(Math.abs(Number(kept[1]) - 187.3) < 1); assert.equal(kept[2], '')
await p.click('[aria-label="Color scheme"] [aria-label=Plain]'); assert.equal(await p.evaluate(() => document.documentElement.dataset.side), undefined); await p.click('.sheet [aria-label=Appearance] >> text=System')
 await p.click('.sheet >> text=Add account'); await p.fill('#account-name', 'Second'); await p.click('text=Save account'); await p.waitForSelector('.rail-accounts >> text=Second'); await shot('rail')
// Without a calendar, planned entries stand on top of the transaction list
assert.equal(await p.locator('.rail >> text=Calendar').count(), 0); await p.click('.fab'); await p.fill('#amount', '300'); await p.fill('#payee', 'Phone plan'); await p.fill('#date', new Date(Date.now() + 86400000 * 3).toISOString().slice(0, 10)); await p.selectOption('#repeat', 'month'); await p.click('.sheet footer .primary'); await p.waitForSelector('.sheet', { state: 'detached' })
await p.click('.rail-main >> text=All transactions'); await p.click('.plans > button'); await p.waitForSelector('.planned >> text=Phone plan'); await shot('plans'); await p.click('.planned >> text=Phone plan'); assert.equal(await p.inputValue('#payee'), 'Phone plan'); await p.click('.sheet [aria-label="Delete"], .sheet >> text=/^Delete/'); await p.waitForSelector('.plans', { state: 'detached' }); await p.click('.rail-main >> text=Budget'); await p.click('.row .name >> text=Trip')
// Bars are plain
await p.click('.fab'); await p.fill('#amount', '9000'); await p.fill('#payee', 'Shop'); await p.click('#category'); await p.locator('.combo-list [role=option] button').nth(1).click(); await p.click('.sheet footer .primary'); await p.waitForSelector('.used'); assert.equal(await p.locator('.used').first().evaluate((e: any) => getComputedStyle(e).backgroundImage), 'none'); await shot('bars')
// Spending trends: the note names one part, a click opens the group, then a category, the title leads back
await p.click('.fab'); await p.fill('#amount', '3000'); await p.fill('#payee', 'Shop'); await p.click('#category'); await p.locator('.combo-list [role=option] button').nth(2).click(); await p.click('.sheet footer .primary'); await p.waitForSelector('.sheet', { state: 'detached' })
await p.click('.rail-main >> text=Reports'); await p.click('.reports .pick'); await p.click('.picker >> text="Spending trends"'); await p.waitForSelector('text=Average monthly spending'); assert.equal(await p.locator('.monthly, .shares').count(), 0)
// The chart takes its final size shortly after it appears
const bar = async (n: number) => { await p.waitForTimeout(250); const r = (await p.locator('.chart rect.part').nth(n).boundingBox())!; await p.mouse.move(r.x + r.width / 2, r.y + r.height * 0.6); return [r.x + r.width / 2, r.y + r.height * 0.6] as const }, note = () => p.innerText('.part-tip')
await bar(0); assert.match(await note(), /Daily\s+kr\.\s12.000\.00\s+100\.0% of total/); let at = await bar(0); await p.mouse.click(...at); await p.waitForSelector('.crumbs >> text=Daily'); assert.equal(await p.locator('.chart rect.part').count(), 2)
at = await bar(1); assert.match(await note(), /Food\s+kr\.\s9000\.00\s+75\.0% of total/); await shot('section'); await p.mouse.click(...at); await p.waitForSelector('.crumbs >> text=Food'); assert.equal(await p.locator('.chart rect.part').count(), 1); await shot('focus')
await p.click('.crumbs button >> text=Daily'); assert.equal(await p.locator('.chart rect.part').count(), 2); await p.click('.crumbs button >> text=Spending trends'); assert.equal(await p.locator('.crumbs').count(), 0)
// Every chart with bars names one part or the total, without a shade over the month and without a line between the totals
const lines = () => p.locator('.chart svg path').count(), circle = async () => { const r = (await p.locator('.chart svg circle').last().boundingBox())!; await p.mouse.move(r.x + r.width / 2, r.y + r.height / 2) }
for (const [name, total] of [['Cash flow', 'Net'], ['Income vs expense', '']]) {
  await p.click('.pick'); await p.click(`[role=option] >> text=${name}`); await p.waitForTimeout(250); assert.equal(await lines(), 0, name)
  // A bar that is the total itself has no circle
  if (total) { await circle(); assert.ok((await note()).startsWith(total), name); assert.equal(await p.locator('.tip').count(), 1) } else { assert.equal(await p.locator('.chart svg circle').count(), 0); assert.equal(await p.locator('.report .shares').count(), 0) } assert.equal(await p.locator('.chart .hot').count(), 0)
  const r = (await p.locator('.chart g > rect').last().boundingBox())!; await p.mouse.move(r.x + r.width * 0.2, r.y + r.height * 0.5); assert.match(await note(), /^(Inflow|Outflow|Surplus|Shortfall)\s/, name); assert.equal(await p.locator('.chart .lit').count(), 1); assert.doesNotMatch(await note(), /% of total/)
}
// Net worth has one centered bar per month without names and highlights, or a line
await p.click('.pick'); await p.click('[role=option] >> text=Net worth'); await p.waitForTimeout(250); const last = (await p.locator('.chart rect.part').last().boundingBox())!; assert.equal(await p.locator('.chart svg circle').count(), 0)
await p.mouse.move(last.x + last.width / 2, last.y + last.height / 2); assert.match(await note(), /^-?kr\.\s[\d\s.]+\w{3} \d{4}$/); assert.equal(await p.locator('.chart .lit').count(), 0); assert.equal(await p.locator('.legend').count(), 0)
await p.click('.views [aria-label=Line]'); assert.equal(await p.locator('.chart rect.part').count(), 0)
// Account balances consist of the chart only
await p.click('.pick'); await p.click('[role=option] >> text=Account balances'); await p.waitForSelector('.report h2 >> text=Account balances'); await p.waitForTimeout(150); assert.equal(await p.locator('.report-tables .report').count(), 0); assert.ok(await p.locator('.chart svg circle').count() > 0)
// Payees are listed once
await p.click('.pick'); await p.click('[role=option] >> text=By payee'); assert.equal(await p.locator('.hbars').count(), 0); assert.equal(await p.locator('.report').count(), 1); assert.ok(await p.locator('.report .shares li').count() > 0)
// A figure in a widget of more than one row shows its chart
await p.click('.rail-main >> text=Dashboard'); await p.click('[aria-label="Options for Net worth"] >> nth=0'); await p.click('.segments >> text=Figure'); const charts = await p.locator('.dash .chart').count(); await p.click('[aria-label="Increase height"]'); assert.equal(await p.locator('.dash .chart').count(), charts + 1); await p.keyboard.press('Escape'); await p.click('.rail-main >> text=Reports')
await p.click('.pick'); await p.click('[role=option] >> text=Spending trends'); assert.equal(await lines(), 0)
const inside = await p.locator('.report-title .segments button').evaluateAll((l: any[]) => l.every(e => e.scrollWidth <= e.clientWidth)); assert.ok(inside)
// All parts have their own colored tile, the runway ends with the present month
await p.click('.pick'); await p.click('.picker >> text=By category'); await p.click('.views [aria-label=Tiles]'); await p.waitForSelector('.tiles span'); assert.notEqual(await p.locator('.tiles span').first().evaluate((e: any) => getComputedStyle(e).backgroundColor), 'rgba(0, 0, 0, 0)'); await p.hover('.tiles span'); assert.match(await note(), /Daily\s+kr\.\s12.000\.00\s+100\.0% of total/)
await p.click('.pick'); await p.click('.picker >> text=Runway'); await p.waitForSelector('text=Not available yet')
// Account page: two actions in the title line, file import and export only in the account options
await p.click('.rail-accounts >> text=Main'); assert.deepEqual(await p.locator('.bar-tools button').allInnerTexts(), ['Account options', 'Reconcile']); assert.deepEqual(await p.locator('.toolbar button').allInnerTexts(), ['Select'])
await p.click('[aria-label="Account options"]'); assert.deepEqual(await p.locator('.sheet .card .name').allInnerTexts(), ['Import bank file', 'Export as CSV']); await p.click('.sheet >> text=Export as CSV'); await p.waitForSelector('.sheet h2 >> text=Export as CSV'); await a.close()
// The state of the sync is a sign without visible text and opens the sync settings
const state = p.locator('.rail-end .sync-line'); assert.equal(await state.getAttribute('aria-label'), 'Sync: Sync is off'); assert.ok((await state.locator('span').boundingBox())!.width <= 1); await state.click(); await p.waitForSelector('#repo'); await a.close()
await finish('Panel run')
