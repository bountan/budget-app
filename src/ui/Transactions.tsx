// Transaction list and entry form.
import { useMemo, useState } from 'react'
import { convert, monthResult } from '../core/budget'
import { dateLabel, monthOf, today } from '../core/dates'
import { CURRENCIES, MAIN, digits, money } from '../core/money'
import { REPEAT, dueChanges } from '../core/schedule'
import { Data, INCOME, Repeat, Schedule, Split, Tx, bySort, live } from '../core/types'
import { Change, deleteTx, isTransfer, lastCategory, newId, newTxId } from '../data/store'
import { AmountInput, CategorySelect, Field, Icon, Segments, Sheet, useServices, useStore, useUi } from './kit'

// Transactions that wait for a confirmation or a category
export const toReview = (data: Data, uncategorized: Set<string>) => live(data.tx).filter(t => !!data.account.get(t.accountId) && !data.account.get(t.accountId)!.deleted && (t.review || uncategorized.has(t.id)))
export const useReview = () => { const s = useStore(); return useMemo(() => { const open = new Set(s.budget().flows.filter(f => !f.categoryId).map(f => f.tx.id)); return { open, list: toReview(s.data, open) } }, [s.version]) }
const WEEK = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
export const longDate = (d: string) => `${WEEK[new Date(`${d}T00:00:00Z`).getUTCDay()]}, ${dateLabel(d)}`

export function TxRow({ t, onOpen, accountName = true }: { t: Tx; onOpen: (t: Tx) => void; accountName?: boolean }) {
  const s = useStore(), d = s.data, a = d.account.get(t.accountId)!, l = describeTx(d, t), needs = !l.sub && a.kind !== 'tracking' && !isTransfer(d, t)
  return (
    <div className={`tx ${needs ? 'needs' : t.review ? 'review' : ''}`}>
      <button className="tx-main" onClick={() => onOpen(t)}>
        <span className="payee">{l.title}</span><span className={`num amount-cell ${t.amount > 0 ? 'plus' : ''}`}>{money(t.amount, a.currency)}{t.origCurrency && t.origAmount != null && <small>{money(t.origAmount, t.origCurrency)}</small>}</span>
        <span className="meta">{l.sub ? <span className="chip">{l.sub}</span> : needs ? <span className="chip yellow">Needs a category</span> : null}{accountName && <span className="acc">{a.name}</span>}{t.memo && <span className="memo">{t.memo}</span>}</span>
      </button>
      {t.review && <button className="approve" aria-label={needs ? `Choose a category for ${l.title}` : `Approve ${l.title}`} onClick={() => (needs ? onOpen(t) : s.write([{ kind: 'tx', id: t.id, patch: { review: false } }]))}><Icon name={needs ? 'folder' : 'check'} /></button>}
    </div>
  )
}
const describeTx = (d: Data, t: Tx) => isTransfer(d, t) ? { title: `Transfer ${t.amount < 0 ? 'to' : 'from'} ${d.account.get(d.tx.get(t.transferId!)!.accountId)?.name ?? ''}`, sub: t.categoryId ? d.category.get(t.categoryId)?.name ?? '' : '' }
  : { title: t.payee || 'Without payee', sub: t.categoryId === INCOME ? 'Ready to budget' : t.splits?.length ? `Split: ${t.splits.map(p => (p.categoryId ? d.category.get(p.categoryId)?.name : null) ?? 'without category').join(', ')}` : t.categoryId ? d.category.get(t.categoryId)?.name ?? '' : '' }

