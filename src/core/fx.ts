// Conversion with ECB daily reference rates, stored as units per euro.

export type RateSeries = Record<string, Record<string, number>>

export class Rates {
  private days = new Map<string, string[]>()
  constructor(readonly series: RateSeries = {}) {
    for (const [c, s] of Object.entries(series)) this.days.set(c, Object.keys(s).sort())
  }
  // Latest publication on or before the date. Weekends and holidays use the previous one. Dates before the first rate use the first one.
  day(currency: string, date: string): string | null {
    const d = this.days.get(currency)
    if (!d?.length) return null
    let lo = 0, hi = d.length - 1
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (d[mid] <= date) lo = mid; else hi = mid - 1 }
    return d[lo]
  }
  perEuro(currency: string, date: string): number | null {
    if (currency === 'EUR') return 1
    const d = this.day(currency, date)
    return d === null ? null : this.series[currency][d]
  }
  rate(from: string, to: string, date: string): number | null {
    if (from === to) return 1
    const a = this.perEuro(from, date), b = this.perEuro(to, date)
    return a && b ? b / a : null
  }
  lastDate(currency: string) { return this.days.get(currency)?.at(-1) ?? null }
}
