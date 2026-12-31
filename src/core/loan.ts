// Repayment of a loan with monthly interest and a constant payment.
import { LoanPlan } from './types'

export interface LoanResult {
  // Months until the debt is zero, or null when the payment does not cover the interest
  months: number | null
  interest: number
  // Debt after each month, starting with the current debt
  balances: number[]
}
export const monthlyInterest = (debt: number, rate: number) => Math.round(debt * rate / 1200)
export function repay(debt: number, plan: LoanPlan): LoanResult {
  const pay = plan.payment + plan.extra, balances = [debt]
  let left = debt, interest = 0
  while (left > 0) {
    const due = monthlyInterest(left, plan.rate)
    // 100 years are the upper limit for very small payments
    if (pay <= due || balances.length > 1200) return { months: null, interest, balances }
    interest += due; left = Math.max(0, left + due - pay); balances.push(left)
  }
  return { months: balances.length - 1, interest, balances }
}
