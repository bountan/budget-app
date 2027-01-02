// Account overview, details and editing.
import { useMemo, useState } from 'react'
import { convert } from '../core/budget'
import { addMonths, dateLabel, monthLabel, monthOf, today } from '../core/dates'
import { monthlyInterest, repay } from '../core/loan'
import { bankBalance } from '../core/bank'
import { CurrencyChange, changeCurrency, covered, firstDate } from '../core/currency'
import { MAIN, currencyLabel, digits } from '../core/money'
import { concealed, money, plain } from './amounts'
import { Account, AccountKind, INCOME, Schedule, Tx, bySort, live } from '../core/types'
import { Change, deleteAccount, newId, newTxId } from '../data/store'
import { Chart } from './Reports'
import { AmountInput, CategorySelect, Field, Icon, Money, Segments, Sheet, useServices, useStore, useUi, useWide } from './kit'
import { ExportSheet, TxList } from './Transactions'

const KIND: Record<AccountKind, string> = { cash: 'Cash', credit: 'Credit', tracking: 'Tracking' }

export function Accounts({ open, setOpen, onTx, onPlan, onImport }: { onPlan: (s: Schedule) => void; open: string | null; setOpen: (id: string | null) => void; onTx: (t: Tx) => void; onImport?: (accountId: string) => void }) {
  const s = useStore(), wide = useWide(), b = s.budget(), [edit, setEdit] = useState<Account | 'new' | null>(null), [dialog, setDialog] = useState<'check' | 'loan' | 'export' | null>(null), [past, setPast] = useState(false), all = live(s.data.account).sort(bySort), a = open ? s.data.account.get(open) : null
  const value = (x: Account) => convert(b.balances.get(x.id) ?? 0, x.currency, b.currency, today(), s.rates)
  if (a && !a.deleted) {
    const total = b.balances.get(a.id) ?? 0, list = edit || dialog === 'export' ? live(s.data.tx).filter(t => t.accountId === a.id).sort((x, y) => (x.date < y.date ? 1 : x.date > y.date ? -1 : 0)) : []
    const act = (run: () => void) => () => { setEdit(null); run() }
    const tools: Tool[] = [...(onImport ? [['save', 'Import bank file', act(() => onImport(a.id))] as Tool] : []), ...(list.length ? [['share', 'Export as CSV', act(() => setDialog('export'))] as Tool] : []), ...(a.loan || (a.kind === 'tracking' && total < 0) ? [['trend', 'Loan plan', act(() => setDialog('loan'))] as Tool] : [])]
    return (
      <main>
        <div className="bar"><button className="icon-button" aria-label="Back to accounts" onClick={() => setOpen(null)}><Icon name="left" /></button><h1>{a.name}</h1><span className="bar-tools"><button className="tool text" aria-label="Account options" title="Account options" onClick={() => setEdit(a)}><Icon name="gear" /><span>Account options</span></button><button className="tool text" aria-label="Reconcile" title="Reconcile" onClick={() => setDialog('check')}><Icon name="scale" /><span>Reconcile</span></button></span></div>
        <TxList head={<div className="balance"><div><b className="num">{money(total, a.currency)}</b><small>{a.currency !== b.currency ? money(value(a), b.currency) : 'Balance'}{a.checked ? `, reconciled on ${dateLabel(a.checked.date)}` : ''}</small></div></div>} accountId={a.id} onOpen={onTx} onPlan={onPlan} />
        {edit && <AccountSheet account={a} tools={tools} onClose={() => setEdit(null)} />}
        {dialog === 'export' && <ExportSheet list={list} account={a.name} onClose={() => setDialog(null)} />}
        {dialog === 'check' && <CheckSheet account={a} onTx={t => { setDialog(null); onTx(t) }} onClose={() => setDialog(null)} />}
        {dialog === 'loan' && <LoanSheet account={a} debt={Math.max(0, -total)} onClose={() => setDialog(null)} />}
      </main>
    )
  }
  const rows = (list: Account[]) => <ul className="card">{list.map(x => <li key={x.id}><button onClick={() => setOpen(x.id)}><span className="name">{x.name}<small>{x.currency}</small></span><span className="num right">{money(b.balances.get(x.id) ?? 0, x.currency)}{x.currency !== b.currency && <small>{money(value(x), b.currency)}</small>}</span><Icon name="right" /></button></li>)}</ul>
  // On wide screens a single kind of accounts needs no heading, its sum is the net worth above
  const kinds = (Object.keys(KIND) as AccountKind[]).filter(k => all.some(x => x.kind === k && !x.closed)), bare = wide && kinds.length === 1
  const block = (title: string, list: Account[]) => list.length > 0 && (
    <section key={title}>{!bare && <div className="section"><h2>{title}</h2><Money v={list.reduce((n, x) => n + value(x), 0)} c={b.currency} /></div>}
      {rows(list)}</section>)
  // Closed accounts stay folded at the end of the page, with their sum only while it is not zero
  const shut = all.filter(x => x.closed), rest = shut.reduce((n, x) => n + value(x), 0)
  return (
    <main>
      <h1 className="title">Accounts</h1>
      {all.length > 0 && <div className="balance"><div><b className="num">{money(all.reduce((n, x) => n + value(x), 0), b.currency)}</b><small>Net worth</small></div></div>}
      {!all.length && <p className="empty">No accounts yet.</p>}
      {kinds.map(k => block(KIND[k], all.filter(x => x.kind === k && !x.closed)))}
      <button className="wide-button" onClick={() => setEdit('new')}><Icon name="plus" />Add account</button>
      {shut.length > 0 && <section className="past"><button aria-expanded={past} onClick={() => setPast(!past)}><Icon name={past ? 'down' : 'right'} />Closed accounts<small>{shut.length}</small>{rest !== 0 && <span className="num">{money(rest, b.currency)}</span>}</button>{past && rows(shut)}</section>}
      {edit && <AccountSheet onClose={() => setEdit(null)} />}
    </main>
  )
}

