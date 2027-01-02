// Calendar helpers on ISO strings. Months are YYYY-MM, dates are YYYY-MM-DD.

const pad = (n: number) => String(n).padStart(2, '0')
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` }
export const monthOf = (date: string) => date.slice(0, 7)
export const addMonths = (month: string, n: number) => {
  const t = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + n
  return `${String(Math.floor(t / 12)).padStart(4, '0')}-${pad((t % 12 + 12) % 12 + 1)}`
}
export const monthDiff = (a: string, b: string) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7))
export const daysInMonth = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate()
export const monthEnd = (month: string) => `${month}-${pad(daysInMonth(month))}`
export const dayNumber = (date: string) => Math.round(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10))) / 86400000)
export const addDays = (date: string, n: number) => new Date((dayNumber(date) + n) * 86400000).toISOString().slice(0, 10)
// The same day some months earlier, or the last day of a shorter month
export const monthsAgo = (date: string, n: number) => { const m = addMonths(date.slice(0, 7), -n); return `${m}-${pad(Math.min(Number(date.slice(8)), daysInMonth(m)))}` }
export const monthRange = (from: string, to: string) => Array.from({ length: Math.max(0, monthDiff(from, to) + 1) }, (_, i) => addMonths(from, i))
export const monthLabel = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`
export const dateLabel = (d: string) => `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`
export const isDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && Number(d.slice(5, 7)) >= 1 && Number(d.slice(5, 7)) <= 12 && Number(d.slice(8)) >= 1 && Number(d.slice(8)) <= daysInMonth(d.slice(0, 7))
// Counts how often an ISO weekday (1 = Monday) occurs in a month
export const weekdayCount = (month: string, weekday: number) => {
  const first = new Date(`${month}-01T00:00:00Z`).getUTCDay() || 7
  return Math.floor((daysInMonth(month) - 1 - (weekday - first + 7) % 7) / 7) + 1
}
