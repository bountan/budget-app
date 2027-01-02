// Hidden amounts on every page, on both widths. Run after the build: node tests/conceal.ts. WIDTH=phone or WIDTH=wide runs one of them.
import assert from 'node:assert/strict'
import { device, finish } from './device.ts'

const now = new Date(), month = (n: number) => new Date(Date.UTC(now.getFullYear(), now.getMonth() - n, 1)).toISOString().slice(0, 7), day = now.toISOString().slice(0, 10)
const at = '000000000000001-0000-test', rec = (k: string, id: string, f: object) => ({ k, id, f: Object.fromEntries(Object.entries(f).map(([x, v]) => [x, [v, at]])) })
const records: unknown[] = [rec('settings', 'main', { currency: 'DKK' }), rec('account', 'a', { name: 'Everyday account', currency: 'DKK', kind: 'cash', sort: 0 }), rec('account', 'e', { name: 'Travel card', currency: 'EUR', kind: 'cash', sort: 1 }), rec('account', 'l', { name: 'Loan', currency: 'DKK', kind: 'tracking', sort: 2 }), rec('group', 'g', { name: 'All', sort: 0 })]
;[['rent', 'Rent'], ['food', 'Groceries'], ['trip', 'Summer trip', { type: 'bydate', amount: 900000, currency: 'DKK', due: month(-4) }], ['cloth', 'Clothing']].forEach(([id, name, target], sort) => records.push(rec('category', id as string, { name, groupId: 'g', sort, target: target ?? null })))
let n = 0; const tx = (m: number, date: string, f: object) => records.push(rec('tx', `${month(m)}-${n++}`, { accountId: 'a', date, ...f }))
tx(13, `${month(13)}-01`, { amount: 9000000, payee: 'Opening balance', categoryId: 'income', starting: true }); tx(13, `${month(13)}-01`, { accountId: 'l', amount: -5000000, payee: 'Opening balance', categoryId: 'income', starting: true })
for (let m = 12; m > 0; m--) { tx(m, `${month(m)}-01`, { amount: -690000, payee: 'Harbor Housing', categoryId: 'rent' }); tx(m, `${month(m)}-09`, { amount: -123456, payee: 'Corner Market', categoryId: 'food' }); tx(m, `${month(m)}-25`, { amount: 1234567, payee: 'Employer', categoryId: 'income' }) }
tx(0, `${month(0)}-01`, { accountId: 'e', amount: -4567, payee: 'Coat Shop', categoryId: 'cloth' }); tx(0, day, { amount: -7777, payee: 'Cafe', categoryId: null }); records.push(rec('assign', `${month(0)}:rent`, { amount: 690000, currency: 'DKK' }), rec('assign', `${month(1)}:trip`, { amount: 60000, currency: 'DKK' }), rec('schedule', 'p1', { accountId: 'a', payee: 'Harbor Housing', amount: -690000, start: `${month(-1)}-01`, every: 'month', categoryId: 'rent' }))
const file = { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ app: 'budget', version: 1, records })) }

