// Currency, sync, migration, payee rules and backup.
import { CSSProperties, useEffect, useMemo, useState } from 'react'
import { dateLabel, today } from '../core/dates'
import { decode } from '../core/import'
import { MAIN, currencyLabel, group } from '../core/money'
import { money } from './amounts'
import { REPEAT } from '../core/schedule'
import { AccountKind, INCOME, Rule, Schedule, live } from '../core/types'
import { reloadApp } from '../data/update'
import { CurrencyChange, covered } from '../core/currency'
import { cleanPayee, orderedRules, ruleFits } from '../core/payee'
import { Kept, YnabAccount, YnabResult, bankAccounts, convertResult, guessLinks, isPlan, isRegister, keepBank, readYnab } from '../core/ynab'
import { PlanDetail, PlanResult, PlanSummary, missingSchedules, readPlan } from '../core/ynabapi'
import { budgetTables, toWorkbook } from '../core/workbook'
import { isZip, unzip } from '../core/zip'
import { loadPlan, loadPlans } from '../data/ynabapi'
import { Change, newId, newTxId } from '../data/store'
import { PLAIN, SCHEMES, appearance, scheme, setAppearance, setScheme, setTextSize, sideOf, textSize } from './theme'
import { ICONS, SEASONS, Season, seasonOf, icon, iconPage, iconUrl, setIcon } from './icons'
import { BankPage, bankLabel } from './Bank'
import { BudgetsPage } from './Budgets'
import { readNotes, resultNotes } from '../core/fxnote'
import { TagsPage } from './Tags'
import { LockPage, lockLabel } from './Lock'
import { Backend } from '../data/backend'
import { Backup, OwnData } from '../data/sync'
import { CategorySelect, Conceal, Field, Icon, PayeeField, Segments, Services, Sheet, saveFile, useServices, useStore, useUi, useWide } from './kit'

declare const __BUILT__: string
export type Page = 'main' | 'sync' | 'ynab' | 'rules' | 'backup' | 'icon' | 'lock' | 'bank' | 'budgets' | 'tags'
const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

