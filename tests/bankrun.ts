// Bank connection in the built app with a simulated bank and the real job script.
// Run after the build: node tests/bankrun.ts [path to Chrome]
import assert from 'node:assert/strict'
import { bank, booked, runJob } from './bank.ts'
import { connect, device, finish, hub, iso, url } from './device.ts'

const api = bank(), a = await device(true), p = a.p, shot = (x: any, name: string) => x.screenshot({ path: `/tmp/s/b-${name}.png` })
const account = async (name: string, start: string) => { await p.click('main >> text=Add account'); await p.fill('#account-name', name); await p.fill('#account-start', start); await p.click('text=Save account') }
const settings = async (x: any) => { if (await x.isVisible('.rail-settings')) await x.click('.rail-settings'); else { await x.click('.tabs [aria-label=Menu]'); await x.click('.rail-settings') } await x.click('.sheet >> text="Bank connection"') }
await p.click('text=Start with an empty budget'); await p.click('.rail-title'); await account('Salary', '1000'); await account('Savings', '200')
await settings(p); await p.waitForSelector('text=Sync has to be connected first'); await a.close()
await p.click('.rail-settings'); await p.click('.sheet >> text="Sync"'); await p.fill('#repo', 'o/data'); await p.fill('#token', 'good'); await p.fill('#passphrase', 'a long test phrase'); await p.click('.sheet .primary'); await p.waitForSelector('text=Last exchange', { timeout: 20000 }); await a.close()
// Setup page and request
await settings(p); await p.waitForSelector('text=Copy job file'); await p.waitForSelector('a[href*="o/data"]'); assert.equal(await p.getAttribute('.sheet >> text=New file', 'href'), 'https://github.com/o/data/new/main?filename=.github/workflows/bank.yml'); await shot(p, 'setup')
await p.fill('#bank-name', 'Unknown'); await p.click('.sheet form .primary'); await p.waitForSelector('text=GitHub is requesting'); api.more = Array.from({ length: 90 }, (_, i) => `Sparekassen ${i}`); await runJob(hub, api); await p.waitForSelector('.note >> text=Unknown was not found', { timeout: 15000 }); await shot(p, 'unknown')
await p.fill('#bank-name', 'L\u00e5n&Spar'); await p.click('.sheet form .primary'); await p.waitForSelector('text=GitHub is requesting'); await shot(p, 'waiting')
api.accounts.one = [booked('r1', iso(3), '-99.50', 'Netto'), booked('r2', iso(1), '-20.00', 'Bus'), booked('r3', iso(0), '500.00', 'Refund')]; api.accounts.two = []
await runJob(hub, api); await p.waitForSelector('#bank-open', { timeout: 15000 }); assert.equal(await p.getAttribute('#bank-open', 'href'), 'https://bank.example/login'); await shot(p, 'login')
// A browser without the budget shows the code
const c = await device(); await c.p.goto(`${url}?state=${api.state}&code=code-1`); await c.p.waitForSelector('#return-code'); assert.equal(await c.p.innerText('#return-code'), `${api.state}.code-1`); assert.equal(c.p.url(), url); await shot(c.p, 'code'); await c.close()
// The connected browser passes it on by itself
await p.goto(`${url}?state=${api.state}&code=code-1`); await p.waitForSelector('text=GitHub is loading the accounts'); assert.equal(p.url(), url)
await runJob(hub, api); await p.waitForSelector('text=ends in 1111', { timeout: 15000 })
await p.selectOption('#assign-1111', { label: 'Salary' }); await p.fill('[aria-label="Import Salary from"]', iso(5)); await p.waitForSelector('.banner >> text=3 transactions to review', { timeout: 15000 }); await shot(p, 'accounts'); await a.close()
await p.click('.banner'); await p.waitForSelector('.tx >> text=Netto'); await shot(p, 'review')
await p.click('.rail-accounts >> text=Salary'); await p.click('text=Check balance'); assert.equal(await p.inputValue('#bank-balance'), '900.50'); await shot(p, 'check'); await a.close()
// Enter saves, a changed name applies to waiting and later entries
api.accounts.one.push(booked('r4', iso(2), '-12.00', 'CAFE Notanr 11'), booked('r5', iso(2), '-13.00', 'CAFE Notanr 12')); await runJob(hub, api); await p.waitForSelector('.banner >> text=5 transactions', { timeout: 15000 }); await p.click('.tx >> text=CAFE'); await p.fill('#amount', ''); await p.press('#amount', 'Enter'); await p.waitForSelector('text=Enter an amount'); await p.fill('#amount', '13'); await p.fill('#payee', 'Coffee'); await p.waitForSelector('text=Always use this name for "CAFE"'); await shot(p, 'rename'); await p.press('#memo', 'Enter'); await p.waitForSelector('text=applied to 1 waiting entry'); assert.equal(await p.locator('.tx >> text=Coffee').count(), 2)
api.accounts.one.push(booked('r6', iso(0), '-14.00', 'CAFE Notanr 13')); await runJob(hub, api); await p.waitForFunction(() => [...document.querySelectorAll('.payee')].filter(x => x.textContent === 'Coffee').length === 3, null, { timeout: 15000 })
// Selection with check boxes, Shift and Ctrl
await p.click('.tx .mark >> nth=0'); await p.click('.tx .mark >> nth=2', { modifiers: ['Shift'] }); await p.waitForSelector('text=3 selected'); await p.click('.tx-main >> nth=4'); await p.waitForSelector('text=4 selected'); await shot(p, 'select'); await p.click('[aria-label="End selection"]'); await p.click('.tx-main >> nth=1', { modifiers: ['Control'] }); await p.waitForSelector('text=1 selected'); await p.click('.bulk >> text=Payee'); await p.fill('#bulk-payee', 'Renamed'); await p.press('#bulk-payee', 'Enter'); await p.waitForSelector('text=1 transaction renamed')
// An entry typed after the import is recognized as a duplicate
await p.click('.fab'); await p.fill('#amount', '99.50'); await p.fill('#payee', 'Netto city'); await p.fill('#date', iso(4)); await p.press('#payee', 'Enter'); await p.click('text=1 possible duplicate'); await shot(p, 'double'); await p.click('.doubles >> text=Join'); await p.waitForSelector('text=No possible duplicates'); await a.close()
// Rules
await p.click('.rail-settings'); await p.click('.sheet >> text=Payee names and rules'); await p.waitForSelector('.rule >> text=CAFE'); await p.press('#rule-text', 'Enter'); await p.waitForSelector('text=Enter a text and a new name'); await p.fill('#rule-text', 'bus'); await p.fill('#rule-payee', 'Metro'); await p.waitForSelector('text=Also rename 1 existing'); await shot(p, 'rules'); await p.press('#rule-payee', 'Enter'); await p.waitForSelector('.rule >> text=Contains "bus"'); await a.close(); await p.waitForSelector('.tx >> text=Metro')
// A YNAB budget keeps the bank entries and the connection
const reg = `"Account","Date","Payee","Category Group","Category","Memo","Outflow","Inflow"\n"Everyday","${iso(4)}","Supermarket","Food","Groceries","","99.50","0"\n"Everyday","${iso(3)}","Metro ticket","Food","Travel","","20.00","0"\n"Everyday","${iso(40)}","Starting Balance","Inflow","Ready to Assign","","0","3000"\n`
await p.click('.rail-settings'); await p.click('.sheet >> text=Import from YNAB'); await p.setInputFiles('#ynab-files', { name: 'register.csv', mimeType: 'text/csv', buffer: Buffer.from(reg) }); await p.waitForSelector('text=2 equal entries will be joined'); await shot(p, 'ynab'); await p.check('#ynab-replace'); await p.click('text=Import budget'); await p.waitForSelector('text=2 bank entries were recognized'); await a.close(); await p.waitForTimeout(12000); await p.click('.rail >> text=Transactions'); if (await p.locator('.filters [aria-pressed=true]').count()) await p.click('.filters button'); assert.equal(await p.locator('.tx').count(), 7); assert.equal(await p.locator('.tx >> text=Supermarket').count(), 1)
// Second device: entries, page and expired approval
const b = await device(); await connect(b); await b.p.waitForSelector('.banner'); api.session = 'gone'; await runJob(hub, api); await b.p.waitForSelector('text=approval of the bank has expired', { timeout: 15000 }); await settings(b.p); await shot(b.p, 'expired')
await b.p.click('text=Disconnect the bank'); await b.p.click('.danger'); await b.p.waitForSelector('text=Copy job file'); await shot(b.p, 'setup-phone')
api.close(); await finish('Bank run')
