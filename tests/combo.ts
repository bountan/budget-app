// Fields with a list for category and payee, on phone and desktop width. Run after the build: node tests/combo.ts
import assert from 'node:assert/strict'
import { choose, device, finish, iso, edit } from './device.ts'

await Promise.all([false, true].map(async wide => {
  const a = await device(wide), p = a.p, n = wide ? 'w' : 'n', shot = (x: string) => p.screenshot({ path: `/tmp/s/combo-${n}-${x}.png` }), save = '.sheet footer .primary', list = '.combo-list [role=option]', focus = () => p.evaluate(() => document.activeElement?.id ?? ''), tab = (t: string) => (wide ? p.click(t === 'Accounts' ? '.rail-title' : `.rail-main >> text=${t}`) : a.tab(t)), gone = () => p.waitForSelector('.sheet', { state: 'detached' })
  await p.click('text=Start with an empty budget'); await tab('Accounts'); await p.click('main >> text=Add account'); await p.fill('#account-name', 'Main'); await p.fill('#account-start', '900.00'); await p.click('text=Save account')
  await tab('Budget'); await edit(p)
  for (const [g, l] of [['Living', ['Food', 'Rent', 'Other']], ['Free time', ['Café visits', 'Cinema', 'Fast food', 'Games', 'Music', 'Plants', 'Other']]] as [string, string[]][]) { await p.fill('[aria-label="Add group"]', g); await p.press('[aria-label="Add group"]', 'Enter'); for (const c of l) { await p.fill(`[aria-label="Add to ${g}"]`, c); await p.press(`[aria-label="Add to ${g}"]`, 'Enter') } }
  await a.close(); await p.click('.fab'); await p.fill('#amount', '12.00')
  // Without text the whole list is shown in groups
  await p.click('#category'); assert.deepEqual(await p.locator('.combo-group').allInnerTexts(), ['Living', 'Free time']); assert.equal(await p.locator(list).count(), 11); await shot('all')
  // Opening the list does not move the form
  const still = () => p.evaluate(() => document.querySelector('.page .body')!.scrollTop); if (!wide) assert.equal(await still(), 0)
  // With an open keyboard, simulated by a smaller visible area, the list ends above it
  if (!wide) {
    await p.evaluate(() => { const v = window.visualViewport!; Object.defineProperty(v, 'height', { configurable: true, get: () => 450 }); v.dispatchEvent(new Event('resize')) })
    const box = await p.locator('.combo-list').boundingBox(), field = await p.locator('#category').boundingBox(); assert.ok(box!.y + box!.height <= 400 && box!.height >= 132 && (field!.y + field!.height <= box!.y || box!.y + box!.height <= field!.y), JSON.stringify([box, field])); await shot('keyboard')
    await p.evaluate(() => { const v = window.visualViewport! as any; delete v.height; v.dispatchEvent(new Event('resize')) })
    await p.click('.page h2'); await p.waitForTimeout(350)
    // iOS also moves the page up and can scroll the form. Title, field and list still stay in the visible area.
    const keyboard = (top: number, height: number) => p.evaluate(([top, height]) => { const v = window.visualViewport! as any; if (height) { Object.defineProperty(v, 'height', { configurable: true, get: () => height }); Object.defineProperty(v, 'offsetTop', { configurable: true, get: () => top }) } else { delete v.height; delete v.offsetTop } v.dispatchEvent(new Event('resize')); v.dispatchEvent(new Event('scroll')) }, [top, height])
    // While the keyboard leaves in several steps the form already has its full size, and the button returns only afterwards
    const state = () => p.evaluate(() => { const v = document.querySelector('.page')!.getBoundingClientRect(); return [Math.round(v.height), getComputedStyle(document.querySelector('.page footer')!).display === 'none'] }), [size] = await state()
    await p.click('#category'); await keyboard(120, 450); assert.deepEqual(await state(), [450, true]); await p.waitForTimeout(450); await p.locator('.combo-list button').first().click(); await p.waitForTimeout(20); assert.notEqual(await focus(), 'category'); for (const h of [520, 640, 700]) { await keyboard(0, h); assert.deepEqual(await state(), [size, true]); await p.waitForTimeout(40) }
    await keyboard(0, 0); assert.deepEqual(await state(), [size, true]); await p.waitForTimeout(450); assert.deepEqual(await state(), [size, false])
    for (const id of ['payee', 'category', 'memo']) for (const top of [0, 120, 300]) {
      const rest = (await p.locator(`#${id}`).boundingBox())!.y; await p.click(`#${id}`); await keyboard(top, 450); await p.evaluate(() => { document.querySelector('.page .body')!.scrollTop = 9999 }); await p.waitForTimeout(750)
      const f = (await p.locator(`#${id}`).boundingBox())!, h = (await p.locator('.page h2').boundingBox())!, l = id === 'category' ? (await p.locator('.combo-list').boundingBox())! : f, room = top + 450 - 56
      assert.ok(h.y >= top && f.y >= h.y + h.height && f.y + f.height <= room && l.y >= h.y + h.height && l.y + l.height <= room && (l === f || l.y >= f.y + f.height || l.y + l.height <= f.y), JSON.stringify([id, top, h, f, l])); if (id !== 'memo') assert.ok(Math.abs(f.y - top - rest) < 1, `the form moved: ${JSON.stringify([id, top, rest, f.y])}`); if (top === 120) await shot(`keyboard-${id}`)
      await p.click('.page h2'); await keyboard(0, 0); await p.waitForTimeout(300)
      assert.deepEqual(await p.evaluate(() => { const s = document.querySelector('.page')!.getBoundingClientRect(); return [s.top, innerHeight - s.bottom, document.querySelector('.page .body')!.scrollTop] }).then(x => [x[0], x[1]]), [0, 0])
    }
    await p.click('#category')
  }
  // Typing filters without regard to accents, the best match comes first. Equal names carry their group.
  await p.fill('#category', 'cafe'); assert.deepEqual(await p.locator(`${list} span`).allInnerTexts(), ['Café visits']); await p.fill('#category', 'fo'); assert.deepEqual(await p.locator(`${list} span`).allInnerTexts(), ['Food', 'Fast food']); await shot('typed'); await p.fill('#category', 'other'); assert.deepEqual(await p.locator(`${list} small`).allInnerTexts(), ['Living', 'Free time'])
  // A tap leaves the field, which closes the keyboard of a phone
  await p.locator(`${list} button`).nth(1).click(); assert.equal(await p.inputValue('#category'), 'Other'); assert.equal(await p.locator('.combo-list').count(), 0); assert.notEqual(await focus(), 'category')
  // Unknown text is discarded, an emptied field removes the category
  await p.click('#category'); await p.fill('#category', 'zzz'); await p.waitForSelector('text=Nothing found'); await p.click('.sheet h2'); assert.equal(await p.inputValue('#category'), 'Other'); await p.click('#category'); await p.fill('#category', ''); await p.press('#category', 'Backspace'); await p.click('.sheet h2'); assert.equal(await p.inputValue('#category'), '')
  await choose(p, '#category', 'Fast food'); await p.click('#payee'); await p.fill('#payee', 'Corner shop'); await p.click(save); await gone()
  // A known payee brings its category, by tap and by keyboard
  await p.click('.fab'); await p.fill('#amount', '5.00'); await p.click('#payee'); await shot('payee'); await p.evaluate(() => document.addEventListener('click', e => { (window as any).kept = !e.defaultPrevented }, { once: true })); await p.locator(`${list} button`).filter({ hasText: 'Corner shop' }).click(); assert.equal(await p.evaluate(() => (window as any).kept), false, 'the label must not get the click'); assert.equal(await p.inputValue('#payee'), 'Corner shop'); assert.equal(await p.inputValue('#category'), 'Fast food'); assert.notEqual(await focus(), 'payee'); assert.equal(await p.locator('.combo-list').count(), 0); await p.click(save); await gone()
  // The Tab key takes the marked name on wide screens, where Enter takes it and saves (tests/board.ts). On phones Enter takes it.
  const take = wide ? 'Tab' : 'Enter'; await p.click('.fab'); await p.fill('#amount', '6.00'); await p.click('#payee'); await p.fill('#payee', 'corn'); await p.press('#payee', 'ArrowDown'); await p.press('#payee', take); assert.equal(await p.inputValue('#payee'), 'Corner shop'); assert.equal(await p.locator('.sheet').count(), 1)
  await p.focus('#category'); await p.fill('#category', 'cin'); await p.press('#category', take); assert.equal(await p.inputValue('#category'), 'Cinema'); await p.click(save); await gone()
  // A new payee stays possible, Escape closes only the list
  await p.click('.fab'); await p.fill('#amount', '7.00'); await p.click('#payee'); await p.press('#payee', 'Escape'); assert.equal(await p.locator('.combo-list').count(), 0); assert.equal(await p.locator('.sheet').count(), 1); await p.fill('#payee', 'Corner'); await p.press('#payee', 'Enter')
  // On phones Enter only ends the entry of the name, on wide screens it saves
  if (!wide) { await p.waitForTimeout(100); assert.equal(await p.locator('.sheet').count(), 1); assert.equal(await p.locator('.combo-list').count(), 0); assert.notEqual(await focus(), 'payee'); assert.equal(await p.inputValue('#payee'), 'Corner'); await shot('enter'); await p.click(save) }
  await gone()
  await tab('Transactions'); await p.waitForSelector('main >> text=/^Corner$/')
  // A planned entry in another currency shows the converted amount and nothing else
  await p.click('.fab'); await p.selectOption('#currency', 'CHF'); await p.fill('#amount', '10.00'); await p.fill('#date', iso(-20)); await p.selectOption('#repeat', 'month'); await p.waitForSelector('.rate-line >> text=80.00'); assert.match(await p.innerText('.rate-line'), /^kr\.\s80\.00$/); assert.equal(await p.locator('.sheet .hint').count(), 0); await p.waitForTimeout(300); await shot('plan')
  // The amount is in the budget currency, also for an account in another currency. The amount booked there is rounded first. An entry in the budget currency shows nothing.
  await p.click('.sheet [aria-label=Close]'); await tab('Accounts'); await p.click('main >> text=Add account'); await p.fill('#account-name', 'Swiss'); await p.selectOption('#account-currency', 'CHF'); await p.fill('#account-start', '100.00'); await p.click('text=Save account'); await p.click('.fab'); await p.selectOption('#account', { label: 'Swiss' }); await p.fill('#amount', '10.00'); await p.fill('#date', iso(-20))
  for (const [c, v] of [['CHF', ['kr. 80.00']], ['EUR', ['kr. 75.04']], ['DKK', []]] as [string, string[]][]) { await p.selectOption('#currency', c); await p.waitForTimeout(100); assert.deepEqual((await p.locator('.rate-line').allInnerTexts()).map((x: string) => x.replace(/\s/g, ' ')), v, c) }
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0); await a.c.close()
}))
await finish('List field run')
