// Currency, sync, migration, payee rules and backup.
import { useMemo, useState } from 'react'
import { dateLabel, today } from '../core/dates'
import { decode } from '../core/import'
import { MAIN, currencyLabel, group, money } from '../core/money'
import { AccountKind, INCOME, bySort, live } from '../core/types'
import { YnabAccount, YnabResult, isPlan, isRegister, readYnab } from '../core/ynab'
import { isZip, unzip } from '../core/zip'
import { Change, newId, newTxId } from '../data/store'
import { SCHEMES, appearance, scheme, setAppearance, setScheme } from './theme'
import { ICONS, SEASONS, Season, seasonOf, icon, iconPage, iconUrl, setIcon } from './icons'
import { BankPage, bankLabel } from './Bank'
import { LockPage, lockLabel } from './Lock'
import { OwnData } from '../data/sync'
import { CategorySelect, Field, Icon, Segments, Services, Sheet, saveFile, useServices, useStore, useUi } from './kit'

export type Page = 'main' | 'sync' | 'ynab' | 'rules' | 'backup' | 'icon' | 'lock' | 'bank'
const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

export function Settings({ onClose, start = 'main' }: { onClose: () => void; start?: Page }) {
  const s = useStore(), sv = useServices(), b = s.budget(), [mode, setMode] = useState(appearance()), [look, setLook] = useState(scheme()), [page, setPage] = useState<Page>(start), used = [...new Set(live(s.data.account).map(a => a.currency))].filter(c => c !== b.currency), sync = sv?.sync.state
  const link = (p: Page, title: string, text = '') => <li><button onClick={() => setPage(p)}><span className="name">{title}{text && <small>{text}</small>}</span><Icon name="right" /></button></li>
  const pick = (p: Partial<typeof look>) => { const v = { ...look, ...p }; setLook(v); setScheme(v) }
  if (page !== 'main') return (
    <Sheet title={{ sync: 'Sync', ynab: 'Import from YNAB', rules: 'Payee rules', backup: 'Backup', icon: 'App icon', lock: 'App lock', bank: 'Bank connection' }[page]} onClose={onClose} action={<button className="icon-button" aria-label="Back to settings" onClick={() => setPage('main')}><Icon name="left" /></button>}>
      {page === 'sync' && sv && <SyncPage sv={sv} />}{page === 'ynab' && <YnabPage />}{page === 'rules' && <Rules />}{page === 'icon' && <IconPage />}{page === 'lock' && <LockPage />}{page === 'bank' && sv && <BankPage sv={sv} onSync={() => setPage('sync')} />}{page === 'backup' && sv && <BackupPage sv={sv} />}
    </Sheet>)
  return (
    <Sheet title="Settings" onClose={onClose}>
      <Field label="Budget currency" hint="Budget and reports use this currency. Accounts keep their own currency."><select id="budget-currency" value={b.currency} onChange={e => s.write([{ kind: 'settings', id: 'main', patch: { currency: e.target.value } }])}>
        {(MAIN.includes(b.currency) ? MAIN : [...MAIN, b.currency]).map(c => <option key={c} value={c}>{currencyLabel(c)}</option>)}</select></Field>
      {used.length > 0 && <><h3>{s.preview ? 'Sample exchange rates' : 'Exchange rates'}</h3><dl>{used.map(c => { const day = [s.rates.lastDate(c), s.rates.lastDate(b.currency)].filter(x => x !== null).sort()[0]; return <div key={c}><dt>1 {c}{day && <small>{dateLabel(day)}</small>}</dt><dd className="num">{s.rates.rate(c, b.currency, today())?.toFixed(4) ?? 'not available'} {b.currency}</dd></div> })}</dl>
        {sv && <>{sv.rateError() && <p className="note bad">{sv.rateError()}</p>}<small>ECB reference rates, published on working days, loaded from frankfurter.dev.</small><button className="plain" onClick={() => sv.refreshRates([], true)}>Update rates now</button></>}</>}
      <div className="field"><span>Appearance</span><Segments label="Appearance" value={mode} onChange={m => { setMode(m); setAppearance(m) }} options={[['system', 'System'], ['light', 'Light'], ['dark', 'Dark']]} /></div>
      <div className="field"><span>Color scheme</span><div className="swatches" role="group" aria-label="Color scheme">{SCHEMES.map(([name, color]) => <button key={name} aria-label={name} title={name} aria-pressed={look.color === color} style={{ background: color }} onClick={() => pick({ color })}>{look.color === color && <Icon name="check" />}</button>)}
        <label className={`swatch-own ${SCHEMES.some(x => x[1] === look.color) ? '' : 'on'}`} title="Own color"><Icon name="plus" /><input type="color" aria-label="Own color" value={look.color} onChange={e => pick({ color: e.target.value })} /></label></div></div>
      <div className="field"><span>Background</span><Segments label="Background" value={look.ground} onChange={ground => pick({ ground })} options={[['warm', 'Warm'], ['neutral', 'Neutral'], ['tinted', 'Tinted']]} /><small>Appearance and colors apply to this device only.</small></div>
      <ul className="card">
        {sync && link('sync', 'Sync', !sync.on ? 'Off. Data exists on this device only.' : sync.busy ? 'Running' : sync.offline ? 'Offline. Changes are stored on this device.' : sync.error || (sync.at ? `Last ${new Date(sync.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}` : 'On'))}
        {sv && link('bank', 'Bank connection', bankLabel(sv))}
        {sv && link('icon', 'App icon', ICONS.find(i => i.id === icon())!.name)}
        {sv && link('lock', 'App lock', lockLabel())}
        {link('rules', 'Payee rules', 'Rename payees and set categories during import')}
        {link('ynab', 'Import from YNAB', 'Complete budget with accounts, categories and transactions')}
        {sv && link('backup', 'Backup')}
      </ul>
    </Sheet>
  )
}