export function Settings({ onClose, onAccount, start = 'main' }: { onClose: () => void; onAccount: () => void; start?: Page }) {
  const s = useStore(), sv = useServices(), b = s.budget(), [mode, setMode] = useState(appearance()), wide = useWide(), [size, setSize] = useState(textSize), [look, setLook] = useState(scheme()), [page, setPage] = useState<Page>(start), used = [...new Set(live(s.data.account).map(a => a.currency))].filter(c => c !== b.currency), sync = sv?.sync.state
  const link = (p: Page, title: string, text = '') => <li><button onClick={() => setPage(p)}><span className="name">{title}{text && <small>{text}</small>}</span><Icon name="right" /></button></li>
  const plain = !look.side && look.color === PLAIN, own = !plain && !SCHEMES.some(x => x[1] === look.side)
  const pick = (p: Partial<typeof look>) => { const v = { ...look, ...p }; setLook(v); setScheme(v) }
  if (page !== 'main') return (
    <Sheet title={{ sync: 'Sync', ynab: 'Import from YNAB', rules: 'Payee names and rules', backup: 'Backup', icon: 'App icon', lock: 'App lock', bank: 'Bank connection', budgets: 'Budgets', tags: 'Tags' }[page]} onClose={onClose} action={<button className="icon-button" aria-label="Back to settings" onClick={() => setPage('main')}><Icon name="left" /></button>}>
      {page === 'sync' && sv && <SyncPage sv={sv} />}{page === 'ynab' && <YnabPage />}{page === 'rules' && <Rules />}{page === 'tags' && <TagsPage />}{page === 'icon' && <IconPage />}{page === 'lock' && <LockPage />}{page === 'bank' && sv && <BankPage sv={sv} onSync={() => setPage('sync')} />}{page === 'budgets' && sv && <BudgetsPage sv={sv} onBackup={() => saveBackup(sv)} />}{page === 'backup' && sv && <BackupPage sv={sv} />}
    </Sheet>)
  return (
    <Sheet title="Settings" onClose={onClose} action={<Conceal />}>
      <Field label="Budget currency" hint="Budget and reports use this currency. Accounts keep their own currency."><select id="budget-currency" value={b.currency} onChange={e => s.write([{ kind: 'settings', id: 'main', patch: { currency: e.target.value } }])}>
        {(MAIN.includes(b.currency) ? MAIN : [...MAIN, b.currency]).map(c => <option key={c} value={c}>{currencyLabel(c)}</option>)}</select></Field>
      {used.length > 0 && <><h3>{s.preview ? 'Sample exchange rates' : 'Exchange rates'}</h3><dl>{used.map(c => { const day = [s.rates.lastDate(c), s.rates.lastDate(b.currency)].filter(x => x !== null).sort()[0]; return <div key={c}><dt>1 {c}{day && <small>{dateLabel(day)}</small>}</dt><dd className="num">{s.rates.rate(c, b.currency, today())?.toFixed(4) ?? 'not available'} {b.currency}</dd></div> })}</dl>
        {sv && <>{sv.rateError() && <p className="note bad">{sv.rateError()}</p>}<small>ECB reference rates, published on working days, loaded from frankfurter.dev.</small><button className="plain" onClick={() => sv.refreshRates([], true)}>Update rates now</button></>}</>}
      <div className="field"><span>Appearance</span><Segments label="Appearance" value={mode} onChange={m => { setMode(m); setAppearance(m) }} options={[['system', 'System'], ['light', 'Light'], ['dark', 'Dark']]} /></div>
      {wide && <div className="field"><span>Text size</span><div className="text-size"><i aria-hidden="true">A</i><input id="text-size" type="range" min={-10} max={10} value={Math.round(size * 10)} aria-label="Text size" aria-valuetext={size < 0 ? 'Smaller' : size ? 'Larger' : 'Standard'} style={{ '--part': `${size * 50 + 50}%` } as CSSProperties} onChange={e => { const v = Number(e.target.value) / 10; setSize(v); setTextSize(v) }} /><i aria-hidden="true">A</i></div></div>}
      <div className="field"><span>Color scheme</span><div className="swatches" role="group" aria-label="Color scheme"><button className="none" aria-label="Plain" title="Plain" aria-pressed={plain} onClick={() => pick({ color: PLAIN, side: undefined })}>{plain && <Icon name="check" />}</button>{SCHEMES.map(([name, color]) => <button key={name} aria-label={name} title={name} aria-pressed={look.side === color} style={{ background: color, color: sideOf(color, false).text === 'light' ? '#111' : '#fff' }} onClick={() => pick({ color, side: color })}>{look.side === color && <Icon name="check" />}</button>)}
        <label className={`swatch-own ${own ? 'on' : ''}`} style={own ? { background: look.color, color: sideOf(look.color, false).text === 'light' ? '#111' : '#fff' } : undefined} title="Own color"><Icon name="plus" /><input type="color" aria-label="Own color" value={look.color} onChange={e => pick({ color: e.target.value, side: e.target.value })} /></label></div></div>
      <div className="field"><span>Background</span><Segments label="Background" value={look.ground} onChange={ground => pick({ ground })} options={[['warm', 'Warm'], ['neutral', 'Neutral'], ['tinted', 'Tinted']]} /><small>Appearance and colors apply to this device only.</small></div>
      <ul className="card">
        {sv && link('budgets', 'Budgets', `Open: ${sv.backend.list.name(sv.backend.id)}`)}
        <li><button onClick={onAccount}><span className="name">Add account</span><Icon name="right" /></button></li>
        {sync && link('sync', 'Sync', !sync.on ? 'Off. Data exists on this device only.' : sync.busy ? 'Running' : sync.offline ? 'Offline. Changes are stored on this device.' : sync.error || (sync.at ? `Last ${new Date(sync.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}` : 'On'))}
        {sv && link('bank', 'Bank connection', bankLabel(sv))}
        {sv && link('icon', 'App icon', ICONS.find(i => i.id === icon())!.name)}
        {sv && link('lock', 'App lock', lockLabel())}
        {link('rules', 'Payee names and rules', 'Rename payees and set categories automatically')}
        {link('tags', 'Tags')}
        <FxNotes />
        {link('ynab', 'Import from YNAB', 'Complete budget with accounts, categories and transactions')}
        {sv && link('backup', 'Backup', sv.sync.copied && `Automatic, last on ${dateLabel(sv.sync.copied)}`)}
      </ul>
      {sv && <div className="version"><small>Version of {new Date(__BUILT__).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</small><button className="plain" onClick={reloadApp}>Reload app</button></div>}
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
  const ui = useUi(), sv = useServices(), [at, setAt] = useState(icon()), [season, setSeason] = useState<Season>(seasonOf(at)), [make, setMake] = useState<((icon: string) => Promise<string>) | null>(null), [mark, setMark] = useState({ icon: '', text: '' }), on = !!sv?.sync.state.on, ready = !!mark.text && mark.icon === at, page = iconPage(at)
  // The link is prepared in advance, because the browser allows copying only directly after a tap
  useEffect(() => { if (on) sv!.sync.links().then(f => setMake(() => f), () => {}) }, [on])
  useEffect(() => { let live = true; make?.(at).then(text => live && setMark({ icon: at, text })); return () => { live = false } }, [make, at])
  const copy = () => navigator.clipboard.writeText(page + (ready ? mark.text : '')).then(() => ui.toast('Link copied'), () => ui.toast('The link could not be copied'))
  return <>
    <Segments label="Season" value={season} onChange={setSeason} options={SEASONS.map((x): [Season, string] => [x, x[0].toUpperCase() + x.slice(1)])} />
    <div className="icon-list" role="group" aria-label="App icon">{ICONS.filter(i => seasonOf(i.id) === season).map(i => <button key={i.id} aria-label={i.name} aria-pressed={i.id === at} onClick={() => { setIcon(i.id); setAt(i.id) }}><img src={iconUrl(i.id)} alt="" width="60" height="60" loading="lazy" /><small>{i.name.split(',')[0]}</small></button>)}</div>
    <p className="hint">The browser tab changes at once. An app installed on a computer takes over the icon later or after a new installation.</p>
    <h3>iPhone</h3>
    <p className="hint">The iPhone keeps the icon of an installed app. The app is added again with the new icon:</p>
    {ready ? <ol className="steps"><li>Copy the link and open it in Safari.</li><li>Choose Share, "Add to Home Screen".</li><li>Open the new app and enter the passphrase.</li><li>Delete the old app only when the budget is complete in the new one.</li></ol>
      : <ol className="steps"><li>{on ? 'Check under Sync that all changes are sent.' : 'Save a backup file, or connect Sync first.'}</li><li>Copy the link and open it in Safari.</li><li>Choose Share, "Add to Home Screen".</li><li>Open the new app and {on ? 'connect Sync with the same repository, token and passphrase' : 'restore the backup'}.</li><li>Delete the old app only when the budget is complete in the new one. Deleting it removes its data from the phone.</li></ol>}
    <button className="primary" onClick={copy}>Copy link for this icon</button><small className="page-link">{ready ? 'The link contains the sync connection in encrypted form and is valid for one day. It is not meant for other people.' : page}</small>
  </>
}

// Offers the backup file for saving
const fileName = (sv: Services, end: string) => { const { list, id } = sv.backend; return `budget-${list.items().length > 1 ? `${list.name(id).toLowerCase().replace(/[^\p{L}\d]+/gu, '-')}-` : ''}${today()}.${end}` }
const saveBackup = async (sv: Services) => saveFile(fileName(sv, 'json'), await sv.backend.backup(), 'application/json')
const saveWorkbook = async (sv: Services) => { const { store: s, list, id } = sv.backend; await saveFile(fileName(sv, 'xlsx'), await toWorkbook(budgetTables(s.data, s.rates, today(), list.name(id))), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') }

const KINDS: [AccountKind, string][] = [['cash', 'Budget'], ['credit', 'Credit card'], ['tracking', 'Tracking']]
// Complete YNAB budget: files, overview with account settings, import
// Offers to read the FX notes of the present budget, as long as there are any
function FxNotes() {
  const s = useStore(), ui = useUi(), r = useMemo(() => readNotes(s.data, s.rates), [s.version]), n = r.changes.length
  if (!n) return null
  return <li><button id="fx-notes" onClick={() => ui.toast(`${n} original ${n === 1 ? 'amount' : 'amounts'} read`, s.write(r.changes))}><span className="name">Read original amounts from FX notes<small>{n} {n === 1 ? 'transaction' : 'transactions'}{r.skipped > 0 && `, ${r.skipped} without a match stay unchanged`}</small></span><Icon name="swap" /></button></li>
}

function YnabPage() {
  const s = useStore(), sv = useServices(), [cur, setCur] = useState(s.budget().currency), [reg, setReg] = useState(''), [plan, setPlan] = useState(''), [error, setError] = useState(''), [done, setDone] = useState<YnabResult & Partial<PlanResult> & { kept?: Kept } | null>(null), [way, setWay] = useState<'api' | 'file'>('api'), [token, setToken] = useState(''), [plans, setPlans] = useState<PlanSummary[] | null>(null), [detail, setDetail] = useState<PlanDetail | null>(null), [busy, setBusy] = useState(false), [links, setLinks] = useState<Record<string, string>>({}), [chosen, setChosen] = useState<Record<string, Partial<YnabAccount>>>({}), [units, setUnits] = useState<Record<string, { currency: string; how: CurrencyChange }>>({}), [replace, setReplace] = useState(false), [target, setTarget] = useState<'replace' | 'new'>('replace'), [title, setTitle] = useState(''), [part, setPart] = useState<'all' | 'plans'>('all'), ui = useUi(), old = { accounts: live(s.data.account).length, tx: live(s.data.tx).length, categories: live(s.data.category).length }, filled = old.accounts + old.tx + old.categories > 0
  const plain = useMemo((): (YnabResult & Partial<PlanResult>) | null => (way === 'api' ? detail && readPlan(detail, newId, newTxId, chosen) : reg ? readYnab(reg, plan || null, cur, newId, newTxId, chosen) : null), [way, detail, reg, plan, cur, chosen])
  const [notes, setNotes] = useState(true), base = useMemo(() => plain && convertResult(plain, cur, units, s.rates), [plain, cur, units, s.rates]), read = useMemo(() => base && resultNotes(base, s.rates), [base, s.rates]), found = notes && read ? read.result : base, choices = MAIN.includes(cur) ? MAIN : [...MAIN, cur]
  const unrated = !!plain && Object.values(units).some(u => u.how === 'convert' && u.currency !== cur && !covered(s.rates, [cur, u.currency], plain.first))
  // Only the repeating transactions, for a budget that was imported from a file
  const open = useMemo(() => (way === 'api' && filled && plain?.schedules ? missingSchedules(plain as PlanResult, s.data, cur) : null), [way, plain, s.version, cur]), some = part === 'plans' && !!open
  const banks = useMemo(() => bankAccounts(s.data), [s.version]), joined = useMemo(() => (found && banks.length ? { ...guessLinks(found, s.data), ...links } : {}), [found, banks, links]), kept = useMemo(() => (found ? keepBank(found, s.data, joined) : null), [found, joined])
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
  // Another currency for an account. The rates back to its first transaction are loaded before the conversion.
  const setUnit = async (name: string, p: Partial<{ currency: string; how: CurrencyChange }>) => {
    const next = { ...(units[name] ?? { currency: cur, how: 'convert' as const }), ...p }
    setUnits({ ...units, [name]: next }); setError('')
    if (next.how === 'convert' && next.currency !== cur && plain && !covered(s.rates, [cur, next.currency], plain.first)) { setBusy(true); await sv?.refreshRates([cur, next.currency], false, plain.first); setBusy(false) }
  }
  // A single budget is loaded at once, several are offered for selection
  const ask = async (f: () => Promise<void>) => { setBusy(true); setError(''); try { await f() } catch (e) { setError(message(e)) } setBusy(false) }
  const take = async (id: string) => { const d = await loadPlan(token.trim(), id); setChosen({}); setUnits({}); setLinks({}); setCur(d.currency_format?.iso_code ?? cur); setDetail(d) }
  const look = () => ask(async () => { setDetail(null); const l = await loadPlans(token.trim()); setPlans(l); if (l.length === 1) await take(l[0].id); else if (!l.length) throw new Error('This YNAB account contains no budget.') })
  const run = () => {
    if (!found?.transactions) return setError('No transactions could be read.')
    const gone: Change[] = replace ? (['account', 'group', 'category', 'tx', 'assign', 'schedule'] as const).flatMap(kind => live(s.data[kind] as Map<string, { id: string; deleted?: boolean }>).map(x => ({ kind, id: x.id, patch: { deleted: true } }))).concat([...s.data.settings.values()].filter(x => x.id !== 'main' && x.note).map(x => ({ kind: 'settings' as const, id: x.id, patch: { note: '' } } as never))) : []
    s.write([{ kind: 'settings', id: 'main', patch: { currency: cur } }, ...gone, ...found.changes, ...(replace && kept ? kept.changes : [])]); setToken(''); setDetail(null); setDone({ ...found, kept: replace && kept ? kept : undefined })
  }
  // A new budget starts without bank entries. They arrive after the bank accounts are assigned there.
  const apart = filled && !!sv && target === 'new', label = title || detail?.name || 'YNAB'
  const create = () => {
    if (!found?.transactions) return setError('No transactions could be read.')
    const equal = found.expected && plain ? plain.balances.filter(b => found.expected![b.name] === b.amount).length : null
    ask(() => sv!.budgets.create(label.trim(), [{ kind: 'settings', id: 'main', patch: { currency: cur } }, ...found.changes], `${group(String(found.transactions))} transactions imported${equal === null ? '' : `, ${equal} of ${found.balances.length} balances equal to YNAB`}`))
  }
  const set = (name: string, p: Partial<YnabAccount>) => setChosen({ ...chosen, [name]: { ...chosen[name], ...p } })
  if (done) return <><p>{group(String(done.transactions))} transactions, {done.categories} categories and {group(String(done.assignments))} budgeted amounts imported.{done.goals !== undefined && ` ${done.goals} goals and ${done.schedules} scheduled transactions were added.`}{done.failed > 0 && ` ${done.failed} lines could not be read.`}{done.openTransfers > 0 && ` ${done.openTransfers} transfers have no counterpart and appear without category.`}</p>
    {!!done.kept && done.kept.merged + done.kept.added > 0 && <p>{done.kept.merged} bank entries were recognized in the YNAB data and joined with it. {done.kept.added} further bank entries were added.</p>}
    {done.notes?.map(n => <p className="hint" key={n}>{n}</p>)}
    <h3>{done.expected ? `Balances compared with YNAB${done.kept?.added ? ', before the added bank entries' : ''}` : 'Balances to compare with YNAB'}</h3><dl>{done.balances.map(b => <div key={b.name}><dt>{b.name}{done.expected && <small>{b.currency !== cur ? `YNAB shows ${money(done.expected[b.name], cur)}` : done.expected[b.name] === b.amount ? 'Equal' : `YNAB shows ${money(done.expected[b.name], b.currency)}`}</small>}</dt><dd className="num">{money(b.amount, b.currency)}</dd></div>)}</dl></>
  return <>
    <Segments label="Source" value={way} onChange={w => { setWay(w); setError(''); setChosen({}); setUnits({}); setLinks({}) }} options={[['api', 'Directly from YNAB'], ['file', 'Export file']]} />
    {way === 'api' && <>
      <p>Loads the complete budget including goals, notes, scheduled transactions and closed accounts. YNAB itself is not changed.</p>
      <ol className="steps"><li>Open the <a target="_blank" rel="noopener" href="https://app.ynab.com/settings/developer">developer settings of YNAB</a> and choose "New Token" under "Personal Access Tokens".</li><li>Copy the token and enter it here. It is used only for this import and is not stored.</li></ol>
      <form onSubmit={e => { e.preventDefault(); if (!busy) token.trim() ? look() : setError('Enter the token.') }}><Field label="Personal access token"><input id="ynab-token" type="password" autoComplete="off" value={token} onChange={e => { setToken(e.target.value); setPlans(null); setDetail(null) }} /></Field><button className={detail ? 'plain' : 'primary'} disabled={busy}>{busy ? 'Loading' : detail ? 'Load again' : 'Load budget'}</button></form>
      {plans && plans.length > 1 && <Field label="Budget"><select id="ynab-plan" disabled={busy} value={detail?.id ?? ''} onChange={e => e.target.value && ask(() => take(e.target.value))}><option value="">Select a budget</option>{plans.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>}</>}
    {way === 'file' && <><p>In the YNAB web app, open the menu at the top left and choose "Export Plan". The downloaded ZIP file can be selected here without unpacking it.</p>
    <Field label="YNAB export" hint="ZIP file, or the register and plan CSV files together"><input id="ynab-files" type="file" multiple accept=".zip,.csv,application/zip,text/csv" onChange={e => load(e.target.files)} /></Field>
    <Field label="Budget currency in YNAB"><select id="ynab-currency" value={cur} onChange={e => { setCur(e.target.value); setChosen({}); setUnits({}) }}>{choices.map(c => <option key={c} value={c}>{currencyLabel(c)}</option>)}</select></Field></>}
    {error && <p className="note bad">{error}</p>}
    {way === 'file' && plan && !reg && <p className="note">The register file with the transactions is missing.</p>}
    {open && <Segments label="Content" value={part} onChange={setPart} options={[['all', 'Complete budget'], ['plans', 'Only repeating transactions']]} />}
    {some && <>{!open.changes.length && <p className="empty">No further repeating transactions in YNAB.</p>}
      <ul className="ynab-plans">{open.changes.map(({ id, patch }) => { const x = patch as unknown as Schedule, a = s.data.account.get(x.accountId)!; return <li key={id}><span className="name">{x.toAccountId ? `Transfer to ${s.data.account.get(x.toAccountId)!.name}` : x.payee}<small>{REPEAT[x.every]}, next {dateLabel(x.start)}</small></span><b className="num">{money(x.amount, x.currency ?? a.currency)}</b></li> })}</ul>
      {open.skipped > 0 && <p className="hint">{open.skipped} not possible: the account does not exist here under the same name, or a transfer is paid from an account in another currency.</p>}
      {found?.notes?.filter(n => /scheduled/.test(n)).map(n => <p className="hint" key={n}>{n}</p>)}
      {open.changes.length > 0 && <button className="primary" data-enter="off" onClick={() => ui.toast(`${open.changes.length} repeating ${open.changes.length === 1 ? 'transaction' : 'transactions'} added`, s.write(open.changes))}>Add {open.changes.length} to this budget</button>}</>}
    {found && !some && <>
      <h3>{way === 'api' ? 'Found in YNAB' : 'Found in the file'}</h3>
      <dl><div><dt>Period</dt><dd>{found.first ? `${dateLabel(found.first)} to ${dateLabel(found.last)}` : 'No transactions'}</dd></div><div><dt>Transactions</dt><dd className="num">{group(String(found.transactions))}</dd></div><div><dt>Categories</dt><dd className="num">{found.categories} in {found.groups} groups</dd></div><div><dt>Budgeted amounts</dt><dd className="num">{plan || way === 'api' ? group(String(found.assignments)) : 'Plan file missing'}</dd></div>{found.goals !== undefined && <><div><dt>Goals</dt><dd className="num">{found.goals}</dd></div><div><dt>Scheduled transactions</dt><dd className="num">{found.schedules}</dd></div></>}{found.failed > 0 && <div><dt>Unreadable lines</dt><dd className="num">{found.failed}</dd></div>}</dl>
      <h3>Accounts</h3>
      <ul className="ynab-accounts">{found.balances.map(b => <li key={b.name}><span className="name">{b.name}<small className="num">{money(b.amount, b.currency)}</small></span><select aria-label={`Type of ${b.name}`} value={b.kind} onChange={e => set(b.name, { kind: e.target.value as AccountKind })}>{KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select><select aria-label={`Currency of ${b.name}`} value={b.currency} disabled={busy} onChange={e => setUnit(b.name, { currency: e.target.value })}>{choices.map(c => <option key={c}>{c}</option>)}</select>
        {b.currency !== cur && <Segments label={`Amounts of ${b.name}`} value={units[b.name]?.how ?? 'convert'} onChange={how => setUnit(b.name, { how })} options={[['convert', `Convert from ${cur}`], ['keep', `Already in ${b.currency}`]]} />}</li>)}</ul>
      {read && read.count > 0 && <label className="switch"><input id="ynab-notes" type="checkbox" checked={notes} onChange={e => setNotes(e.target.checked)} /><span>Read original amounts from {read.count} FX {read.count === 1 ? 'note' : 'notes'}</span></label>}
      {unrated && !busy && <p className="note bad">The exchange rates for the conversion are not available. {sv?.rateError()}</p>}
      {found.notes?.map(n => <p className="hint" key={n}>{n}</p>)}
      {way === 'file' && <p className="hint">Not contained in a YNAB export: goals, repeating transactions and closed accounts as such. Repeating transactions can be added afterwards with "Directly from YNAB".</p>}
      {filled && sv && <><h3>Import into</h3><Segments label="Import into" value={target} onChange={setTarget} options={[['replace', 'This budget'], ['new', 'New budget']]} /></>}
      {apart && <Field label="Name of the new budget"><input id="ynab-name" autoComplete="off" value={title} placeholder={label} onChange={e => setTitle(e.target.value)} /></Field>}
      {!apart && banks.length > 0 && <><h3>Entries from the bank</h3>
        <p className="hint">Bank entries that already exist are compared with the YNAB data by amount, date and similar payee. Equal ones are joined, the others are kept, and the bank connection continues.</p>
        {banks.map(a => { const at = found.balances.find(b => joined[b.name] === a.id)?.name ?? ''; return <Field key={a.id} label={`Bank entries of ${a.name} belong to`}><select aria-label={`YNAB account for ${a.name}`} value={at} onChange={e => setLinks({ ...joined, ...(at ? { [at]: '' } : {}), ...(e.target.value ? { [e.target.value]: a.id } : {}) })}><option value="">No YNAB account: remove them</option>{found.balances.filter(b => b.currency === a.currency).map(b => <option key={b.name}>{b.name}</option>)}</select></Field> })}
        {kept && kept.merged + kept.added > 0 && <p className="callout"><span>{kept.merged} equal {kept.merged === 1 ? 'entry' : 'entries'} will be joined, {kept.added} not in YNAB will be added.</span></p>}</>}
      {filled && !apart && <div className="panel"><p>The current budget contains {old.accounts} accounts, {old.categories} categories and {group(String(old.tx))} transactions. The import replaces them, on all synced devices.</p>
        {sv && <button className="plain" onClick={() => saveBackup(sv).catch(e => setError(message(e)))}><Icon name="note" />Save a backup first</button>}
        <label className="switch"><input id="ynab-replace" type="checkbox" checked={replace} onChange={e => setReplace(e.target.checked)} /><span>Replace the current data</span></label></div>}
      <button className="primary" disabled={busy || unrated || !found.transactions || (filled && !apart && !replace)} data-enter="off" onClick={apart ? create : run}>Import budget</button></>}
  </>
}

function Rules() {
  const s = useStore(), ui = useUi(), rules = orderedRules(s.data), [edit, setEdit] = useState<Rule | null>(null), [contains, setContains] = useState(''), [payee, setPayee] = useState(''), [cat, setCat] = useState<string | null>(null), [also, setAlso] = useState(true)
  const open = (r: Rule | null) => { setEdit(r); setContains(r ? (r.exact ? r.from ?? r.contains : r.contains) : ''); setPayee(r?.payee ?? ''); setCat(r?.categoryId ?? null); setAlso(true) }
  // Existing entries to which the rule in the form applies
  const draft = { ...(edit?.exact ? edit : { id: '', sort: 0, contains: contains.trim() }) } as Rule, name = payee.trim()
  const hits = name && draft.contains ? live(s.data.tx).filter(t => !t.transferId && !t.starting && t.payee !== name && [t.payee, t.imported].some(p => p && ruleFits(draft, p, t.memo))) : []
  const save = () => {
    const id = edit?.id ?? newId(), rule = { kind: 'rule' as const, id, patch: { ...(edit?.exact ? {} : { contains: contains.trim() }), payee: name, categoryId: cat, sort: edit?.sort ?? rules.reduce((n, r) => Math.max(n, r.sort + 1), 0) } }
    ui.toast(also && hits.length ? `Rule saved, ${hits.length} ${hits.length === 1 ? 'entry' : 'entries'} renamed` : 'Rule saved', s.write([rule, ...(also ? hits.map(t => ({ kind: 'tx' as const, id: t.id, patch: { payee: name, imported: t.imported ?? (t.importKey ? cleanPayee(t.payee, t.memo) : null) } })) : [])])); open(null)
  }
  return <>
    <p>Rules rename payees and set categories when transactions arrive from the bank or a file. Renaming a payee in a bank transaction adds a rule by itself.</p>
    <div className="panel"><h3>{edit ? 'Edit rule' : 'New rule'}</h3>
      <Field label={edit?.exact ? 'Name at the bank' : 'Bank text contains'} hint={edit?.exact ? undefined : 'Part of payee or memo, upper and lower case are equal'}><input id="rule-text" disabled={!!edit?.exact} value={contains} onChange={e => setContains(e.target.value)} /></Field><Field label="Rename payee to"><PayeeField id="rule-payee" data={s.data} value={payee} onChange={setPayee} /></Field><Field label="Category, optional"><CategorySelect id="rule-category" data={s.data} value={cat} onChange={setCat} /></Field>
      {hits.length > 0 && <label className="switch"><input id="rule-also" type="checkbox" checked={also} onChange={e => setAlso(e.target.checked)} /><span>Also rename {hits.length} existing {hits.length === 1 ? 'entry' : 'entries'}</span></label>}
      <button className="primary" data-missing="Enter a text and a new name or category." disabled={!draft.contains || (!name && !cat)} onClick={save}>{edit ? 'Save rule' : 'Add rule'}</button>{edit && <button className="plain center" onClick={() => open(null)}>Cancel</button>}</div>
    {rules.length > 0 && <h3>{rules.length} {rules.length === 1 ? 'rule' : 'rules'}</h3>}
    {rules.map(r => <div className="rule" key={r.id}><button className="name" aria-label={`Edit rule ${r.from ?? r.contains}`} onClick={() => open(r)}>{r.exact ? r.from ?? r.contains : `Contains "${r.contains}"`}<small>{[r.payee && `Renamed to ${r.payee}`, r.categoryId && (r.categoryId === INCOME ? 'Ready to budget' : s.data.category.get(r.categoryId)?.name)].filter(Boolean).join(', ')}</small></button><button className="icon-button" aria-label="Delete rule" onClick={() => { if (edit?.id === r.id) open(null); ui.toast('Rule deleted', s.write([{ kind: 'rule', id: r.id, patch: { deleted: true } }]), 'deleted') }}><Icon name="close" /></button></div>)}
  </>
}

// Copies that are saved in the data repository every week
function WeeklyBackups({ sv }: { sv: Services }) {
  const ui = useUi(), { list, id: own } = sv.backend, on = sv.sync.state.on, [all, setAll] = useState<Backup[] | null>(null), [date, setDate] = useState(''), [id, setId] = useState(own), [busy, setBusy] = useState(false), [sure, setSure] = useState(false), [error, setError] = useState(''), at = all?.find(b => b.date === date), name = at?.budgets.find(b => b.id === id)?.name ?? ''
  useEffect(() => { if (on) sv.sync.backups().then(setAll, e => setError(message(e))) }, [on, sv.sync.copied])
  const act = async (f: (text: string) => Promise<unknown>) => { setBusy(true); setError(''); try { await f(await sv.sync.readBackup(date, id)) } catch (e) { setError(message(e)) } setBusy(false) }
  const pick = (b: Backup) => { setDate(b.date === date ? '' : b.date); setId(b.budgets.some(x => x.id === own) ? own : b.budgets[0].id); setSure(false) }
  return <>
    <h3>Automatic backup</h3>
    <p>{on ? 'All budgets are saved once a week, encrypted, in the data repository. Weekly backups are kept for 12 weeks, then the last one of each month stays permanently.' : 'Weekly backups are saved in the data repository and require sync.'}</p>
    {error && <p className="note bad">{error}</p>}
    {on && !all && !error && <p className="hint">Loading</p>}
    {all && <ul className="card">{all.map(b => <li key={b.date}><button aria-expanded={b.date === date} onClick={() => pick(b)}><span className="name">{dateLabel(b.date)}<small>{b.budgets.map(x => x.name).join(', ')}</small></span><Icon name={b.date === date ? 'down' : 'right'} /></button></li>)}</ul>}
    {at && <div className="panel"><h3>{dateLabel(date)}</h3>
      {at.budgets.length > 1 && <Field label="Budget"><select id="backup-budget" value={id} onChange={e => { setId(e.target.value); setSure(false) }}>{at.budgets.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></Field>}
      <button className="primary" data-enter="off" disabled={busy} onClick={() => act(t => sv.backend.takeRates(JSON.parse(t).rates).then(() => sv.budgets.create(`${name} ${dateLabel(date)}`, Backend.changes(t))))}>Open as a new budget</button>
      <button className="plain center" disabled={busy} onClick={() => act(t => saveFile(`budget-${name.toLowerCase().replace(/[^\p{L}\d]+/gu, '-')}-${date}.json`, t, 'application/json'))}>Save as a file</button>
      {id === own && (sure ? <button className="danger" disabled={busy} onClick={() => act(async t => { await sv.backend.restore(t); setDate(''); ui.toast(`State of ${dateLabel(date)} restored`) })}>Replace all current data in {list.name(own)}</button> : <button className="plain center" onClick={() => setSure(true)}>Restore in this budget</button>)}</div>}
  </>
}

function BackupPage({ sv }: { sv: Services }) {
  const [text, setText] = useState(''), [note, setNote] = useState('')
  const save = (f: (sv: Services) => Promise<void>) => { setNote(''); f(sv).catch(e => setNote(message(e))) }
  return <>
    <WeeklyBackups sv={sv} />
    <h3>Backup file</h3>
    <p>The backup file contains all data in readable form, including exchange rates and the receipt photos stored on this device. It does not contain the token, the passphrase or the bank connection.</p>
    <button className="primary" onClick={() => save(saveBackup)}>Save backup file</button>
    <Field label="Restore from file"><input id="backup-file" type="file" onChange={async e => { setNote(''); setText((await e.target.files?.[0]?.text()) ?? '') }} /></Field>
    {text && <button className="danger" onClick={async () => { try { await sv.backend.restore(text); setText(''); setNote('Backup restored.') } catch (e) { setNote(message(e)) } }}>Replace all current data with this backup</button>}
    <h3>Excel file</h3>
    <button className="primary" onClick={() => save(saveWorkbook)}>Save Excel file</button>
    {note && <p className="note">{note}</p>}
  </>
}