// Sign, name and action of an entry in the account options
type Tool = [string, string, () => void]

export function AccountSheet({ account, tools, onClose }: { account?: Account; tools?: Tool[]; onClose: () => void }) {
  const s = useStore(), ui = useUi(), [name, setName] = useState(account?.name ?? ''), [currency, setCurrency] = useState(account?.currency ?? s.budget().currency), [kind, setKind] = useState<AccountKind>(account?.kind ?? 'cash'), [start, setStart] = useState<number | null>(null), [leave, setLeave] = useState(false), sv = useServices(), [how, setHow] = useState<CurrencyChange>('convert'), [busy, setBusy] = useState(false)
  const used = !!account && live(s.data.tx).some(t => t.accountId === account.id)
  const gone = account && leave ? deleteAccount(s.data, account.id) : null
  // A used account can move to another currency, except while the bank delivers its entries
  const moved = account && used && currency !== account.currency ? changeCurrency(s.data, account.id, currency, how, s.rates) : null, unrated = !!moved && how === 'convert' && !covered(s.rates, [account!.currency, currency], moved.first)
  const switchTo = async (c: string) => { setCurrency(c); if (account && used && c !== account.currency) { const first = firstDate(s.data, account.id); if (!covered(s.rates, [account.currency, c], first)) { setBusy(true); await sv?.refreshRates([account.currency, c], false, first); setBusy(false) } } }
  const save = () => {
    const id = account?.id ?? newId(), changes: Change[] = [{ kind: 'account', id, patch: { name: name.trim(), currency, kind, ...(account ? {} : { sort: s.data.account.size }) } }]
    if (!account && start) changes.push({ kind: 'tx', id: newTxId(today()), patch: { accountId: id, date: today(), amount: start, payee: 'Opening balance', categoryId: kind === 'tracking' ? null : INCOME, starting: true } })
    if (moved) { changes.push(...moved.changes); ui.toast(`${name.trim()} is now in ${currency}`, s.write(changes)) } else s.write(changes)
    onClose()
  }
  return (
    <Sheet title={account ? 'Account options' : 'Add account'} sub={account?.name} onClose={onClose}>
      {!!tools?.length && <ul className="card">{tools.map(([icon, label, run]) => <li key={label}><button onClick={run}><Icon name={icon} /><span className="name">{label}</span><Icon name="right" /></button></li>)}</ul>}
      <Field label="Name"><input id="account-name" value={name} onChange={e => setName(e.target.value)} /></Field>
      <Field label="Currency" hint={used && account.bankId ? 'Fixed while the account is connected to the bank.' : undefined}><select id="account-currency" disabled={busy || (used && !!account.bankId)} value={currency} onChange={e => switchTo(e.target.value)}>{(MAIN.includes(currency) ? MAIN : [...MAIN, currency]).map(c => <option key={c} value={c}>{currencyLabel(c)}</option>)}</select></Field>
      {moved && <div className="panel"><Segments label="Existing amounts" value={how} onChange={setHow} options={[['convert', `Convert from ${account!.currency}`], ['keep', `Already in ${currency}`]]} />
        {busy ? <p className="hint">Loading exchange rates</p> : unrated ? <p className="note bad">The exchange rates are not available. {sv?.rateError()}</p> : <dl><div><dt>New balance</dt><dd className="num">{money(moved.balance, currency)}</dd></div></dl>}</div>}
      <Field label="Type"><select id="account-kind" value={kind} onChange={e => setKind(e.target.value as AccountKind)}><option value="cash">Cash, checking or savings</option><option value="credit">Credit card</option><option value="tracking">Tracking: pension, loan, investment</option></select></Field>
      {!account && <Field label="Balance today" hint={kind === 'credit' ? 'Enter a debt as a negative amount.' : undefined}><AmountInput id="account-start" value={start} currency={currency} onChange={setStart} /></Field>}
      <button className="primary" data-missing="Enter a name." disabled={!name.trim() || busy || unrated} onClick={save}>Save account</button>
      {account && <button className="plain" onClick={() => { s.write([{ kind: 'account', id: account.id, patch: { closed: !account.closed } }]); onClose() }}>{account.closed ? 'Reopen account' : 'Close account'}</button>}
      {account && (!used || leave) && <>{gone && gone.transactions > 0 && <p className="note">{gone.transactions} {gone.transactions === 1 ? 'transaction is' : 'transactions are'} deleted as well, also from categories and reports of past months.{gone.transfers > 0 && ` ${gone.transfers} ${gone.transfers === 1 ? 'transfer stays' : 'transfers stay'} in the other accounts.`}</p>}<button className="danger" onClick={() => { ui.toast(`${account.name} deleted`, s.write(deleteAccount(s.data, account.id).changes), 'deleted'); onClose() }}>{gone?.transactions ? `Delete account and ${gone.transactions === 1 ? 'transaction' : 'transactions'}` : 'Delete account'}</button></>}
      {account?.closed && used && !leave && <button className="plain" onClick={() => setLeave(true)}>Delete account</button>}
    </Sheet>
  )
}