function SyncPage({ sv }: { sv: Services }) {
  const s = useStore(), st = sv.sync.state, [repo, setRepo] = useState(''), [token, setToken] = useState(''), [pass, setPass] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false), [leave, setLeave] = useState(false), [renew, setRenew] = useState(false), [own, setOwn] = useState(false), waiting = sv.backend.dirty.size > 0
  const change = async () => { setBusy(true); setError(''); try { await sv.sync.renew(token.trim()); setToken(''); setRenew(false) } catch (e) { setError(message(e)) } setBusy(false) }
  if (st.on) return <>
    <p>{st.busy ? 'Exchange is running.' : st.at ? `Last exchange: ${new Date(st.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}` : 'No exchange yet.'}</p>
    {st.offline ? <p className="note">{st.error}</p> : st.error ? <p className="note bad">{st.error}</p> : <p className="hint">{waiting ? 'Changes are waiting for the upload.' : 'All changes of this device are uploaded.'}</p>}
    <button className="primary" disabled={st.busy} onClick={() => sv.sync.run()}>Sync now</button>
    {renew ? <form className="panel" onSubmit={e => { e.preventDefault(); if (token.trim() && !busy) change() }}><Field label="New access token"><input id="new-token" type="password" autoComplete="off" value={token} onChange={e => setToken(e.target.value)} /></Field>{error && <p className="note bad">{error}</p>}<button className="primary" disabled={!token.trim() || busy}>{busy ? 'Checking' : 'Use this token'}</button></form> : <button className="plain" onClick={() => setRenew(true)}>Enter a new token</button>}
    {leave ? <div className="panel"><p>The token and key are removed from this device. All data stays on the device and in the repository.</p><button className="danger" onClick={() => sv.sync.disconnect()}>Disconnect</button></div> : <button className="plain" onClick={() => setLeave(true)}>Disconnect this device</button>}
  </>
  const name = repo.trim().replace(/^https:\/\/github\.com\//, '').replace(/(\.git)?\/?$/, ''), ok = /^[\w.-]+\/[\w.-]+$/.test(name) && token.trim() && pass.length >= 12
  const go = async (mode?: 'merge' | 'replace') => {
    setBusy(true); setError('')
    try { await sv.sync.connect(name, token.trim(), pass, mode); if (!s.data.settings.has('main')) s.write([{ kind: 'settings', id: 'main', patch: { currency: 'DKK' } }]); setToken(''); setPass(''); setOwn(false) } catch (e) { if (e instanceof OwnData) setOwn(true); else setError(message(e)) }
    setBusy(false)
  }
  return <form onSubmit={e => { e.preventDefault(); if (ok && !busy) go() }}>
    <p>Data is encrypted on this device and stored in a private GitHub repository. The setup guide describes how to create repository and token.</p>
    <Field label="Data repository"><input id="repo" autoCapitalize="none" autoCorrect="off" placeholder="name/budget-data" value={repo} onChange={e => setRepo(e.target.value)} /></Field>
    <Field label="Access token" hint="Fine-grained token for this repository only, with Contents: Read and write."><input id="token" type="password" autoComplete="off" value={token} onChange={e => setToken(e.target.value)} /></Field>
    <Field label="Passphrase" hint="At least 12 characters, the same on every device. It cannot be recovered."><input id="passphrase" type="password" autoComplete="off" value={pass} onChange={e => setPass(e.target.value)} /></Field>
    {error && <p className="note bad">{error}</p>}
    {own ? <div className="panel"><p>This device already contains a budget, and so does the repository.</p>
      <button type="button" className="primary" disabled={!ok || busy} onClick={() => go('replace')}>Use the budget of the repository</button><small>Data that exists only on this device is removed.</small>
      <button type="button" className="plain center" disabled={!ok || busy} onClick={() => go('merge')}>Combine both</button><small>Suitable after disconnecting this device. Separately created accounts and categories appear twice.</small></div>
      : <button className="primary" disabled={!ok || busy}>{busy ? 'Connecting' : 'Connect'}</button>}
  </form>
}

