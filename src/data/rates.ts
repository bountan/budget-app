// Daily ECB reference rates from the Frankfurter API, kept on the device for offline use.
import { addDays, today } from '../core/dates'
import { CURRENCIES } from '../core/money'
import { live } from '../core/types'
import type { Backend } from './backend'

const URL_BASE = 'https://api.frankfurter.dev/v2/rates'

export async function fetchRates(currencies: string[], from: string, to: string, get: typeof fetch = fetch) {
  // The service allows browsers to keep answers for a day, which would hide the rate published in the afternoon
  const res = await get(`${URL_BASE}?${new URLSearchParams({ base: 'EUR', quotes: currencies.join(','), from, to, providers: 'ECB' })}`, { cache: 'no-store' })
  if (!res.ok) throw new Error(`Exchange rate service answered with status ${res.status}.`)
  const rows: unknown = await res.json(), out: Record<string, Record<string, number>> = {}
  if (!Array.isArray(rows)) throw new Error('Exchange rate service sent an unexpected answer.')
  for (const r of rows) if (typeof r?.quote === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.date) && r.rate > 0 && (r.base ?? 'EUR') === 'EUR') (out[r.quote] ??= {})[r.date] = Number(r.rate)
  return out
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
      const old = await b.shared.get('rates', c), days = { ...old?.days, ...got[c] }
      if (Object.keys(days).length) await b.shared.put('rates', { currency: c, from: old && old.from < from ? old.from : from, checked: now, days }, c)
    }
  }
  b.store.setRates(Object.fromEntries((await b.shared.getAll('rates')).map(r => [r.currency, r.days])))
}