export function TxList({ accountId, review, setReview, onOpen }: { accountId?: string; review?: boolean; setReview?: (v: boolean) => void; onOpen: (t: Tx) => void }) {
  const s = useStore(), [q, setQ] = useState(''), [limit, setLimit] = useState(100), d = s.data, b = s.budget(), waiting = useReview(), t0 = q.trim().toLowerCase()
  const own = live(d.tx).filter(t => d.account.get(t.accountId) && !d.account.get(t.accountId)!.deleted && (!accountId || t.accountId === accountId)), ids = new Set(waiting.list.map(t => t.id))
  const list = own.filter(t => (!review || ids.has(t.id))).filter(t => { if (!t0) return true; const l = describeTx(d, t); return `${l.title} ${l.sub} ${t.memo ?? ''} ${money(t.amount, d.account.get(t.accountId)!.currency)}`.toLowerCase().includes(t0) })
    .sort((x, y) => (x.date < y.date ? 1 : x.date > y.date ? -1 : x.id < y.id ? 1 : -1))
  // Day totals are shown in the currency of the account, or in the budget currency across accounts
  const cur = accountId ? d.account.get(accountId)!.currency : b.currency, days = new Map<string, Tx[]>()
  for (const t of list.slice(0, limit)) days.set(t.date, [...(days.get(t.date) ?? []), t])
  const sum = (l: Tx[]) => l.reduce((n, t) => n + (!accountId && isTransfer(d, t) ? 0 : convert(t.amount, d.account.get(t.accountId)!.currency, cur, t.date, s.rates)), 0)
  return (
    <>
      <div className="toolbar"><label className="search"><Icon name="search" /><input id="search" type="search" placeholder="Search" value={q} onChange={e => setQ(e.target.value)} /></label>
        {setReview && (waiting.list.length > 0 || review) && <div className="filters" role="group" aria-label="Filter"><button aria-pressed={!!review} onClick={() => setReview(!review)}>To review<small>{waiting.list.length}</small></button></div>}</div>
      {!list.length && <p className="empty">{review ? 'Everything is reviewed.' : 'No transactions found.'}</p>}
      <div className="txs">{[...days].map(([day, l]) => <section key={day}><h3><span>{longDate(day)}</span><span className="num">{money(sum(l), cur)}</span></h3>{l.map(t => <TxRow key={t.id} t={t} onOpen={onOpen} accountName={!accountId} />)}</section>)}</div>
      {list.length > limit && <button className="wide-button" onClick={() => setLimit(limit + 200)}>Show more</button>}
    </>
  )
}

// Last choices in the entry form, stored per device
const recall = (key: string) => { try { return localStorage.getItem(`budget-last-${key}`) } catch { return null } }
const remember = (key: string, v: string) => { try { localStorage.setItem(`budget-last-${key}`, v) } catch { /* The next form then starts with the defaults */ } }