// Icon of the browser tab and of the installed app
function IconPage() {
  const ui = useUi(), [at, setAt] = useState(icon()), [season, setSeason] = useState<Season>(seasonOf(at)), page = iconPage(at), copy = () => navigator.clipboard.writeText(page).then(() => ui.toast('Link copied'), () => ui.toast('The link could not be copied'))
  return <>
    <Segments label="Season" value={season} onChange={setSeason} options={SEASONS.map((x): [Season, string] => [x, x[0].toUpperCase() + x.slice(1)])} />
    <div className="icon-list" role="group" aria-label="App icon">{ICONS.filter(i => seasonOf(i.id) === season).map(i => <button key={i.id} aria-label={i.name} aria-pressed={i.id === at} onClick={() => { setIcon(i.id); setAt(i.id) }}><img src={iconUrl(i.id)} alt="" width="60" height="60" loading="lazy" /><small>{i.name.split(',')[0]}</small></button>)}</div>
    <p className="hint">The browser tab changes at once. An app installed on a computer takes over the icon later or after a new installation.</p>
    <h3>iPhone</h3>
    <p className="hint">An installed app keeps its icon. A different icon needs a new installation, which starts empty:</p>
    <ol className="steps"><li>Check under Sync that all changes are sent. Without sync, save a backup file first.</li><li>Copy the link and open it in Safari.</li><li>Choose Share, "Add to Home Screen".</li><li>Open the new app and connect Sync with the same repository, token and passphrase, or restore the backup.</li><li>Delete the old app only when the budget is complete in the new one. Deleting it removes its data from the phone.</li></ol>
    <button className="primary" onClick={copy}>Copy link for this icon</button><small className="page-link">{page}</small>
  </>
}

// Offers the backup file for saving
async function saveBackup(sv: Services) {
  await saveFile(`budget-${today()}.json`, await sv.backend.backup(), 'application/json')
}

