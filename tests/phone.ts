// Phone layout: attached bottom bar, amounts typed as cents, conversion line.
// Run after the build: node tests/phone.ts [path to Chrome]
import assert from 'node:assert/strict'
import { choose, device, finish, iso, edit, today } from './device.ts'

const a = await device(), p = a.p, box = async (q: string) => (await p.locator(q).boundingBox())!, amount = () => p.inputValue('#amount')
await p.click('text=Start with an empty budget'); await a.tab('Accounts'); await p.click('text=Add account'); await p.fill('#account-name', 'Main'); await p.click('text=Save account')
await a.tab('Budget'); await edit(p); await p.fill('[aria-label="Add group"]', 'Daily'); await p.press('[aria-label="Add group"]', 'Enter')
for (let i = 0; i < 20; i++) { await p.fill('[aria-label="Add to Daily"]', `Category ${i}`); await p.press('[aria-label="Add to Daily"]', 'Enter') }
await a.close()
// Only the view scrolls. The bar ends at the lower edge and the last row stays above the button.
await p.mouse.move(200, 400); await p.mouse.wheel(0, 9000); await p.waitForTimeout(300)
assert.ok(await p.evaluate(() => document.querySelector('.view')!.scrollTop) > 300); assert.equal(await p.evaluate(() => scrollY + document.documentElement.scrollHeight - innerHeight), 0)
const bar = await box('.tabs'), last = await box('.row >> nth=-1'), fab = await box('.fab')
assert.equal(bar.y + bar.height, 780); assert.ok(last.y + last.height <= fab.y, `${last.y + last.height} ${fab.y}`); await p.screenshot({ path: '/tmp/s/phone-bar.png' })
// The budgeted amounts have no field background, which would show in the dark appearance
assert.equal(await p.locator('.row > .cell').first().evaluate((e: any) => getComputedStyle(e).backgroundColor), 'rgba(0, 0, 0, 0)')
// The color scheme also covers the bottom bar. Its swatches fit in one line.
await a.tab('Settings'); await p.click('[aria-label="Color scheme"] [aria-label=Sage]'); // The bar has a pale tint with dark lines for every color, the button keeps the strong color
for (const name of ['Slate', 'Plum', 'Sage']) { await p.click(`[aria-label="Color scheme"] [aria-label=${name}]`); const [pale, strong, line] = await p.evaluate(() => [['.tabs', 'backgroundColor'], ['.fab', 'backgroundColor'], ['.tabs button', 'color']].map(([q, k]) => { const c = document.createElement('canvas').getContext('2d')!; c.fillStyle = (getComputedStyle(document.querySelector(q)!) as any)[k]; c.fillRect(0, 0, 1, 1); const d = c.getImageData(0, 0, 1, 1).data; return (d[0] + d[1] + d[2]) / 3 })); assert.ok(pale > 190 && strong < 120 && line < 90, JSON.stringify([name, pale, strong, line])) }
assert.equal(new Set(await p.locator('.swatches > *').evaluateAll((l: any[]) => l.map(e => Math.round(e.getBoundingClientRect().top + e.offsetHeight / 2)))).size, 1); await p.screenshot({ path: '/tmp/s/phone-scheme.png' })
await p.click('[aria-label="Color scheme"] [aria-label=Plain]'); await p.keyboard.press('Escape')
// The button for a new transaction fills the width and touches the bar. Columns share one edge within a group.
assert.deepEqual([fab.x, fab.width, fab.y + fab.height], [0, 390, bar.y]); assert.equal(new Set(await p.locator('.group').first().locator('.head .num:not(.wide):nth-child(2), .row .cell').evaluateAll((l: any[]) => l.map(e => Math.round(e.getBoundingClientRect().right)))).size, 1)
// In the category editor the handle stands last, and hide and delete need a tap on the dots first
await edit(p); const entry = p.locator('.edit-row', { hasText: '' }).nth(3), name = await entry.locator('input').inputValue(); assert.equal(await p.locator('.edit-row >> text=Hide').count(), 0); assert.equal(await entry.evaluate((e: any) => e.lastElementChild.className), 'handle')
await entry.locator('[aria-label^="Options"]').tap(); await p.screenshot({ path: '/tmp/s/phone-editor.png' }); await p.locator('.sheet h2').tap(); assert.equal(await p.locator('.edit-row >> text=Hide').count(), 0)
await entry.locator('[aria-label^="Options"]').tap(); await entry.locator('text=Hide').tap(); await entry.locator('text=Hidden').waitFor(); await a.close(); assert.equal(await p.locator('.budget .row', { hasText: new RegExp(`${name}$`, 'm') }).count(), 0)
await edit(p); await entry.locator('[aria-label^="Options"]').tap(); await entry.locator('text=Show').tap(); await a.close()
// With a height that iOS did not restore, bar and dialogs still end at the real lower edge
await p.evaluate(() => { document.documentElement.style.setProperty('--full', '848px'); document.documentElement.style.setProperty('--short', '68px') })
assert.equal((b => b.y + b.height)(await box('.tabs')), 848); await p.click('.fab'); assert.equal((b => b.y + b.height)(await box('.veil')), 848)
await p.evaluate(() => document.documentElement.removeAttribute('style'))
// Digits are cents, also after deleting and in the middle of an entry
await p.selectOption('#currency', 'DKK'); await p.click('#amount'); const seen: string[] = []; for (const k of ['3', '0', '0', 'Backspace', 'Backspace', 'Backspace', '3', '5', '8', '0']) { await p.keyboard.press(k); seen.push(await amount()) }
assert.deepEqual(seen, ['0.03', '0.30', '3.00', '0.30', '0.03', '', '0.03', '0.35', '3.58', '35.80'])
await p.selectOption('#currency', 'CHF'); assert.equal(await p.innerText('.rate-line'), 'kr.\u00a0286.40, 1 CHF = 8.0000 DKK'); assert.equal(await p.locator('text=bank may').count(), 0); await p.screenshot({ path: '/tmp/s/phone-amount.png' })
// The form fills the screen of an iPhone 12 and needs no scrolling there
await p.locator('#amount').blur(); await p.waitForSelector('.pad', { state: 'detached' }); await p.setViewportSize({ width: 390, height: 797 }); assert.deepEqual(await p.evaluate(() => { const s = document.querySelector('.sheet.page')!.getBoundingClientRect(), b = document.querySelector('.sheet .body')!; return [s.top, s.left, s.width, innerHeight - s.bottom, b.scrollHeight === b.clientHeight && b.lastElementChild!.getBoundingClientRect().bottom + 34 < document.querySelector('.sheet > footer')!.getBoundingClientRect().top] }), [0, 0, 390, 0, true]); assert.equal(await p.innerText('.sheet [aria-label=Close]'), 'Cancel'); await p.setViewportSize({ width: 390, height: 780 })
// The amount ends at the right side of its field, and a tap beside it starts the entry
assert.ok(await p.evaluate(() => { const b = document.querySelector('.amount.big')!, i = b.querySelector('input')!; return b.getBoundingClientRect().right - i.getBoundingClientRect().right < 3 && getComputedStyle(i).textAlign === 'right' && i.scrollWidth <= i.clientWidth + 1 }))
await p.locator('.amount.big').tap({ position: { x: 20, y: 20 } }); assert.equal(await p.evaluate(() => document.activeElement!.id), 'amount')
// The currency label never reaches into the amount
for (const c of ['DKK', 'CHF', 'EUR', 'SEK', 'NOK', 'CAD', 'USD']) { await p.selectOption('#currency', c); assert.ok(await p.evaluate(() => { const i = document.querySelector('.amount.big i')!, r = document.createRange(); r.selectNodeContents(i); return r.getBoundingClientRect().right + 4 <= i.nextElementSibling!.getBoundingClientRect().left }), c) }
await p.selectOption('#currency', 'CHF')
// The booked amount can be corrected, and the line then shows its rate
await p.click('.rate-line'); await p.fill('#booked', '290.00'); await p.fill('#payee', 'Shop'); await p.click('.sheet footer .primary'); await a.tab('Transactions'); await p.click('.tx >> text=Shop'); assert.equal(await p.innerText('.rate-line'), 'kr.\u00a0290.00, 1 CHF = 8.1006 DKK'); await a.close()
// Keypad of the budget: cents, factors as typed
await a.tab('Budget'); assert.equal(await p.evaluate(() => document.querySelector('.view')!.scrollTop), 0)
await p.click('.row .name >> text=Category 0'); await p.click('.sheet .link'); for (const k of ['3', '0', '0', 'Multiply', '1', '.', '5']) await p.click(`.keypad [aria-label="${k}"]`); assert.match(await p.innerText('.entry b'), /4\.50/); await p.screenshot({ path: '/tmp/s/phone-keypad.png' })
await a.close()
// A tap on the budgeted amount edits it in the row. A tap elsewhere saves, and an entry without digits changes nothing.
const cell = p.locator('[aria-label="Budgeted for Category 0"]'), plainText = async () => (await cell.inputValue()).replaceAll('\u00a0', ' ')
await cell.tap(); assert.equal(await p.locator('.sheet').count(), 0); await p.keyboard.type('12345'); assert.equal(await cell.inputValue(), '123.45'); await p.screenshot({ path: '/tmp/s/phone-cell.png' }); await p.locator('[aria-label="Previous month"]').tap(); await p.waitForTimeout(100); assert.equal(await plainText(), 'kr. 0.00'); await p.locator('[aria-label="Next month"]').tap()
assert.equal(await plainText(), 'kr. 123.45'); await cell.tap(); assert.equal(await cell.inputValue(), ''); await cell.blur(); assert.equal(await plainText(), 'kr. 123.45')
await cell.tap(); await p.keyboard.type('0'); await cell.blur(); assert.equal(await plainText(), 'kr. 0.00'); assert.ok(await cell.evaluate((e: any) => parseFloat(getComputedStyle(e).fontSize) >= 16 && e.scrollWidth <= e.clientWidth + 1))
// Tags of a memo that arrives with an import
await a.tab('Accounts'); await p.click('main >> .card >> text=Main'); await p.click('text=Import bank file')
await p.setInputFiles('#bank-file', { name: 'bank.csv', mimeType: 'text/csv', buffer: Buffer.from(`Date;Payee;Memo;Amount\n${iso(1)};Cinema;Film #lake | Row 4;-90.00\n`) }); await p.click('text=/^Import 1/')
await a.tab('Transactions'); await p.waitForSelector('.tx:has-text("Cinema") .tag >> text=#lake'); assert.match(await p.innerText('.tx:has-text("Cinema") .memo'), /Film \| Row 4/)
// A long press selects no text, and gliding moves the note from part to part without a tap
for (const [i, v] of [['1', '50.00'], ['2', '80.00']]) { await p.click('.fab'); await p.selectOption('#currency', 'DKK'); await p.fill('#amount', v); await p.fill('#payee', 'Glide'); await choose(p, '#category', `Category ${i}`); await p.click('.sheet footer .primary'); await p.waitForSelector('.sheet', { state: 'detached' }) }
const touch = await a.c.newCDPSession(p), send = (type: string, x?: number, y?: number) => touch.send('Input.dispatchTouchEvent', { type: type as any, touchPoints: x === undefined ? [] : [{ x, y: y! }] })
await a.tab('Reports'); await p.click('.pick >> nth=0'); await p.click('[role=option] >> text=By category'); await p.click('.segments >> text=Categories'); await p.waitForSelector('.shares-chart svg'); await p.locator('.shares-chart').scrollIntoViewIfNeeded()
const c = await box('.shares-chart'), mx = c.x + c.width / 2, my = c.y + c.height / 2, note = () => p.innerText('.tip'), top = () => p.evaluate(() => document.querySelector('.view')!.scrollTop), before = await top()
await send('touchStart', mx + 45, my); await p.waitForTimeout(400); const first = await note(); await send('touchMove', mx + 20, my + 6); await send('touchMove', mx - 45, my + 12); await p.waitForTimeout(100); const second = await note(); await send('touchEnd'); await p.waitForTimeout(100)
assert.notEqual(first, second); assert.equal(await note(), second); assert.equal(await top(), before); assert.equal(await p.evaluate(() => String(getSelection())), ''); await p.screenshot({ path: '/tmp/s/phone-glide.png' })
assert.equal(await p.evaluate(() => getComputedStyle(document.querySelector('.report')!).userSelect), 'none')
// A vertical movement still scrolls
const at = Math.min(my, 600); await send('touchStart', mx, at); for (let i = 1; i < 12; i++) { await send('touchMove', mx, at - i * 14); await p.waitForTimeout(16) } await send('touchEnd'); await p.waitForTimeout(300); assert.ok(await top() > before, `${await top()} ${before}`)
// FX notes of existing entries are read on request, and the action can be undone
await p.click('.tabs [aria-label="All transactions"]'); await p.click('.fab'); await p.selectOption('#currency', 'DKK'); await p.fill('#amount', '96.00'); await p.fill('#payee', 'Locker'); await p.fill('#memo', 'key | FX[-12.00CHF>-96.00DKK#261204]'); await choose(p, '#category', 'Category 1'); await p.click('.sheet footer .primary'); await p.waitForSelector('.sheet', { state: 'detached' })
await a.tab('Settings'); await p.locator('#fx-notes').scrollIntoViewIfNeeded(); await p.screenshot({ path: '/tmp/s/phone-fx.png' }); await p.click('#fx-notes'); await p.waitForSelector('#fx-notes', { state: 'detached' }); await a.close()
const locker = '.tx:has-text("Locker")'; assert.match(await p.innerText(locker), /-SFr\.\s12\.00[\s\S]*key\s*-kr\.\s96\.00/); assert.doesNotMatch(await p.innerText(locker), /FX/); await p.screenshot({ path: '/tmp/s/phone-list.png' })
await p.click('.toast >> text=Undo'); assert.match(await p.innerText(locker), /FX\[/)
// An entry in an account of another currency also shows its amount in the budget currency, in the list and in the form
await a.tab('Accounts'); await p.click('text=Add account'); await p.fill('#account-name', 'Abroad'); await p.selectOption('#account-currency', 'CAD'); await p.click('text=Save account'); await p.waitForSelector('.sheet', { state: 'detached' }); await a.tab('Transactions')
for (const [c, v, name] of [['CHF', '40.00', 'Village'], ['CAD', '12.50', 'Maple']]) { await p.click('.fab'); await p.selectOption('#account', { label: 'Abroad (CAD)' }); await p.selectOption('#currency', c); await p.fill('#amount', v); await p.fill('#payee', name); await choose(p, '#category', 'Category 1'); if (c === 'CHF') assert.deepEqual(await p.locator('.rate-line').allInnerTexts(), ['CAD\u00a064.00, 1 CHF = 1.6000 CAD', 'kr.\u00a0320.00, 1 CHF = 8.0000 DKK']); await p.click('.sheet footer .primary'); await p.waitForSelector('.sheet', { state: 'detached' }) }
const row = (n: string) => p.locator('.tx', { hasText: n }).first(), words = async (n: string, s: string) => (await row(n).locator(s).allInnerTexts()).join().replaceAll('\u00a0', ' ')
assert.deepEqual([await words('Village', '.others small:not(.below)'), await words('Village', '.booked'), await words('Village', '.below')], ['', '-SFr. 40.00', '-kr. 320.00'])
assert.deepEqual([await words('Maple', '.others small:not(.below)'), await words('Maple', '.booked'), await words('Maple', '.below')], ['', '-CAD 12.50', '-kr. 62.50']); assert.equal(await words('Shop', '.below'), '-kr. 290.00')
// Category, account and memo follow each other from the left, and every amount ends at the same edge
const place = (n: string, s: string) => row(n).locator(s).evaluate(e => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right)] })
assert.ok((await place('Village', '.chip'))[1] <= (await place('Village', '.acc'))[0]); assert.equal((await place('Village', '.booked'))[1], (await place('Village', '.below'))[1]); assert.equal((await place('Maple', '.booked'))[1], (await place('Shop', '.others'))[1])
// Within the account the amount in its own currency stays
await a.tab('Accounts'); await p.click('main >> text=Abroad'); await p.waitForSelector('.tx >> text=Village'); assert.deepEqual([await words('Village', '.others small:not(.below)'), await words('Village', '.booked'), await words('Village', '.below')], ['-SFr. 40.00', '-CAD 64.00', '-kr. 320.00'])
// An existing entry can be repeated. Only later dates are planned, and the entry then shows its plan.
await a.tab('Transactions'); const entries = await p.locator('.tx').count(); await p.click('.tx >> text=Shop'); assert.equal(await p.inputValue('#repeat'), ''); await p.setViewportSize({ width: 390, height: 797 }); await p.selectOption('#repeat', 'month'); await p.waitForTimeout(300); await p.screenshot({ path: '/tmp/s/phone-repeat.png' })
assert.ok(await p.evaluate(() => { const b = document.querySelector('.sheet .body')!; return b.lastElementChild!.getBoundingClientRect().bottom + 34 < document.querySelector('.sheet > footer')!.getBoundingClientRect().top })); await p.setViewportSize({ width: 390, height: 780 }); await p.click('.sheet footer .primary'); await p.waitForSelector('text=Saved. The next entry is planned for'); assert.equal(await p.locator('.tx').count(), entries)
await p.click('.tx >> text=Shop'); assert.equal(await p.inputValue('#repeat'), 'month'); assert.ok(await p.isDisabled('#repeat')); await p.click('.sheet footer .primary'); await p.waitForSelector('.sheet', { state: 'detached' }); await p.click('.plans > button'); assert.equal(await p.locator('.planned >> text=Shop').count(), 1); await p.screenshot({ path: '/tmp/s/phone-plans.png' })
await p.click('.planned >> text=Shop'); await p.waitForSelector('text=Delete planned transaction'); await p.click('.sheet >> text=Cancel'); await p.waitForSelector('.sheet', { state: 'detached' }); await p.click('.plans > button'); assert.equal(await p.locator('.planned').count(), 0)
// The note of a tile closes with a tap outside, and the bar view consists of the detailed list only
await a.tab('Reports'); await p.waitForTimeout(200); if (!await p.locator('.views').count()) { await p.click('.pick >> nth=0'); await p.click('[role=option] >> text=By category') }
await p.click('.views [aria-label=Tiles]'); await p.locator('.tiles [data-part]').first().tap(); await p.waitForSelector('.tip'); await p.screenshot({ path: '/tmp/s/phone-tiles.png' }); await p.locator('.report-title h2').tap(); assert.equal(await p.locator('.tip').count(), 0)
await p.click('.views [aria-label=Bars]'); assert.equal(await p.locator('.hbars').count(), 0); assert.ok(await p.locator('.report .shares li').count() > 1); await p.screenshot({ path: '/tmp/s/phone-bars.png' }); await a.tab('Transactions')
// The budget page has one quiet button. A planned payment makes its category yellow until it is covered.
const due = new Date(today.getFullYear(), today.getMonth() + 2, 0, 12).toISOString().slice(0, 10)
await p.click('.fab'); await p.selectOption('#account', { label: 'Main (DKK)' }); await p.selectOption('#currency', 'DKK'); await p.fill('#amount', '5000.00'); await p.fill('#payee', 'Lease'); await choose(p, '#category', 'Category 2'); await p.fill('#date', due); await p.click('.sheet footer .primary'); await p.waitForSelector('text=Transaction planned')
await a.tab('Budget'); assert.equal(await p.locator('.budget .toolbar, .budget .goal, .banner, .ready-main .icon').count(), 0); await p.click('[aria-label="Next month"]'); const lease = p.locator('.budget .row', { hasText: 'Category 2' }).first()
await lease.locator('.pill.yellow').waitFor(); assert.match(await lease.innerText(), /kr\.\s5000\.00 needed, all for planned payments/); await p.screenshot({ path: '/tmp/s/phone-budget.png' })
await p.click('.more > button'); await p.waitForSelector('.more-menu'); await p.screenshot({ path: '/tmp/s/phone-budget-menu.png' }); await p.click('.more-menu >> text=Needs money'); assert.ok(await lease.isVisible()); await p.screenshot({ path: '/tmp/s/phone-budget-filter.png' }); await p.click('.active-filter'); assert.equal(await p.locator('.active-filter').count(), 0)
await p.click('.more > button'); await p.locator('.budget .head').first().locator('.num').first().click({ force: true }); assert.equal(await p.locator('.more-menu').count(), 0)
await lease.locator('.name').click(); await p.waitForSelector('.sheet .mini >> text=Lease'); await p.screenshot({ path: '/tmp/s/phone-planned.png' }); await a.close()
await p.click('.more > button'); await p.click('text=Adjust budget'); await p.waitForSelector('.sheet .auto'); await p.screenshot({ path: '/tmp/s/phone-adjust.png' }); await a.close(); await a.tab('Transactions')
// Amounts are typed with the keys of the app, which also add and subtract. Done saves and closes the keys.
await a.tab('Budget'); const field = p.locator('.budget .row .cell').nth(9), keys = async (...l: string[]) => { for (const k of l) await (k === 'Done' ? p.locator('.pad .done') : p.locator(`.pad [aria-label="${k}"]`)).tap(); if (l.includes('Done')) await p.waitForSelector('.pad', { state: 'detached' }) }, budgeted = async () => (await field.inputValue()).replace(/\s/g, ' ')
await field.tap(); await p.waitForSelector('.pad'); assert.equal((await p.locator('.pad button').allInnerTexts()).join(' ').replace(/\s+/g, ' ').trim(), '7 8 9 + 4 5 6 \u2212 1 2 3 Done 0'); await keys('4', '5', '0', '0', '7'); assert.equal(await budgeted(), '450.07'); await keys('Delete digit'); assert.equal(await budgeted(), '45.00'); await keys('Plus', '5', '0', '0'); assert.equal(await budgeted(), '45.00+5.00'); await p.waitForTimeout(450)
assert.ok(await field.evaluate((e: any) => e.closest('.row').getBoundingClientRect().bottom < document.querySelector('.pad')!.getBoundingClientRect().top)); await p.screenshot({ path: '/tmp/s/phone-pad.png' })
await keys('Done'); assert.equal(await p.locator('.pad').count(), 0); assert.equal(await budgeted(), 'kr. 50.00'); assert.ok(await p.isVisible('.budget'))
// A sign at the start continues the present amount, and one without a number after it changes nothing
await field.tap(); await keys('Minus', '1', '0', '0', '0', 'Done'); assert.equal(await budgeted(), 'kr. 40.00'); await field.tap(); await keys('Plus', 'Minus', 'Done'); assert.equal(await budgeted(), 'kr. 40.00')
await field.tap(); await keys('0', 'Done'); assert.equal(await budgeted(), 'kr. 0.00'); await field.tap(); await p.locator('.budget .head b').first().tap(); await p.waitForSelector('.pad', { state: 'detached' })
await p.click('.fab'); await p.tap('#amount'); await keys('1', '2', '3', '4', 'Plus', '1', '0', '0'); assert.equal(await p.inputValue('#amount'), '12.34+1.00'); await p.waitForTimeout(450); assert.ok(await p.evaluate(() => document.querySelector('.sheet footer')!.getBoundingClientRect().bottom <= document.querySelector('.pad')!.getBoundingClientRect().top + 1)); await p.screenshot({ path: '/tmp/s/phone-pad-form.png' })
await keys('Done'); assert.equal(await p.inputValue('#amount'), '13.34'); assert.equal(await p.locator('.sheet').count(), 1); assert.equal(await p.locator('.pad').count(), 0); await p.tap('#payee'); assert.equal(await p.locator('.pad').count(), 0); await p.click('.sheet >> text=Cancel')
// A slow press on a button reaches it although the keypad closes
await a.tab('Accounts'); await p.click('main >> text=Add account'); await p.fill('#account-name', 'Slow press'); await p.fill('#account-start', '1.00'); await p.locator('text=Save account').scrollIntoViewIfNeeded(); const press = (await p.locator('text=Save account').boundingBox())!; await p.mouse.move(press.x + 20, press.y + 10); await p.mouse.down(); await p.waitForTimeout(300); await p.mouse.up(); await p.waitForSelector('#account-name', { state: 'detached' }); await p.waitForSelector('.pad', { state: 'detached' })
// The menu has an entry for accounts, the state of the sync is a dot, and the bank connection is found in the settings
await p.click('.tabs [aria-label=Menu]'); await p.waitForTimeout(300); assert.deepEqual(await p.locator('.rail-main button').allInnerTexts().then((l: string[]) => l.map(x => x.split('\n')[0])), ['Budget', 'All transactions', 'Overview', 'Reports', 'Accounts', 'Settings']); assert.equal(await p.locator('.rail .find').count(), 0); assert.equal(await p.locator('.rail-accounts').count(), 0)
assert.ok(await p.evaluate(() => { const y = (q: string) => { const r = document.querySelector(q)!.getBoundingClientRect(); return (r.top + r.bottom) / 2 }, b = [...document.querySelectorAll('.rail-main button')].map(e => e.getBoundingClientRect().top), n = b.length; return y('.sync-line') > y('.rail-settings') && b[n - 1] - b[n - 2] > b[n - 2] - b[n - 3] })); await p.screenshot({ path: '/tmp/s/phone-menu.png' })
await p.evaluate(() => { const e = document.querySelector('.sync-line')!; e.className = 'sync-line ok'; e.querySelector('span')!.textContent = 'All changes synced' }); await p.screenshot({ path: '/tmp/s/phone-menu-ok.png' })
await p.click('.rail-settings'); await p.click('.sheet >> text="Bank connection"'); await p.waitForSelector('.sheet h2 >> text=Bank connection'); await a.close(); await a.tab('Accounts'); await p.waitForSelector('main h1 >> text=Accounts'); await a.tab('Transactions')
// A widget can cover all months since the first entry
await p.click('.fab'); await p.selectOption('#account', { label: 'Main (DKK)' }); await p.selectOption('#currency', 'DKK'); await p.fill('#amount', '20.00'); await p.fill('#payee', 'Early'); await choose(p, '#category', 'Category 1'); await p.fill('#date', iso(1000)); await p.click('.sheet footer .primary'); await p.waitForSelector('.sheet', { state: 'detached' })
await a.tab('Overview'); await p.click('.overview-head >> text=Edit'); const bars = p.locator('.widget', { hasText: 'Spending trends' }); await bars.locator('header .icon-button').first().click(); const period = p.locator('.sheet .segments[aria-label="Period"]'), columns = () => bars.locator('svg g > line.tick[y1]').evaluateAll(l => l.filter(e => e.getAttribute('x1') === e.getAttribute('x2')).length)
assert.equal(await columns(), 12); await period.locator('text=All').click(); await p.waitForTimeout(200); assert.ok(await columns() >= 33, String(await columns())); assert.equal(await period.locator('[aria-pressed=true]').innerText(), 'All')
assert.ok(await period.evaluate(e => [...e.children].every(b => b.scrollWidth <= b.clientWidth && b.getBoundingClientRect().height < 40))); await p.screenshot({ path: '/tmp/s/w-sheet.png' })
await a.close(); await bars.scrollIntoViewIfNeeded(); await p.waitForTimeout(300); await p.screenshot({ path: '/tmp/s/w-all.png' }); await p.reload(); await a.tab('Overview'); await bars.locator('line.tick').first().waitFor({ state: 'attached' }); assert.ok(await columns() >= 33)
await finish('Phone run')
