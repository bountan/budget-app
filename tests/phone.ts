// Phone layout: attached bottom bar, amounts typed as cents, conversion line.
// Run after the build: node tests/phone.ts [path to Chrome]
import assert from 'node:assert/strict'
import { device, finish } from './device.ts'

const a = await device(), p = a.p, box = async (q: string) => (await p.locator(q).boundingBox())!, amount = () => p.inputValue('#amount')
await p.click('text=Start with an empty budget'); await a.tab('Accounts'); await p.click('text=Add account'); await p.fill('#account-name', 'Main'); await p.click('text=Save account')
await a.tab('Budget'); await p.click('.toolbar >> text=Edit'); await p.fill('[aria-label="Add group"]', 'Daily'); await p.press('[aria-label="Add group"]', 'Enter')
for (let i = 0; i < 20; i++) { await p.fill('[aria-label="Add to Daily"]', `Category ${i}`); await p.press('[aria-label="Add to Daily"]', 'Enter') }
await a.close()
// Only the view scrolls. The bar ends at the lower edge and the last row stays above the button.
await p.mouse.move(200, 400); await p.mouse.wheel(0, 9000); await p.waitForTimeout(300)
assert.ok(await p.evaluate(() => document.querySelector('.view')!.scrollTop) > 300); assert.equal(await p.evaluate(() => scrollY + document.documentElement.scrollHeight - innerHeight), 0)
const bar = await box('.tabs'), last = await box('.row >> nth=-1'), fab = await box('.fab')
assert.equal(bar.y + bar.height, 780); assert.ok(last.y + last.height <= fab.y, `${last.y + last.height} ${fab.y}`); await p.screenshot({ path: '/tmp/s/phone-bar.png' })
// With a height that iOS did not restore, bar and dialogs still end at the real lower edge
await p.evaluate(() => { document.documentElement.style.setProperty('--full', '848px'); document.documentElement.style.setProperty('--short', '68px') })
assert.equal((b => b.y + b.height)(await box('.tabs')), 848); await p.click('.fab'); assert.equal((b => b.y + b.height)(await box('.veil')), 848)
await p.evaluate(() => document.documentElement.removeAttribute('style'))
// Digits are cents, also after deleting and in the middle of an entry
await p.selectOption('#currency', 'DKK'); await p.click('#amount'); const seen: string[] = []; for (const k of ['3', '0', '0', 'Backspace', 'Backspace', 'Backspace', '3', '5', '8', '0']) { await p.keyboard.press(k); seen.push(await amount()) }
assert.deepEqual(seen, ['0.03', '0.30', '3.00', '0.30', '0.03', '', '0.03', '0.35', '3.58', '35.80'])
await p.selectOption('#currency', 'CHF'); assert.equal(await p.innerText('.rate-line'), 'kr.\u00a0286.40, 1 CHF = 8.0000 DKK'); assert.equal(await p.locator('text=bank may').count(), 0); await p.screenshot({ path: '/tmp/s/phone-amount.png' })
// The booked amount can be corrected, and the line then shows its rate
await p.click('.rate-line'); await p.fill('#booked', '290.00'); await p.fill('#payee', 'Shop'); await p.click('.sheet footer .primary'); await a.tab('Transactions'); await p.click('.tx >> text=Shop'); assert.equal(await p.innerText('.rate-line'), 'kr.\u00a0290.00, 1 CHF = 8.1006 DKK'); await a.close()
// Keypad of the budget: cents, factors as typed
await a.tab('Budget'); assert.equal(await p.evaluate(() => document.querySelector('.view')!.scrollTop), 0)
await p.click('[aria-label="Budgeted for Category 0"]'); for (const k of ['3', '0', '0', 'Multiply', '1', '.', '5']) await p.click(`.keypad [aria-label="${k}"]`); assert.match(await p.innerText('.entry b'), /4\.50/); await p.screenshot({ path: '/tmp/s/phone-keypad.png' })
await finish('Phone run')