type Mode = 'out' | 'in' | 'transfer'
export function TxSheet({ tx: entry, plan, accountId, onClose }: { tx?: Tx; plan?: Schedule; accountId?: string; onClose: () => void }) {
  // A planned transaction is edited in the same form
  const tx: Tx | undefined = plan ? { ...plan, date: plan.start } : entry
  const s = useStore(), ui = useUi(), services = useServices(), d = s.data, accounts = live(d.account).filter(a => !a.closed || a.id === tx?.accountId).sort(bySort)
  const pair = tx?.transferId && isTransfer(d, tx) ? d.tx.get(tx.transferId) : undefined, from = pair && tx!.amount > 0 ? pair : tx, into = pair && tx!.amount > 0 ? tx : pair
  const [mode, setMode] = useState<Mode>(pair ? 'transfer' : tx && tx.amount > 0 ? 'in' : 'out'), [acc, setAcc] = useState(from?.accountId ?? accountId ?? accounts.find(a => a.id === recall('account'))?.id ?? accounts[0]?.id ?? '')
  const [to, setTo] = useState(into?.accountId ?? accounts.find(a => a.id !== acc)?.id ?? '')
  // Currency last used with an account, otherwise its own
  const usual = (id: string) => { const c = recall(`currency:${id}`); return c && MAIN.includes(c) ? c : d.account.get(id)?.currency ?? 'DKK' }
  const own = d.account.get(acc)?.currency ?? 'DKK', target = d.account.get(to)?.currency ?? 'DKK', foreign = !!tx?.origCurrency && !pair
  const [cur, setCur] = useState(foreign ? tx!.origCurrency! : tx ? own : usual(acc)), [amount, setAmount] = useState<number | null>(from ? Math.abs(foreign ? tx!.origAmount! : from.amount) : null)
  // Code typed for an exceptional currency, null while a listed one is selected
  const [other, setOther] = useState<string | null>(null)
  const setCurrency = (c: string) => {
    // Keeps the typed number when the number of decimals differs
    if (amount !== null && digits(c) !== digits(cur)) setAmount(Math.round(amount * 10 ** (digits(c) - digits(cur))))
    setCur(c); setBooked(null)
    if (c !== own && c in CURRENCIES) services?.refreshRates([c, own])
  }
  // Manually corrected amounts take precedence over the converted ones
  const [booked, setBooked] = useState<number | null>(foreign ? Math.abs(tx!.amount) : null), [received, setReceived] = useState<number | null>(into ? into.amount : null)
  const [payee, setPayee] = useState(tx?.payee ?? ''), [cat, setCat] = useState<string | null>(from?.categoryId ?? null), [date, setDate] = useState(tx?.date ?? today()), [memo, setMemo] = useState(tx?.memo ?? ''), [every, setEvery] = useState<Repeat | ''>(plan?.every ?? '')
  const [splits, setSplits] = useState<{ categoryId: string | null; amount: number | null }[] | null>(tx?.splits?.length ? tx.splits.map(x => ({ ...x, amount: Math.abs(x.amount) })) : null)
  const payees = useMemo(() => [...new Set(live(d.tx).map(t => t.payee).filter(Boolean))].sort(), [])
  const converted = amount === null ? null : convert(amount, cur, own, date, s.rates), native = cur === own ? amount : booked ?? converted
  const arriving = amount === null ? null : own === target ? amount : received ?? convert(amount, own, target, date, s.rates)
  const rate = s.rates.rate(cur, own, date), tracking = d.account.get(acc)?.kind === 'tracking', needsCategory = !tracking && (mode !== 'transfer' || d.account.get(to)?.kind === 'tracking')
  // Split parts are entered in the account currency
  const rest = splits && native !== null ? native - splits.reduce((x, p) => x + (p.amount ?? 0), 0) : 0
  const month = monthOf(date), left = (id: string) => { const b = s.budget(month); return money(monthResult(b, month).cats.get(id)?.available ?? 0, b.currency) }
  const problem = !accounts.length ? 'An account is needed first.' : other !== null && other.length !== 3 && mode !== 'transfer' ? 'Enter the code of the other currency.' : !amount ? 'Enter an amount.' : native === null || (native === 0 && cur !== own) ? `No exchange rate for ${cur}. Enter the booked amount.` : mode === 'transfer' && (!to || to === acc) ? 'Choose two different accounts.' : mode === 'transfer' && !arriving ? 'Enter the received amount.' : splits && mode !== 'transfer' && rest !== 0 ? `Split amounts differ from the total by ${money(rest, own)}.` : ''
  const switchAccount = (id: string) => { setOther(null); if (!tx && mode !== 'transfer') setCur(usual(id)); else if (cur === own) setCur(d.account.get(id)?.currency ?? 'DKK'); setAcc(id); setBooked(null); setReceived(null) }
  // Repeated entries and new entries with a future date become planned transactions
  const planned = !!plan || (!tx && mode !== 'transfer' && !splits && cur === own && (every !== '' || date > today()))
  const save = () => {
    if (problem || native === null) return
    if (!tx) { remember('account', acc); if (mode !== 'transfer' && MAIN.includes(cur)) remember(`currency:${acc}`, cur) }
    const changes: Change[] = [], base = { date, memo: memo.trim(), review: false, deleted: false }
    if (planned && mode !== 'transfer') {
      const id = plan?.id ?? newId(), v: Schedule = { id, accountId: acc, amount: (mode === 'out' ? -1 : 1) * native, payee: payee.trim(), memo: memo.trim(), categoryId: tracking ? null : cat, start: date, every: every || 'once' }
      const undo = s.write([{ kind: 'schedule', id, patch: { ...v, deleted: false } }]), due = dueChanges(s.data, today())
      if (due.length) s.write(due)
      ui.toast(plan ? 'Planned transaction updated' : 'Transaction planned', due.length ? undefined : undo)
      return onClose()
    }
    if (mode === 'transfer') {
      const a = from?.id ?? newTxId(date), b = into?.id ?? newTxId(date)
      changes.push({ kind: 'tx', id: a, patch: { ...base, accountId: acc, amount: -amount!, payee: '', categoryId: needsCategory ? cat : null, transferId: b, splits: null, origAmount: null, origCurrency: null } })
      changes.push({ kind: 'tx', id: b, patch: { ...base, accountId: to, amount: arriving, payee: '', categoryId: into?.categoryId ?? null, transferId: a, splits: null, origAmount: null, origCurrency: null } })
    } else {
      const sign = mode === 'out' ? -1 : 1
      if (pair) changes.push({ kind: 'tx', id: pair.id, patch: { deleted: true } })
      const parts: Split[] | null = splits?.length ? splits.filter(p => p.amount).map(p => ({ categoryId: p.categoryId, amount: sign * p.amount! })) : null
      changes.push({ kind: 'tx', id: tx?.id ?? newTxId(date), patch: { ...base, accountId: acc, amount: sign * native, payee: payee.trim(), categoryId: parts || tracking ? null : cat, transferId: null, splits: parts, origAmount: cur === own ? null : sign * amount!, origCurrency: cur === own ? null : cur } })
    }
    ui.toast(tx ? 'Transaction updated' : 'Transaction added', s.write(changes))
    onClose()
  }
  return (
    <Sheet title={plan ? 'Edit planned transaction' : tx ? 'Edit transaction' : 'Add transaction'} onClose={onClose} foot={<button className="primary" disabled={!!problem} onClick={save}>{planned ? 'Save plan' : 'Save'}</button>}>
      <div className={`mode ${mode}`}><Segments label="Type" value={mode} onChange={m => { setMode(m); setOther(null); if (m === 'transfer') setCur(own); else if (mode === 'transfer') setCur(tx ? own : usual(acc)); if (m === 'in' && !tx && !cat) setCat(INCOME); if (m === 'out' && cat === INCOME) setCat(null) }} options={[['out', '- Outflow'], ['in', '+ Inflow'], ['transfer', 'Transfer']]} /></div>
      <div className={`amount-row ${mode}`}><AmountInput id="amount" label="Amount" big value={amount} currency={cur} onChange={v => { setAmount(v); setBooked(null); setReceived(null) }} />
        {mode !== 'transfer' && <select id="currency" aria-label="Currency" value={other === null ? cur : 'other'} onChange={e => { if (e.target.value === 'other') setOther(''); else { setOther(null); setCurrency(e.target.value) } }}>{[...new Set([...MAIN, own, ...(other === null ? [cur] : [])])].map(c => <option key={c}>{c}</option>)}<option value="other">Other</option></select>}</div>
      {other !== null && mode !== 'transfer' && <Field label="Other currency" hint={other.length === 3 && !(other in CURRENCIES) ? 'No daily rate exists for this currency. The booked amount is needed.' : 'Three-letter code, for example GBP, JPY or ISK'}><input id="other-currency" list="currencies" maxLength={3} autoCapitalize="characters" autoComplete="off" autoFocus value={other} onChange={e => { const c = e.target.value.toUpperCase().replace(/[^A-Z]/g, ''); setOther(c); if (c.length === 3) setCurrency(c) }} /><datalist id="currencies">{Object.keys(CURRENCIES).filter(c => !MAIN.includes(c)).map(c => <option key={c} value={c}>{CURRENCIES[c]}</option>)}</datalist></Field>}
      {cur !== own && mode !== 'transfer' && <Field label={`Booked in ${own}`} hint={rate ? `Rate for ${dateLabel(date)}: 1 ${cur} = ${rate.toFixed(4)} ${own}. The bank may use a different rate.` : 'No rate available for this date.'}><AmountInput id="booked" value={native || null} currency={own} onChange={setBooked} /></Field>}
      <div className="rows">
      {mode !== 'transfer' && <Field icon="user" label="Payee"><input id="payee" list="payees" autoComplete="off" value={payee} onChange={e => setPayee(e.target.value)} onBlur={() => { if (!cat && !splits) setCat(lastCategory(d, payee) ?? (mode === 'in' ? INCOME : null)) }} /><datalist id="payees">{payees.map(p => <option key={p} value={p} />)}</datalist></Field>}
      <Field icon="wallet" label={mode === 'transfer' ? 'From account' : 'Account'}><select id="account" value={acc} onChange={e => switchAccount(e.target.value)}>{accounts.map(a => <option key={a.id} value={a.id}>{a.name} ({a.currency})</option>)}</select></Field>
      {mode === 'transfer' && <Field icon="wallet" label="To account"><select id="account-to" value={to} onChange={e => { setTo(e.target.value); setReceived(null) }}><option value="">Select account</option>{accounts.filter(a => a.id !== acc).map(a => <option key={a.id} value={a.id}>{a.name} ({a.currency})</option>)}</select></Field>}
      {mode === 'transfer' && own !== target && <Field label={`Received in ${target}`} hint="Converted at the daily rate. Can be replaced by the amount that actually arrived."><AmountInput id="received" value={arriving} currency={target} onChange={setReceived} /></Field>}
      {needsCategory && !(splits && mode !== 'transfer') && <Field icon="folder" label="Category"><CategorySelect id="category" data={d} value={cat} onChange={setCat} income={mode !== 'transfer'} available={left} /></Field>}
      {needsCategory && mode !== 'transfer' && (splits ? (
        <div className="panel">{splits.map((p, i) => <div className="split" key={i}><CategorySelect id={`split-${i}`} label={`Category of part ${i + 1}`} data={d} value={p.categoryId} onChange={v => setSplits(splits.map((x, j) => (j === i ? { ...x, categoryId: v } : x)))} />
          <AmountInput id={`split-amount-${i}`} label={`Amount of part ${i + 1}`} value={p.amount} currency={own} onChange={v => setSplits(splits.map((x, j) => (j === i ? { ...x, amount: v } : x)))} /></div>)}
          <div className="chips"><button onClick={() => setSplits([...splits, { categoryId: null, amount: rest > 0 ? rest : null }])}>Add part</button><button onClick={() => setSplits(null)}>Remove split</button></div></div>
      ) : <button className="plain" onClick={() => setSplits([{ categoryId: cat, amount: native }, { categoryId: null, amount: null }])}><Icon name="split" />Split across categories</button>)}
      <Field icon="cal" label="Date"><input id="date" type="date" value={date} onChange={e => e.target.value && setDate(e.target.value)} /></Field>
      {(plan || (!tx && mode !== 'transfer' && !splits && cur === own)) && <Field icon="repeat" label="Repeat"><select id="repeat" value={every} onChange={e => setEvery(e.target.value as Repeat)}>{!plan && <option value="">{date > today() ? 'Once, on that date' : 'Never'}</option>}{(Object.entries(REPEAT) as [Repeat, string][]).filter(([k]) => plan || k !== 'once').map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>}
      <Field icon="note" label="Memo"><input id="memo" value={memo} onChange={e => setMemo(e.target.value)} /></Field>
      </div>
      {problem && amount !== null && <p className="note bad">{problem}</p>}
      {plan && <button className="danger" onClick={() => { ui.toast('Planned transaction deleted', s.write([{ kind: 'schedule', id: plan.id, patch: { deleted: true } }])); onClose() }}>Delete planned transaction</button>}
      {tx && !plan && <button className="danger" onClick={() => { ui.toast('Transaction deleted', s.write(deleteTx(d, tx))); onClose() }}>Delete transaction</button>}
    </Sheet>
  )
}
