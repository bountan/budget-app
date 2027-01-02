// Daily ECB reference rates from the Frankfurter API, kept on the device for offline use.
import { addDays, today } from '../core/dates'
import { CURRENCIES } from '../core/money'
import { live } from '../core/types'
import type { IDBPDatabase } from 'idb'
import type { RateSeries } from '../core/fx'
import type { Backend, Schema } from './backend'

const URL_BASE = 'https://api.frankfurter.dev/v2/rates'

export async function fetchRates(currencies: string[], from: string, to: string, get: typeof fetch = (...a) => fetch(...a), group?: 'week') {
  // The service allows browsers to keep answers for a day, which would hide the rate published in the afternoon
  const res = await get(`${URL_BASE}?${new URLSearchParams({ base: 'EUR', quotes: currencies.join(','), from, to, providers: 'ECB', ...(group ? { group } : {}) })}`, { cache: 'no-store' })
  if (!res.ok) throw new Error(`Exchange rate service answered with status ${res.status}.`)
  const rows: unknown = await res.json(), out: Record<string, Record<string, number>> = {}
  if (!Array.isArray(rows)) throw new Error('Exchange rate service sent an unexpected answer.')
  for (const r of rows) if (typeof r?.quote === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.date) && r.rate > 0 && (r.base ?? 'EUR') === 'EUR') (out[r.quote] ??= {})[r.date] = Number(r.rate)
  return out
}

export const allRates = async (db: IDBPDatabase<Schema>): Promise<RateSeries> => Object.fromEntries((await db.getAll('rates')).map(r => [r.currency, r.days]))
export const isRates = (x: any): x is RateSeries => !!x && typeof x === 'object' && !Array.isArray(x) && Object.entries(x).every(([c, s]) => /^[A-Z]{3}$/.test(c) && !!s && typeof s === 'object' && Object.entries(s).every(([d, r]) => /^\d{4}-\d{2}-\d{2}$/.test(d) && typeof r === 'number' && r > 0))
// Adds rates from a backup or another device. Days that are stored already keep their rate. Returns whether something was added.
export async function keepRates(db: IDBPDatabase<Schema>, series: RateSeries): Promise<boolean> {
  const t = db.transaction('rates', 'readwrite')
  let added = false
  for (const [currency, days] of Object.entries(series)) {
    const list = Object.keys(days).sort(), old = await t.store.get(currency)
    if (!list.length || (old && list.every(d => d in old.days))) continue
    // With a gap between both periods, only the later one counts as complete, so the gap is loaded when a rate from before is needed
    const from = list[0], own = old ? Object.keys(old.days).sort().at(-1)! : '', near = !old || (from <= addDays(own, 10) && old.from <= addDays(list.at(-1)!, 10))
    await t.store.put({ currency, from: !old ? from : near === (from < old.from) ? from : old.from, checked: old?.checked ?? new Date(0).toISOString(), days: { ...days, ...old?.days } }, currency)
    added = true
  }
  await t.done
  return added
}

// Loads what is missing: older days when older transactions exist, and new days at most once per hour
export async function updateRates(b: Backend, extra: string[] = [], force = false, get: typeof fetch = (...a) => fetch(...a), since = '') {
  const d = b.store.data, used = new Set([d.settings.get('main')?.currency ?? 'DKK', ...extra])
  let first = since || today()
  for (const a of live(d.account)) used.add(a.currency)
  for (const t of live(d.tx)) { if (t.date < first) first = t.date; if (t.origCurrency && t.origCurrency in CURRENCIES) used.add(t.origCurrency) }
  for (const x of live(d.schedule)) if (x.currency && x.currency in CURRENCIES) used.add(x.currency)
  for (const a of live(d.assign)) { used.add(a.currency); const m = `${a.id.slice(0, 7)}-01`; if (m < first) first = m }
  for (const c of live(d.category)) if (c.target) used.add(c.target.currency)
  used.delete('EUR')
  // A budget in one single currency needs no rates
  const all = new Set([...used, ...live(d.account).filter(a => a.currency === 'EUR').map(() => 'EUR')])
  if (all.size < 2 && !extra.length && d.settings.get('main')?.currency !== 'EUR') return
  // The margin covers weekends and holidays before the first day
  const start = addDays(first, -10), end = today(), now = new Date().toISOString(), jobs = new Map<string, string[]>()
  for (const c of used) {
    const s = await b.shared.get('rates', c), latest = s && Object.keys(s.days).sort().at(-1)
    if (!s || start < s.from) jobs.set(start, [...(jobs.get(start) ?? []), c])
    else if (force || Date.now() - Date.parse(s.checked) > 3600000) { const f = latest ? addDays(latest, -7) : start; jobs.set(f, [...(jobs.get(f) ?? []), c]) }
  }
  if (!jobs.size) return
  for (const [from, list] of jobs) {
    const got = await fetchRates(list, from, end, get)
    for (const c of list) {
      // One transaction, because rates can arrive from another device at the same time
      const t = b.shared.transaction('rates', 'readwrite'), old = await t.store.get(c), days = { ...old?.days, ...got[c] }
      if (Object.keys(days).length) await t.store.put({ currency: c, from: old && old.from < from ? old.from : from, checked: now, days }, c)
      await t.done
    }
  }
  b.store.setRates(await allRates(b.shared))
}
