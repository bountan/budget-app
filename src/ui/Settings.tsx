// Currency, sync, migration, payee rules and backup.
import { useState } from 'react'
import { dateLabel, today } from '../core/dates'
import { decode } from '../core/import'
import { CURRENCIES, money } from '../core/money'
import { INCOME, bySort, live } from '../core/types'
import { YnabResult, isPlan, isRegister, readYnab } from '../core/ynab'
import { newId, newTxId } from '../data/store'
import { appearance, setAppearance } from './theme'
import { CategorySelect, Field, Icon, Segments, Services, Sheet, useServices, useStore, useUi } from './kit'

type Page = 'main' | 'sync' | 'ynab' | 'rules' | 'backup'
const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

export function Settings({ onClose }: { onClose: () => void }) {
  const s = useStore(), sv = useServices(), b = s.budget(), [mode, setMode] = useState(appearance()), [page, setPage] = useState<Page>('main'), used = [...new Set(live(s.data.account).map(a => a.currency))].filter(c => c !== b.currency), sync = sv?.sync.state
  const link = (p: Page, title: string, text = '') => <li><button onClick={() => setPage(p)}><span className="name">{title}{text && <small>{text}</small>}</span><Icon name="right" /></button></li>
  if (page !== 'main') return (
    <Sheet title={{ sync: 'Sync', ynab: 'Import from YNAB', rules: 'Payee rules', backup: 'Backup' }[page]} onClose={onClose} action={<button className="icon-button" aria-label="Back to settings" onClick={() => setPage('main')}><Icon name="left" /></button>}>
      {page === 'sync' && sv && <SyncPage sv={sv} />}{page === 'ynab' && <YnabPage />}{page === 'rules' && <Rules />}{page === 'backup' && sv && <BackupPage sv={sv} />}
    </Sheet>)
  return (
    <Sheet title="Settings" onClose={onClose}>
      <Field label="Budget currency" hint="Budget and reports use this currency. Accounts keep their own currency."><select id="budget-currency" value={b.currency} onChange={e => s.write([{ kind: 'settings', id: 'main', patch: { currency: e.target.value } }])}>
        {Object.entries(CURRENCIES).filter(([c]) => c === 'EUR' || s.rates.lastDate(c) || !s.preview).map(([c, n]) => <option key={c} value={c}>{c}: {n}</option>)}</select></Field>
      {used.length > 0 && <><h3>{s.preview ? 'Sample exchange rates' : 'Exchange rates'}</h3><dl>{used.map(c => { const day = [s.rates.lastDate(c), s.rates.lastDate(b.currency)].filter(x => x !== null).sort()[0]; return <div key={c}><dt>1 {c}{day && <small>{dateLabel(day)}</small>}</dt><dd className="num">{s.rates.rate(c, b.currency, today())?.toFixed(4) ?? 'not available'} {b.currency}</dd></div> })}</dl>
        {sv && <>{sv.rateError() && <p className="note bad">{sv.rateError()}</p>}<small>ECB reference rates, published on working days, loaded from frankfurter.dev.</small><button className="plain" onClick={() => sv.refreshRates([], true)}>Update rates now</button></>}</>}
      <div className="field"><span>Appearance</span><Segments label="Appearance" value={mode} onChange={m => { setMode(m); setAppearance(m) }} options={[['system', 'System'], ['light', 'Light'], ['dark', 'Dark']]} /></div>
      <ul className="card">
        {sync && link('sync', 'Sync', !sync.on ? 'Off. Data exists on this device only.' : sync.busy ? 'Running' : sync.error || (sync.at ? `Last ${new Date(sync.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}` : 'On'))}
        {link('rules', 'Payee rules', 'Rename payees and set categories during import')}
        {link('ynab', 'Import from YNAB')}
        {sv && link('backup', 'Backup')}
      </ul>
    </Sheet>
  )
}

function SyncPage({ sv }: { sv: Services }) {
  const s = useStore(), st = sv.sync.state, [repo, setRepo] = useState(''), [token, setToken] = useState(''), [pass, setPass] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false), [leave, setLeave] = useState(false)
  if (st.on) return <>
    <p>{st.busy ? 'Exchange is running.' : st.at ? `Last exchange: ${new Date(st.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}` : 'No exchange yet.'}</p>
    {st.error && <p className="note bad">{st.error}</p>}
    <button className="primary" disabled={st.busy} onClick={() => sv.sync.run()}>Sync now</button>
    {leave ? <div className="panel"><p>The token and key are removed from this device. All data stays on the device and in the repository. This is also the way to enter a new token.</p><button className="danger" onClick={() => sv.sync.disconnect()}>Disconnect</button></div> : <button className="plain" onClick={() => setLeave(true)}>Disconnect this device</button>}
  </>
  const name = repo.trim().replace(/^https:\/\/github\.com\//, '').replace(/(\.git)?\/?$/, ''), ok = /^[\w.-]+\/[\w.-]+$/.test(name) && token.trim() && pass.length >= 12
  const go = async () => {
    setBusy(true); setError('')
    try { await sv.sync.connect(name, token.trim(), pass); if (!s.data.settings.size) s.write([{ kind: 'settings', id: 'main', patch: { currency: 'DKK' } }]); setToken(''); setPass('') } catch (e) { setError(message(e)) }
    setBusy(false)
  }
  return <form onSubmit={e => { e.preventDefault(); if (ok && !busy) go() }}>
    <p>Data is encrypted on this device and stored in a private GitHub repository. The setup guide describes how to create repository and token.</p>
    <Field label="Data repository"><input id="repo" autoCapitalize="none" autoCorrect="off" placeholder="name/budget-data" value={repo} onChange={e => setRepo(e.target.value)} /></Field>
    <Field label="Access token" hint="Fine-grained token for this repository only, with Contents: Read and write."><input id="token" type="password" autoComplete="off" value={token} onChange={e => setToken(e.target.value)} /></Field>
    <Field label="Passphrase" hint="At least 12 characters, the same on every device. It cannot be recovered."><input id="passphrase" type="password" autoComplete="off" value={pass} onChange={e => setPass(e.target.value)} /></Field>
    {error && <p className="note bad">{error}</p>}
    <button className="primary" disabled={!ok || busy}>{busy ? 'Connecting' : 'Connect'}</button>
  </form>
}

