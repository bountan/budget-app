// Requests to YNAB. The token is used for these requests only and is not stored.
import { PlanDetail, PlanSummary } from '../core/ynabapi'

async function call<T>(token: string, path: string): Promise<T> {
  let r: Response
  try { r = await fetch(`https://api.ynab.com/v1${path}`, { cache: 'no-store', signal: AbortSignal.timeout(120000), headers: { Authorization: `Bearer ${token}` } }) } catch { throw new Error('YNAB cannot be reached. The connection may be blocked or the device may be offline.') }
  const j = await r.json().catch(() => null)
  if (r.status === 401) throw new Error('YNAB rejected the token.')
  if (r.status === 429) throw new Error('YNAB allows 200 requests per hour. Please retry later.')
  if (!r.ok) throw new Error(`YNAB answered with status ${r.status}. ${j?.error?.detail ?? ''}`)
  return j.data
}
// Earlier versions of the interface name a plan budget. Both field names are accepted.
export const loadPlans = async (token: string) => { const d = await call<{ plans?: PlanSummary[]; budgets?: PlanSummary[] }>(token, '/plans'); return (d.plans ?? d.budgets ?? []).sort((a, b) => ((a.last_modified_on ?? '') < (b.last_modified_on ?? '') ? 1 : -1)) }
export const loadPlan = async (token: string, id: string) => { const d = await call<{ plan?: PlanDetail; budget?: PlanDetail }>(token, `/plans/${encodeURIComponent(id)}`), p = d.plan ?? d.budget; if (!p) throw new Error('The answer from YNAB has an unexpected format.'); return p }