// Compares the calculated balance with the one shown by the bank and enters the difference on request
function CheckSheet({ account: a, onTx, onClose }: { account: Account; onTx: (t: Tx) => void; onClose: () => void }) {
  const s = useStore(), ui = useUi(), now = today(), delivery = useServices()?.sync.bank.data, reported = a.bankId ? delivery?.accounts.find(x => x.id === a.bankId) : undefined, [bank, setBank] = useState<number | null>(reported ? bankBalance(reported) : null), [cat, setCat] = useState<string | null>(INCOME), txs = live(s.data.tx).filter(t => t.accountId === a.id)
  // Entries with a later date are not part of the bank balance yet
  const own = txs.filter(t => t.date <= now).reduce((n, t) => n + t.amount, 0), later = txs.filter(t => t.date > now).length, diff = bank === null ? 0 : bank - own
  // A missing or doubled entry has the size of the difference, a wrong sign half of it
  const hints = diff ? txs.filter(t => t.date <= now && (Math.abs(t.amount) === Math.abs(diff) || t.amount * -2 === diff)).sort((x, y) => (x.date < y.date ? 1 : -1)).slice(0, 5) : []
  const checked: Change = { kind: 'account', id: a.id, patch: { checked: { date: now, amount: bank } } }
  const save = (book: boolean) => {
    const w: Change[] = [checked]
    if (book) w.push({ kind: 'tx', id: newTxId(now), patch: { accountId: a.id, date: now, amount: diff, payee: 'Balance adjustment', memo: '', categoryId: a.kind === 'tracking' ? null : cat, review: false } })
    ui.toast(book ? 'Balance adjusted' : 'Account reconciled', s.write(w)); onClose()
  }
  return (
    <Sheet title="Reconcile" sub={a.name} onClose={onClose}>
      <dl><div><dt>Balance in the app today</dt><dd><Money v={own} c={a.currency} /></dd></div></dl>
      {later > 0 && <p className="hint">{later} {later === 1 ? 'entry' : 'entries'} with a later date {later === 1 ? 'is' : 'are'} not included.</p>}
      <Field label="Balance at the bank" hint={reported && bank === bankBalance(reported) ? `Booked balance delivered by the bank on ${dateLabel(delivery!.at.slice(0, 10))}` : own < 0 || a.kind === 'credit' ? 'Enter a debt as a negative amount.' : undefined}><AmountInput id="bank-balance" big value={bank} currency={a.currency} onChange={setBank} /></Field>
      {bank !== null && !diff && <><p className="callout green"><span>Both balances match.</span><Icon name="check" /></p><button className="primary" onClick={() => save(false)}>Confirm for today</button></>}
      {bank !== null && diff !== 0 && <>
        <dl><div className="sum"><dt>Difference</dt><dd><Money v={diff} c={a.currency} /></dd></div></dl>
        {hints.length > 0 && <><h3>Entries that could explain it</h3><ul className="mini">{hints.map(t => <li key={t.id}><button onClick={() => onTx(t)}><span>{t.payee}<small>{dateLabel(t.date)}</small></span><span className="num">{money(t.amount, a.currency)}</span></button></li>)}</ul></>}
        {a.kind !== 'tracking' && <Field label="Category of the adjustment"><CategorySelect id="check-category" data={s.data} value={cat} onChange={setCat} /></Field>}
        <button className="primary" data-enter="off" disabled={a.kind !== 'tracking' && !cat} onClick={() => save(true)}>Enter adjustment of {money(diff, a.currency)}</button></>}
    </Sheet>
  )
}

