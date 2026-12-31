// Account overview, details and editing.
import { useState } from 'react'
import { convert } from '../core/budget'
import { today } from '../core/dates'
import { CURRENCIES, money } from '../core/money'
import { Account, AccountKind, INCOME, Tx, bySort, live } from '../core/types'
import { Change, newId, newTxId } from '../data/store'
import { AmountInput, Field, Icon, Money, Sheet, useStore, useUi } from './kit'
import { TxList } from './Transactions'

const KIND: Record<AccountKind, string> = { cash: 'Cash', credit: 'Credit', tracking: 'Tracking' }

export function Accounts({ open, setOpen, onTx, onImport }: { open: string | null; setOpen: (id: string | null) => void; onTx: (t: Tx) => void; onImport?: (accountId: string) => void }) {
  const s = useStore(), b = s.budget(), [edit, setEdit] = useState<Account | 'new' | null>(null), all = live(s.data.account).sort(bySort), a = open ? s.data.account.get(open) : null
  const value = (x: Account) => convert(b.balances.get(x.id) ?? 0, x.currency, b.currency, today(), s.rates)
  if (a && !a.deleted) {
    const cleared = live(s.data.tx).filter(t => t.accountId === a.id && t.cleared).reduce((n, t) => n + t.amount, 0), total = b.balances.get(a.id) ?? 0
    return (
      <main>
        <div className="bar"><button className="icon-button" aria-label="Back to accounts" onClick={() => setOpen(null)}><Icon name="left" /></button><h1>{a.name}</h1></div>
        <div className="balance"><div><b className="num">{money(total, a.currency)}</b><small>{a.currency !== b.currency ? `${money(value(a), b.currency)} at the latest rate` : 'Balance'}</small></div><div><b className="num">{money(cleared, a.currency)}</b><small>Cleared</small></div><div><b className="num">{money(total - cleared, a.currency)}</b><small>Not cleared</small></div></div>
        <div className="toolbar">{onImport && <button className="tool text" onClick={() => onImport(a.id)}><Icon name="note" />Import bank file</button>}<button className="tool text" onClick={() => setEdit(a)}><Icon name="edit" />Edit account</button></div>
        <TxList accountId={a.id} onOpen={onTx} />
        {edit && <AccountSheet account={a} onClose={() => setEdit(null)} />}
      </main>
    )
  }
  const block = (title: string, list: Account[]) => list.length > 0 && (
    <section key={title}><div className="section"><h2>{title}</h2><Money v={list.reduce((n, x) => n + value(x), 0)} c={b.currency} /></div>
      <ul className="card">{list.map(x => <li key={x.id}><button onClick={() => setOpen(x.id)}><span className="name">{x.name}<small>{x.currency}</small></span><span className="num right">{money(b.balances.get(x.id) ?? 0, x.currency)}{x.currency !== b.currency && <small>{money(value(x), b.currency)}</small>}</span><Icon name="right" /></button></li>)}</ul></section>)
  return (
    <main>
      <h1 className="title">Accounts</h1>
      {all.length > 0 && <div className="balance"><div><b className="num">{money(all.reduce((n, x) => n + value(x), 0), b.currency)}</b><small>Net worth</small></div></div>}
      {!all.length && <p className="empty">No accounts yet.</p>}
      {(Object.keys(KIND) as AccountKind[]).map(k => block(KIND[k], all.filter(x => x.kind === k && !x.closed)))}
      {block('Closed', all.filter(x => x.closed))}
      <button className="wide-button" onClick={() => setEdit('new')}><Icon name="plus" />Add account</button>
      {edit && <AccountSheet onClose={() => setEdit(null)} />}
    </main>
  )
}

export function AccountSheet({ account, onClose }: { account?: Account; onClose: () => void }) {
  const s = useStore(), ui = useUi(), [name, setName] = useState(account?.name ?? ''), [currency, setCurrency] = useState(account?.currency ?? s.budget().currency), [kind, setKind] = useState<AccountKind>(account?.kind ?? 'cash'), [start, setStart] = useState<number | null>(null)
  const used = !!account && live(s.data.tx).some(t => t.accountId === account.id)
  const save = () => {
    const id = account?.id ?? newId(), changes: Change[] = [{ kind: 'account', id, patch: { name: name.trim(), currency, kind, ...(account ? {} : { sort: s.data.account.size }) } }]
    if (!account && start) changes.push({ kind: 'tx', id: newTxId(today()), patch: { accountId: id, date: today(), amount: start, payee: 'Opening balance', categoryId: kind === 'tracking' ? null : INCOME, starting: true, cleared: true } })
    s.write(changes); onClose()
  }
  return (
    <Sheet title={account ? 'Edit account' : 'Add account'} onClose={onClose}>
      <Field label="Name"><input id="account-name" value={name} onChange={e => setName(e.target.value)} /></Field>
      <Field label="Currency" hint={used ? 'The currency is fixed once transactions exist.' : 'Totals are converted to the budget currency at the daily ECB rate.'}><select id="account-currency" disabled={used} value={currency} onChange={e => setCurrency(e.target.value)}>{Object.entries(CURRENCIES).filter(([c]) => c === 'EUR' || c === currency || s.rates.lastDate(c) || !s.preview).map(([c, n]) => <option key={c} value={c}>{c}: {n}</option>)}</select></Field>
      <Field label="Type" hint={kind === 'tracking' ? 'Counts toward net worth only.' : 'Balance is part of the plan.'}><select id="account-kind" value={kind} onChange={e => setKind(e.target.value as AccountKind)}><option value="cash">Cash, checking or savings</option><option value="credit">Credit card</option><option value="tracking">Tracking: pension, loan, investment</option></select></Field>
      {!account && <Field label="Balance today" hint={kind === 'credit' ? 'Enter a debt as a negative amount.' : undefined}><AmountInput id="account-start" value={start} currency={currency} onChange={setStart} /></Field>}
      <button className="primary" disabled={!name.trim()} onClick={save}>Save account</button>
      {account && <button className="plain" onClick={() => { s.write([{ kind: 'account', id: account.id, patch: { closed: !account.closed } }]); onClose() }}>{account.closed ? 'Reopen account' : 'Close account'}</button>}
      {account && !used && <button className="danger" onClick={() => { ui.toast(`${account.name} deleted`, s.write([{ kind: 'account', id: account.id, patch: { deleted: true } }])); onClose() }}>Delete account</button>}
    </Sheet>
  )
}