for (const wide of process.env.WIDTH ? [process.env.WIDTH === 'wide'] : [false, true]) {
  const a = await device(wide), p = a.p, shot = (x: string) => p.screenshot({ path: `/tmp/s/hide-${wide ? 'w' : 'p'}-${x}.png` }), eye = () => p.locator(wide ? '.sheet .conceal' : '.rail-end .conceal'), open = async (t: string) => { await p.waitForTimeout(80); if (wide) await p.click(t === 'Accounts' ? '.rail-title' : `.rail-main >> text=${t}`); else await a.tab(t); await p.waitForTimeout(350) }
  await p.click('text=Restore a backup file'); await p.setInputFiles('#backup-file', file); await p.click('text=Replace all current data'); await p.waitForSelector('text=Backup restored'); await p.locator('.sheet').waitFor({ state: 'detached' }).catch(() => a.close())
  // Text, field values, placeholders and labels without any amount. Fields with an amount must be covered.
  const AMOUNT = /(kr\.|SFr\.|EUR|DKK)\s*-?\d|\d[.,]\d\d(?!\d|%)|\b\d+(\.\d)?K\b/
  const clean = async (where: string) => {
    const found = await p.evaluate(() => { const out = [document.body.innerText, ...[...document.querySelectorAll('svg text')].map(e => e.textContent ?? '')]
      for (const e of document.querySelectorAll('*')) { for (const k of ['aria-label', 'title', 'placeholder', 'aria-valuetext']) { const v = e.getAttribute(k); if (v && !(e.closest('.amount') && k === 'placeholder')) out.push(v) } if (e instanceof HTMLInputElement && e.value && e.type !== 'date' && !(e.closest('.amount') && getComputedStyle(e).opacity === '0')) out.push(e.value) }
      return out.flatMap(x => x.split('\n')) })
    const bad = found.filter(x => AMOUNT.test(x)); assert.deepEqual(bad, [], `${where}: ${bad.slice(0, 5).join(' | ')}`)
  }
  await open('Budget'); assert.match(await p.innerText('.view'), /kr\.\s6900\.00/)
  if (wide) { assert.equal(await p.locator('.rail .conceal').count(), 0); await p.click('.rail-settings') } else await p.click('.tabs [aria-label=Menu]'); await eye().click(); await p.waitForTimeout(300); assert.equal(await eye().getAttribute('aria-pressed'), 'true'); await shot('menu'); if (wide) await a.close(); else await p.keyboard.press('Escape')
  await p.waitForTimeout(300); await clean('budget'); await shot('budget')
  await p.click('.ready-main'); await p.waitForTimeout(200); await clean('ready to budget'); await a.close()
  await p.click(wide ? '.row .name >> text=Summer trip' : '.row >> text=Summer trip'); await p.waitForTimeout(300); await clean('category'); await shot('category'); if (!wide) await a.close()
  // The amount is visible while it is edited
  const cell = p.locator('[aria-label="Budgeted for Clothing"]'); await cell.click(); await p.keyboard.type(wide ? '12' : '1200'); assert.match(await cell.inputValue(), wide ? /^12$/ : /^12\.00$/); await p.keyboard.press('Escape'); await p.waitForTimeout(150); await clean('budget after editing')
  await open('All transactions'); await clean('transactions'); await shot('transactions')
  await p.locator('.txs >> text=Corner Market').first().click(); await p.waitForTimeout(300); await p.evaluate(() => (document.activeElement as HTMLElement)?.blur()); await p.waitForTimeout(100); await clean('entry'); await shot('entry')
  await p.keyboard.press('Escape'); await p.waitForTimeout(200); await open('Accounts'); await clean('accounts'); await shot('accounts')
  await open(wide ? 'Dashboard' : 'Reports'); await clean('dashboard'); await shot('dashboard'); if (wide) await open('Reports')
  await p.click('.reports .pick >> nth=0'); const names = (await p.locator('.picker [role=option]').allInnerTexts()).map(x => x.trim()); await p.keyboard.press('Escape'); assert.ok(names.length > 8)
  for (const name of names) { await p.click('.reports .pick >> nth=0'); await p.click(`.picker [role=option] >> text="${name}"`); await p.waitForTimeout(250); if (name === 'Currency rates') continue; await clean(name); const c = await p.locator('.chart svg').count() ? await p.locator('.chart svg').first().boundingBox() : null; if (c) { await p.mouse.move(c.x + c.width * 0.6, c.y + c.height * 0.6); await p.waitForTimeout(60); await clean(`${name}, note`) } if (name === 'Net worth' || name === 'Spending trends' || name === 'Cash flow') await shot(name.replace(' ', '-')) }
  // The choice stays after a restart, and the sign in the settings shows the amounts again
  await p.reload(); await p.waitForSelector('.ready-main'); await clean('restart')
  if (wide) await p.click('.rail-settings'); else await a.tab('Settings'); await p.waitForTimeout(350); await shot('settings'); await p.click('.sheet .conceal'); await p.waitForTimeout(100); assert.equal(await p.locator('.sheet .conceal').getAttribute('aria-label'), 'Hide amounts'); await a.close(); assert.match(await p.innerText('.view'), /kr\.\s6900\.00/)
}
await finish('Hidden amount run')
