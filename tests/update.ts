// A new version reaches an app that stays open, but not while something is being entered.
// Run after the build: node tests/update.ts [path to Chrome]
import assert from 'node:assert/strict'
import { device, finish, release } from './device.ts'

const a = await device(), p = a.p, resume = () => p.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')) }), marked = () => p.evaluate(() => (window as any).mark === 1)
await p.click('text=Start with an empty budget'); await p.waitForFunction(() => !!navigator.serviceWorker.controller); await p.evaluate(() => { (window as any).mark = 1 })
await p.waitForTimeout(700); assert.equal(await marked(), true, 'the first installation does not reload')
// The clock runs ahead, because checks have a minimum distance
await p.evaluate(() => { const now = Date.now; Date.now = () => now() + 60000 })
await a.tab('Settings'); await p.waitForSelector('text=Version of'); release.note = '\n// next'; await resume(); await p.waitForTimeout(2500); assert.equal(await marked(), true, 'an open dialog stays')
await a.close(); await resume(); await p.waitForFunction(() => (window as any).mark !== 1); await p.waitForSelector('.tabs'); assert.equal(await p.locator('text=Set up the budget').count(), 0)
await finish('New version run')