const KINDS: [AccountKind, string][] = [['cash', 'Budget'], ['credit', 'Credit card'], ['tracking', 'Tracking']]
// Complete YNAB budget: files, overview with account settings, import
function YnabPage() {
  const s = useStore(), sv = useServices(), [cur, setCur] = useState(s.budget().currency), [reg, setReg] = useState(''), [plan, setPlan] = useState(''), [error, setError] = useState(''), [done, setDone] = useState<YnabResult | null>(null), [chosen, setChosen] = useState<Record<string, Partial<YnabAccount>>>({}), [replace, setReplace] = useState(false), old = { accounts: live(s.data.account).length, tx: live(s.data.tx).length, categories: live(s.data.category).length }, filled = old.accounts + old.tx + old.categories > 0
  const found = useMemo(() => (reg ? readYnab(reg, plan || null, cur, newId, newTxId, chosen) : null), [reg, plan, cur, chosen]), choices = MAIN.includes(cur) ? MAIN : [...MAIN, cur]
  const load = async (files: FileList | null) => {
    setError('')
    try {
      const all: { name: string; bytes: Uint8Array }[] = []
      for (const f of files ?? []) { const bytes = new Uint8Array(await f.arrayBuffer()); if (isZip(bytes)) all.push(...await unzip(bytes)); else all.push({ name: f.name, bytes }) }
      const texts = all.filter(f => !/(^|\/)(\.|__MACOSX)/.test(f.name)).map(f => ({ name: f.name, text: decode(f.bytes) })), r = texts.find(f => isRegister(f.text)), p = texts.find(f => isPlan(f.text)), wrong = texts.find(f => !isRegister(f.text) && !isPlan(f.text))
      if (r) setReg(r.text)
      if (p) setPlan(p.text)
      if (!r && !p && wrong) setError(`${wrong.name} is not a register or plan file from YNAB.`)
    } catch (e) { setError(message(e)) }
  }
  const run = () => {
    if (!found?.transactions) return setError('No transactions could be read.')
    const gone: Change[] = replace ? (['account', 'group', 'category', 'tx', 'assign', 'rule', 'schedule'] as const).flatMap(kind => live(s.data[kind] as Map<string, { id: string; deleted?: boolean }>).map(x => ({ kind, id: x.id, patch: { deleted: true } }))).concat([...s.data.settings.values()].filter(x => x.id !== 'main' && x.note).map(x => ({ kind: 'settings' as const, id: x.id, patch: { note: '' } } as never))) : []
    s.write([{ kind: 'settings', id: 'main', patch: { currency: cur } }, ...gone, ...found.changes]); setDone(found)
  }
  const set = (name: string, p: Partial<YnabAccount>) => setChosen({ ...chosen, [name]: { ...chosen[name], ...p } })
  if (done) return <><p>{group(String(done.transactions))} transactions, {done.categories} categories and {group(String(done.assignments))} budgeted amounts imported.{done.failed > 0 && ` ${done.failed} lines could not be read.`}{done.openTransfers > 0 && ` ${done.openTransfers} transfers have no counterpart and appear without category.`}</p>
    <h3>Balances to compare with YNAB</h3><dl>{done.balances.map(b => <div key={b.name}><dt>{b.name}</dt><dd className="num">{money(b.amount, b.currency)}</dd></div>)}</dl></>
  return <>
    <p>In the YNAB web app, open the menu at the top left and choose "Export Plan". The downloaded ZIP file can be selected here without unpacking it.</p>
    <Field label="YNAB export" hint="ZIP file, or the register and plan CSV files together"><input id="ynab-files" type="file" multiple accept=".zip,.csv,application/zip,text/csv" onChange={e => load(e.target.files)} /></Field>
    <Field label="Budget currency in YNAB"><select id="ynab-currency" value={cur} onChange={e => { setCur(e.target.value); setChosen({}) }}>{choices.map(c => <option key={c} value={c}>{currencyLabel(c)}</option>)}</select></Field>
    {error && <p className="note bad">{error}</p>}
    {plan && !reg && <p className="note">The register file with the transactions is missing.</p>}
    {found && <>
      <h3>Found in the file</h3>
      <dl><div><dt>Period</dt><dd>{found.first ? `${dateLabel(found.first)} to ${dateLabel(found.last)}` : 'No transactions'}</dd></div><div><dt>Transactions</dt><dd className="num">{group(String(found.transactions))}</dd></div><div><dt>Categories</dt><dd className="num">{found.categories} in {found.groups} groups</dd></div><div><dt>Budgeted amounts</dt><dd className="num">{plan ? group(String(found.assignments)) : 'Plan file missing'}</dd></div>{found.failed > 0 && <div><dt>Unreadable lines</dt><dd className="num">{found.failed}</dd></div>}</dl>
      <h3>Accounts</h3>
      <ul className="ynab-accounts">{found.balances.map(b => <li key={b.name}><span className="name">{b.name}<small className="num">{money(b.amount, b.currency)}</small></span><select aria-label={`Type of ${b.name}`} value={b.kind} onChange={e => set(b.name, { kind: e.target.value as AccountKind })}>{KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select><select aria-label={`Currency of ${b.name}`} value={b.currency} onChange={e => set(b.name, { currency: e.target.value })}>{choices.map(c => <option key={c}>{c}</option>)}</select></li>)}</ul>
      <p className="hint">YNAB exports one currency only. Another currency is correct only for accounts whose amounts were typed into YNAB in that currency. The numbers stay the same and are not converted.</p>
      <p className="hint">Not contained in a YNAB export: goals, scheduled transactions and closed accounts as such.</p>
      {filled && <div className="panel"><p>The current budget contains {old.accounts} accounts, {old.categories} categories and {group(String(old.tx))} transactions. The import replaces them, on all synced devices.</p>
        {sv && <button className="plain" onClick={() => saveBackup(sv).catch(e => setError(message(e)))}><Icon name="note" />Save a backup first</button>}
        <label className="switch"><input id="ynab-replace" type="checkbox" checked={replace} onChange={e => setReplace(e.target.checked)} /><span>Replace the current data</span></label></div>}
      <button className="primary" disabled={!found.transactions || (filled && !replace)} onClick={run}>Import budget</button></>}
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
  const save = () => saveBackup(sv).catch(e => setNote(message(e)))
  return <>
    <p>The backup file contains all data in readable form, including the receipt photos stored on this device. It does not contain the token, the passphrase or the bank connection.</p>
    <button className="primary" onClick={save}>Save backup file</button>
    <Field label="Restore from file"><input id="backup-file" type="file" onChange={async e => { setNote(''); setText((await e.target.files?.[0]?.text()) ?? '') }} /></Field>
    {text && <button className="danger" onClick={async () => { try { await sv.backend.restore(text); setText(''); setNote('Backup restored.') } catch (e) { setNote(message(e)) } }}>Replace all current data with this backup</button>}
    {note && <p className="note">{note}</p>}
  </>
}
