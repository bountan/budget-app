// Currency metadata, formatting and parsing.

// Currencies with an ECB reference rate, plus the euro
export const CURRENCIES: Record<string, string> = {
  DKK: 'Danish krone', EUR: 'Euro', CHF: 'Swiss franc', USD: 'US dollar', GBP: 'Pound sterling', SEK: 'Swedish krona', NOK: 'Norwegian krone',
  AUD: 'Australian dollar', BRL: 'Brazilian real', CAD: 'Canadian dollar', CNY: 'Chinese yuan', CZK: 'Czech koruna', HKD: 'Hong Kong dollar',
  HUF: 'Hungarian forint', IDR: 'Indonesian rupiah', ILS: 'Israeli shekel', INR: 'Indian rupee', ISK: 'Icelandic krona', JPY: 'Japanese yen',
  KRW: 'South Korean won', MXN: 'Mexican peso', MYR: 'Malaysian ringgit', NZD: 'New Zealand dollar', PHP: 'Philippine peso', PLN: 'Polish zloty',
  RON: 'Romanian leu', SGD: 'Singapore dollar', THB: 'Thai baht', TRY: 'Turkish lira', ZAR: 'South African rand',
}
// Currencies offered in all lists. Others can be entered for a single transaction.
export const MAIN = ['DKK', 'CHF', 'EUR', 'SEK', 'NOK', 'CAD', 'USD']
export const currencyLabel = (c: string) => `${c in CURRENCIES ? CURRENCIES[c] : c} (${symbol(c)})`
// Swedish and Norwegian kroner keep their code, so they are not confused with Danish kroner
const SYMBOLS: Record<string, string> = { DKK: 'kr.', CHF: 'SFr.' }
export const digits = (c: string) => (c === 'JPY' || c === 'KRW' || c === 'ISK' ? 0 : 2)
export const symbol = (c: string) => SYMBOLS[c] ?? c

// Groups digits with a narrow non-breaking space from 10 000 upward
export const group = (n: string) => (n.length > 4 ? n.replace(/\B(?=(\d{3})+$)/g, '\u202f') : n)
export const plain = (minor: number, currency: string) => {
  const d = digits(currency), s = String(Math.abs(minor)).padStart(d + 1, '0')
  return (minor < 0 ? '-' : '') + group(d ? s.slice(0, -d) : s) + (d ? '.' + s.slice(-d) : '')
}
export const money = (minor: number, currency: string) => {
  const p = plain(minor, currency)
  return p[0] === '-' ? `-${symbol(currency)}\u00a0${p.slice(1)}` : `${symbol(currency)}\u00a0${p}`
}
// Editable form without grouping
export const editable = (minor: number, currency: string) => plain(minor, currency).replace(/\u202f/g, '')

// Reads amounts such as 1.234,56 / 1'234.56 / 1 234.56- / (12,50) / kr. 7 200.00. Returns null when no number is present.
export const parseAmount = (text: string, currency: string): number | null => {
  let t = text.trim().replace(/[\u2212\u2013\u2014]/g, '-')
  if (!/\d/.test(t)) return null
  const negative = /^\(.*\)$/.test(t) || /^[^\d]*-/.test(t) || /-\s*$/.test(t)
  t = t.slice(t.search(/\d/)).replace(/[^\d.,]/g, '').replace(/[.,]+$/, '')
  const lead = /^[-+\s]*[.,]\d+$/.test(text.trim())
  const last = Math.max(t.lastIndexOf(','), t.lastIndexOf('.')), both = t.includes(',') && t.includes('.')
  let decimals = ''
  if (lead) { decimals = t; t = '0' } else if (last >= 0) {
    const mark = t[last], tail = t.slice(last + 1), repeated = t.split(mark).length > 2
    // A single mark followed by exactly three digits is a thousands separator, as in 1.234
    if (both || (!repeated && (tail.length !== 3 || last > 3 || t.startsWith('0')))) { decimals = tail; t = t.slice(0, last) }
  }
  const value = Math.round(Number(`${t.replace(/[.,]/g, '') || '0'}.${decimals || '0'}`) * 10 ** digits(currency))
  return Number.isSafeInteger(value) ? (negative ? -value : value) || 0 : null
}

// Reads typed digits as the smallest unit, so 300 becomes 3.00. Returns '' without digits, or when only zeros are left after deleting.
export const typeCents = (text: string, currency: string, deleting = false) => {
  const n = Number(text.replace(/\D/g, '').slice(0, 13)), sign = text.trim().startsWith('-') ? '-' : ''
  return !/\d/.test(text) || (deleting && !n) ? sign : sign + editable(n, currency)
}
// The same for sums such as 3.00+2.50. Only the last number changes, and a second sign replaces the first.
export const typeSum = (text: string, currency: string, deleting = false) => {
  const m = text.match(/^(.*\d[-+])[-+]*([^-+]*)$/)
  return !m ? typeCents(text, currency, deleting) : m[2] || !/[-+]{2}$/.test(text) ? m[1] + (m[2] && typeCents(m[2], currency, deleting)) : m[1].slice(0, -1) + text.slice(-1)
}
export const isSum = (text: string) => /\d[-+]/.test(text)
// Result of a sum. A sign at the end without a number is ignored.
export const sumOf = (text: string, currency: string) => calculate(text.replace(/[-+]+$/, ''), currency)
// Applies a keypad key to a calculation. Amounts are read as cents, numbers after * and / as typed.
export const pressCents = (text: string, key: string, currency: string) => {
  const last = text.match(/[\d.]*$/)![0], before = text.slice(0, text.length - last.length), factor = /[*/]$/.test(before)
  if (key === 'back') return !last || factor ? text.slice(0, -1) : before + typeCents(last.slice(0, -1), currency, true)
  if (factor) return key === '.' && last.includes('.') ? text : text + key
  return key === '.' ? text : before + typeCents(last + key, currency)
}

// Evaluates short calculations such as 3100+200, 1200/12 or 3*89.50. A leading plus is added to the start value.
export const calculate = (text: string, currency: string, start = 0): number | null => {
  const t = text.replace(/[\u2212\u2013]/g, '-').replace(/\u00d7/g, '*').replace(/\u00f7/g, '/').trim()
  if (!t || /[-+*/]$/.test(t)) return null
  let sum = t[0] === '+' ? start : 0
  for (const term of t.match(/[-+]?[^-+]+/g) ?? []) {
    const parts = term.replace(/^\+/, '').split(/([*/])/)
    let v = parseAmount(parts[0], currency)
    for (let i = 1; i < parts.length; i += 2) {
      const n = Number(parts[i + 1].trim().replace(',', '.'))
      if (v === null || !Number.isFinite(n) || (parts[i] === '/' && !n)) return null
      v = Math.round(parts[i] === '*' ? v * n : v / n)
    }
    if (v === null) return null
    sum += v
  }
  return sum
}