function YnabPage() {
  const s = useStore(), cur = s.budget().currency, [reg, setReg] = useState(''), [plan, setPlan] = useState(''), [error, setError] = useState(''), [done, setDone] = useState<YnabResult | null>(null), filled = live(s.data.tx).length > 0
  const load = async (files: FileList | null) => {
    setError('')
    for (const f of files ?? []) { const t = decode(new Uint8Array(await f.arrayBuffer())); if (isRegister(t)) setReg(t); else if (isPlan(t)) setPlan(t); else setError(`${f.name} is not a register or plan file from YNAB.`) }
  }
  const run = () => { const r = readYnab(reg, plan || null, cur, newId, newTxId); if (!r.transactions) return setError('No transactions could be read.'); s.write([{ kind: 'settings', id: 'main', patch: { currency: cur } }, ...r.changes]); setDone(r) }
  if (done) return <><p>{done.transactions} transactions and {done.categories} categories imported.{done.failed > 0 && ` ${done.failed} lines could not be read.`}{done.openTransfers > 0 && ` ${done.openTransfers} transfers have no counterpart and appear without category.`}</p>
    <h3>Balances to compare with YNAB</h3><dl>{done.balances.map(b => <div key={b.name}><dt>{b.name}</dt><dd className="num">{money(b.amount, cur)}</dd></div>)}</dl><p>Accounts without any category were set to the type Tracking. Goals are not part of a YNAB export and are set again in the budget.</p></>
  if (filled) return <p className="note">The migration requires an empty budget. Single accounts can be filled with the bank file import.</p>
  return <>
    <p>YNAB exports a ZIP file. After unpacking, both CSV files can be selected here: the register with all transactions and the plan with assigned amounts.</p>
    <Field label="Register and plan" hint={`All amounts are read in the budget currency, ${cur}.`}><input id="ynab-files" type="file" multiple onChange={e => load(e.target.files)} /></Field>
    <p>{reg ? 'Register loaded.' : 'Register missing.'} {plan ? 'Plan loaded.' : 'Plan missing: without it, no assigned amounts are imported.'}</p>
    {error && <p className="note bad">{error}</p>}
    <button className="primary" disabled={!reg} onClick={run}>Import</button>
  </>
}

function Rules() {
  const s = useStore(), ui = useUi(), rules = live(s.data.rule).sort(bySort), [contains, setContains] = useState(''), [payee, setPayee] = useState(''), [cat, setCat] = useState<string | null>(null)
  return <>
    <p>The first rule whose text occurs in payee or memo applies. Without a rule, the last category of the payee is used.</p>
    {rules.map(r => <div className="rule" key={r.id}><span className="name">Contains "{r.contains}"<small>{[r.payee && `Payee ${r.payee}`, r.categoryId && (r.categoryId === INCOME ? 'Ready to budget' : s.data.category.get(r.categoryId)?.name)].filter(Boolean).join(', ')}</small></span><button className="icon-button" aria-label="Delete rule" onClick={() => ui.toast('Rule deleted', s.write([{ kind: 'rule', id: r.id, patch: { deleted: true } }]))}><Icon name="close" /></button></div>)}
    <div className="panel"><Field label="Text contains"><input id="rule-text" value={contains} onChange={e => setContains(e.target.value)} /></Field><Field label="Rename payee to"><input id="rule-payee" value={payee} onChange={e => setPayee(e.target.value)} /></Field><Field label="Category"><CategorySelect id="rule-category" data={s.data} value={cat} onChange={setCat} /></Field>
      <button className="primary" disabled={!contains.trim() || (!payee.trim() && !cat)} onClick={() => { s.write([{ kind: 'rule', id: newId(), patch: { contains: contains.trim(), payee: payee.trim(), categoryId: cat, sort: rules.length ? rules.at(-1)!.sort + 1 : 0 } }]); setContains(''); setPayee(''); setCat(null) }}>Add rule</button></div>
  </>
}

function BackupPage({ sv }: { sv: Services }) {
  const [text, setText] = useState(''), [note, setNote] = useState('')
  const save = async () => {
    const f = new File([sv.backend.backup()], `budget-${today()}.json`, { type: 'application/json' })
    // Installed iPhone apps save files through the share menu
    if (navigator.maxTouchPoints > 1 && navigator.canShare?.({ files: [f] })) { try { await navigator.share({ files: [f] }) } catch (e) { if ((e as Error).name !== 'AbortError') setNote(message(e)) } return }
    const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000)
  }
  return <>
    <p>The backup file contains all data in readable form. It does not contain the token or the passphrase.</p>
    <button className="primary" onClick={save}>Save backup file</button>
    <Field label="Restore from file"><input id="backup-file" type="file" onChange={async e => { setNote(''); setText((await e.target.files?.[0]?.text()) ?? '') }} /></Field>
    {text && <button className="danger" onClick={() => { try { sv.backend.restore(text); setText(''); setNote('Backup restored.') } catch (e) { setNote(message(e)) } }}>Replace all current data with this backup</button>}
    {note && <p className="note">{note}</p>}
  </>
}
