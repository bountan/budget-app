// List of budgets: open, create, rename and delete.
import { useState } from 'react'
import { MAIN, currencyLabel, group } from '../core/money'
import { live } from '../core/types'
import { Change } from '../data/store'
import { Field, Icon, Services, useStore } from './kit'

const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

export function BudgetsPage({ sv, onBackup }: { sv: Services; onBackup: () => Promise<void> }) {
  const s = useStore(), { list, id } = sv.backend, items = list.items(), own = list.name(id), [name, setName] = useState(own), [form, setForm] = useState(false), [fresh, setFresh] = useState(''), [currency, setCurrency] = useState(s.budget().currency), [copy, setCopy] = useState(false), [leave, setLeave] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const act = async (f: () => Promise<unknown>) => { setBusy(true); setError(''); try { await f() } catch (e) { setError(message(e)); setBusy(false) } }
  // The budgets are stored separately, so copied records can keep their ids
  const copied = (): Change[] => (['group', 'category', 'rule'] as const).flatMap(kind => live(s.data[kind] as Map<string, { id: string; deleted?: boolean }>).map(({ id, ...patch }) => ({ kind, id, patch })))
  const create = () => act(() => sv.budgets.create(fresh.trim(), [{ kind: 'settings', id: 'main', patch: { currency } }, ...(copy ? copied() : [])]))
  return <>
    <ul className="card budgets">{items.map(b => <li key={b.id}><button aria-current={b.id === id ? 'true' : undefined} disabled={busy} onClick={() => b.id !== id && act(() => sv.budgets.open(b.id))}><span className="name">{b.name}</span><Icon name={b.id === id ? 'check' : 'right'} /></button></li>)}</ul>
    {error && <p className="note bad">{error}</p>}
    {form ? <form className="panel" onSubmit={e => { e.preventDefault(); if (!busy) fresh.trim() ? create() : setError('Enter a name.') }}>
      <Field label="Name"><input id="new-budget" autoFocus autoComplete="off" value={fresh} onChange={e => setFresh(e.target.value)} /></Field>
      <Field label="Budget currency"><select id="new-currency" value={currency} onChange={e => setCurrency(e.target.value)}>{MAIN.map(c => <option key={c} value={c}>{currencyLabel(c)}</option>)}</select></Field>
      <label className="switch"><input id="new-copy" type="checkbox" checked={copy} onChange={e => setCopy(e.target.checked)} /><span>Copy categories, goals and payee rules from {own}</span></label>
      <button className="primary" disabled={busy}>Create budget</button></form>
      : <button className="wide-button" onClick={() => setForm(true)}><Icon name="plus" />New budget</button>}
    <h3>Open budget</h3>
    <form onSubmit={e => { e.preventDefault(); if (name.trim() && name.trim() !== own) list.rename(id, name.trim()).then(() => s.refresh(), x => setError(message(x))) }}>
      <Field label="Name"><input id="budget-name" autoComplete="off" value={name} onChange={e => setName(e.target.value)} /></Field>
      {name.trim() && name.trim() !== own && <button className="primary">Save name</button>}</form>
    {items.length > 1 && (leave ? <div className="panel"><p>{own} with {live(s.data.account).length} accounts and {group(String(live(s.data.tx).length))} transactions is deleted on all devices. This cannot be undone.</p>
      <button className="plain" onClick={() => act(async () => { await onBackup(); setBusy(false) })}><Icon name="note" />Save a backup first</button>
      <button className="danger" disabled={busy} onClick={() => act(() => sv.budgets.remove(id))}>Delete {own}</button></div>
      : <button className="plain" onClick={() => setLeave(true)}>Delete this budget</button>)}
  </>
}