const percent = (t: string) => { const n = Number(t.trim().replace(',', '.')); return t.trim() && Number.isFinite(n) && n >= 0 && n <= 100 ? n : null }
// Repayment calculation for an account with a debt
function LoanSheet({ account: a, debt, onClose }: { account: Account; debt: number; onClose: () => void }) {
  const s = useStore(), ui = useUi(), c = a.currency, [text, setText] = useState(a.loan ? String(a.loan.rate) : ''), [payment, setPayment] = useState<number | null>(a.loan?.payment ?? null), [extra, setExtra] = useState<number | null>(a.loan?.extra ?? null)
  const rate = percent(text), ready = rate !== null && !!payment && debt > 0, plan = { rate: rate ?? 0, payment: payment ?? 0, extra: extra ?? 0 }
  const r = useMemo(() => (ready ? repay(debt, plan) : null), [debt, rate, payment, extra]), base = useMemo(() => (ready && extra ? repay(debt, { ...plan, extra: 0 }) : null), [debt, rate, payment, extra]), now = monthOf(today())
  const span = (n: number) => { const y = Math.floor(n / 12), m = n % 12; return [y && `${y} ${y === 1 ? 'year' : 'years'}`, m && `${m} ${m === 1 ? 'month' : 'months'}`].filter(Boolean).join(', ') }
  // At most 24 points, evenly spread over the term, with the last month always included
  const step = r ? Math.max(1, Math.ceil((r.balances.length - 1) / 23)) : 1, points = r?.months ? r.balances.map((v, i) => ({ v, i })).filter(p => p.i % step === 0 || p.i === r.months) : [], interest = rate === null ? 0 : monthlyInterest(debt, rate)
  const keep = () => { s.write([{ kind: 'account', id: a.id, patch: { loan: plan } }]); ui.toast('Loan plan saved', undefined, 'edit'); onClose() }
  const book = () => ui.toast('Interest entered', s.write([{ kind: 'account', id: a.id, patch: { loan: plan } }, { kind: 'tx', id: newTxId(today()), patch: { accountId: a.id, date: today(), amount: -interest, payee: 'Interest', memo: monthLabel(now), categoryId: null } }]))
  return (
    <Sheet title="Loan plan" sub={a.name} onClose={onClose}>
      <dl><div><dt>Current debt</dt><dd className="num">{money(debt, c)}</dd></div></dl>
      <Field label="Interest rate per year, in percent"><input id="loan-rate" inputMode="decimal" autoComplete="off" value={text} onChange={e => setText(e.target.value)} /></Field>
      <div className="pair"><Field label="Payment per month"><AmountInput id="loan-payment" value={payment} currency={c} onChange={setPayment} /></Field><Field label="Extra per month"><AmountInput id="loan-extra" value={extra} currency={c} onChange={setExtra} /></Field></div>
      {r && r.months === null && <p className="note bad">The payment does not repay the loan. The interest of this month is {money(interest, c)}.</p>}
      {r?.months && <>
        <dl><div className="sum"><dt>Paid off</dt><dd>{monthLabel(addMonths(now, r.months))}</dd></div><div><dt>Remaining term</dt><dd>{span(r.months)}</dd></div><div><dt>Interest until then</dt><dd className="num">{money(r.interest, c)}</dd></div>
          {base && base.months !== null && <div><dt>Saved by the extra payment</dt><dd className="num">{money(base.interest - r.interest, c)}<small>{span(base.months - r.months) || 'same term'}</small></dd></div>}</dl>
        <h3>Remaining debt</h3>
        <Chart months={points.map(p => addMonths(now, p.i))} lines={[{ name: 'Debt', color: 'var(--chart)', values: points.map(p => p.v) }]} axis={v => concealed() ? '' : plain(Math.round(v), c).slice(0, digits(c) ? -3 : undefined)} tip={v => money(v, c)} />
        <p className="hint">Calculated with monthly interest on the remaining debt and a constant rate. Fees and changes of the rate are not included.</p></>}
      <button className="primary" data-missing="Enter interest rate and payment." disabled={rate === null || !payment} onClick={keep}>Save plan</button>
      {ready && interest > 0 && <><button className="plain center" onClick={book}>Enter interest of {money(interest, c)} for {monthLabel(now)}</button><p className="hint">Interest increases the debt in the app. Payments are entered as transfers to this account and can be repeated monthly.</p></>}
    </Sheet>
  )
}
