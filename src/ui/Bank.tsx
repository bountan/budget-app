// Connection to the bank: setup, approval, assignment of accounts and state of the last fetch.
import { useEffect, useState } from 'react'
import job from '../bank.yml?raw'
import { bankBalance, suggestSince } from '../core/bank'
import { addDays, dateLabel, today } from '../core/dates'
import { money } from '../core/money'
import { bySort, live } from '../core/types'
import { Approval } from '../data/bank'
import { Field, Icon, Services, Sheet, useServices, useStore, useUi } from './kit'

const message = (e: unknown) => (e instanceof Error ? e.message : String(e))
const time = (t: string) => new Date(t).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })
// Name in the list of Enable Banking. Spelling variants of the preset bank are accepted.
const PRESET = 'Lån & Spar Bank', bankName = (t: string) => (/^l(å|aa|a)n(og|and)?spar(bank)?$/.test(t.normalize('NFC').toLowerCase().replace(/[^\p{L}]/gu, '')) ? PRESET : t.trim())
// Summary for the settings list
export function bankLabel(sv: Services) {
  const k = sv.sync.bank
  return !sv.sync.state.on ? 'Requires sync' : !k.link ? 'Not connected' : k.expired ? 'The approval has expired' : k.status?.step === 'login' && !k.waiting ? 'Approval at the bank is open' : k.waiting ? 'Waiting for GitHub' : k.error || k.status?.step === 'error' ? 'Last fetch failed' : k.data ? `Last fetch ${time(k.data.at)}` : 'Connected'
}

export function BankPage({ sv, onSync }: { sv: Services; onSync: () => void }) {
  const s = useStore(), ui = useUi(), k = sv.sync.bank, { link, status, data } = k, [repo, setRepo] = useState(''), [name, setName] = useState(PRESET), [since, setSince] = useState(addDays(today(), -90)), [busy, setBusy] = useState(false), [error, setError] = useState(''), [form, setForm] = useState(false), [code, setCode] = useState(''), [leave, setLeave] = useState(false), [now, setNow] = useState(Date.now())
  useEffect(() => { sv.sync.config().then(c => setRepo(c?.repo ?? '')) }, [sv.sync.state.on])
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 10000); return () => clearInterval(t) }, [])
  if (!sv.sync.state.on) return <><p>The bank connection uses the private data repository. Sync has to be connected first.</p><button className="primary" onClick={onSync}>Open sync</button></>
  const act = async (f: () => Promise<unknown>) => { setBusy(true); setError(''); try { await f(); setForm(false); setCode(''); sv.sync.run() } catch (e) { setError(message(e)) } setBusy(false) }
  const git = `https://github.com/${repo}`, late = k.waiting && now - Date.parse(link!.sent) > 300000, open = !k.waiting && status?.step === 'login', ready = !!data && !open, accounts = live(s.data.account).filter(a => !a.closed).sort(bySort)
  const fault = error || k.error || (!k.waiting && !open && k.expired ? 'The approval of the bank has ended. Request a new one.' : !k.waiting && status?.step === 'error' ? status.limit ? 'The bank allows no further fetch at the moment. The next scheduled fetch follows later.' : status.error! : '')
  const assign = (bankId: string, id: string) => s.write([...live(s.data.account).filter(a => a.bankId === bankId && a.id !== id).map(a => ({ kind: 'account' as const, id: a.id, patch: { bankId: null, bankSince: null } })), ...(id ? [{ kind: 'account' as const, id, patch: { bankId, bankSince: suggestSince(s.data, id) } }] : [])])
  const start = <form className={ready ? 'panel' : undefined} onSubmit={e => { e.preventDefault(); if (!busy && name.trim() && since) act(() => k.connect(bankName(name), 'DK', since, new URL('./', location.href).href)) }}>
    <Field label="Bank in Denmark"><input id="bank-name" autoComplete="off" value={name} onChange={e => setName(e.target.value)} /></Field>
    <Field label="Load history from" hint="Most banks deliver a longer history only directly after the approval."><input id="bank-from" type="date" max={today()} value={since} onChange={e => setSince(e.target.value)} /></Field>
    <button className="primary" disabled={busy || !name.trim() || !since}>{busy ? 'Sending' : ready || status ? 'Request a new approval' : 'Connect'}</button>
  </form>
  return <>
    {fault && <p className="note bad">{fault}</p>}
    {!link && <><p>A job in the data repository fetches booked transactions three times a day. New ones appear under "To review".</p>
      <ol className="steps">
        <li>Copy the job file, open the new file on GitHub, paste the text and choose "Commit changes".<span className="step-links"><button className="tool text" onClick={() => navigator.clipboard.writeText(job).then(() => ui.toast('Job file copied'), () => ui.toast('The text could not be copied'))}><Icon name="note" />Copy job file</button><a className="tool text" target="_blank" rel="noopener" href={`${git}/new/main?filename=.github/workflows/bank.yml`}><Icon name="right" />New file</a></span></li>
        <li>Add two secrets on GitHub. ENABLE_BANKING_APP_ID contains the application ID, ENABLE_BANKING_KEY the complete text of the .pem file.<span className="step-links"><a className="tool text" target="_blank" rel="noopener" href={`${git}/settings/secrets/actions/new`}><Icon name="lock" />New secret</a></span></li>
        <li>Connect the bank and approve the access with MitID.</li></ol>{start}</>}
    {k.waiting && <><p className="callout"><span>{link!.type === 'connect' ? 'GitHub is requesting the approval page of the bank.' : link!.type === 'code' ? 'GitHub is loading the accounts.' : 'GitHub is fetching transactions.'} This normally takes about one minute.</span></p>
      {late && <p className="note">No answer after five minutes. The page <a target="_blank" rel="noopener" href={`${git}/actions`}>Actions</a> shows whether the job "Bank" exists and has run.</p>}</>}
    {open && <><p>The approval page of the bank is ready. After the approval, the browser returns to this app.</p>
      {/^https:\/\//.test(status!.url ?? '') && <a className="primary" id="bank-open" target="_blank" rel="noopener" href={status!.url}>Open the bank</a>}
      <form onSubmit={e => { e.preventDefault(); if (!busy && code.trim()) act(() => k.code(code)) }}><Field label="Code" hint="Only needed when the bank returned to a browser without this budget, which then shows a code."><input id="bank-code" autoComplete="off" autoCapitalize="none" autoCorrect="off" value={code} onChange={e => setCode(e.target.value)} /></Field>
      <button className="plain" disabled={busy || !code.trim()}>Use this code</button></form></>}
    {ready && <>
      <h3>Accounts</h3>
      <ul className="bank-accounts">{data.accounts.map(x => {
        const a = accounts.find(y => y.bankId === x.id), v = bankBalance(x), day = data.at.slice(0, 10), own = a && live(s.data.tx).filter(t => t.accountId === a.id && t.date <= day).reduce((n, t) => n + t.amount, 0)
        return <li key={x.id}><div className="pair-line"><span className="name">{x.name || 'Account'}<small>{x.digits && `ends in ${x.digits}`}</small></span>{v !== null && <span className="num right">{money(v, x.currency)}<small>{own === undefined ? 'at the bank' : own === v ? 'equal in the app' : `${money(own, x.currency)} in the app`}</small></span>}</div>
          <div className="pair"><Field label="Account in the app"><select id={`assign-${x.digits}`} value={a?.id ?? ''} onChange={e => { assign(x.id, e.target.value); sv.sync.run() }}><option value="">Not imported</option>{accounts.filter(y => (!x.currency || y.currency === x.currency) && (!y.bankId || y.bankId === x.id)).map(y => <option key={y.id} value={y.id}>{y.name}</option>)}</select></Field>
            {a && <Field label="Import from"><input type="date" aria-label={`Import ${a.name} from`} value={a.bankSince ?? ''} onChange={e => { if (e.target.value >= '2000') { s.write([{ kind: 'account', id: a.id, patch: { bankSince: e.target.value } }]); sv.sync.run() } }} /></Field>}</div></li>
      })}</ul>
      <p className="hint">Only accounts with the same currency can be assigned. Entries with the same amount within seven days are completed instead of doubled. An opening balance already contains all earlier entries, so the import starts after it.</p>
      <dl><div><dt>Last fetch</dt><dd>{time(data.at)}</dd></div>{status?.until && <div><dt>Approval valid until</dt><dd>{dateLabel(status.until.slice(0, 10))}</dd></div>}</dl>
      {!k.waiting && <>{!k.expired && <button className="primary" data-enter="off" disabled={busy} onClick={() => act(() => k.fetchNow())}>Fetch now</button>}<small>Banks allow about four fetches per day. Three of them are scheduled.</small></>}</>}
    {link && !k.waiting && !ready && !open && start}
    {link && (ready || open || late) && (form || (k.expired && !open && !k.waiting) ? start : <button className="plain" onClick={() => setForm(true)}>{open || late ? 'Start again' : 'Renew the approval'}</button>)}
    {link && (leave ? <div className="panel"><p>The approval is withdrawn and the delivered files are removed. Imported transactions stay.</p><button className="danger" disabled={busy} onClick={() => act(async () => { await k.stop(); setLeave(false) })}>Disconnect the bank</button></div> : <button className="plain" onClick={() => setLeave(true)}>Disconnect the bank</button>)}
  </>
}

// Takes over the return from the bank. A browser without the matching request shows the code for the other device.
export function BankReturn({ approval, onDone }: { approval: Approval; onDone: (open: boolean) => void }) {
  useStore()
  const sv = useServices()!, ui = useUi(), { on, busy, at } = sv.sync.state, own = on && sv.sync.bank.link?.state === approval.state, [error, setError] = useState(''), [sent, setSent] = useState(false), text = `${approval.state}.${approval.code}`, checked = sv.sync.started && (!on || (!busy && !!at))
  useEffect(() => {
    if (!own) return
    if (approval.error) return onDone(true)
    setSent(true)
    sv.sync.bank.code(text).then(() => { sv.sync.run(); onDone(true) }, e => setError(message(e)))
  }, [own])
  if (approval.error) return <Sheet title="Bank connection" onClose={() => onDone(false)}><p className="note bad">The bank did not approve the access. {approval.error}</p></Sheet>
  if (error) return <Sheet title="Bank connection" onClose={() => onDone(false)}><p className="note bad">{error}</p></Sheet>
  if (own || sent || !checked) return <Sheet title="Bank connection" onClose={() => onDone(false)}><p>The approval is being passed on.</p></Sheet>
  return <Sheet title="Bank connection" onClose={() => onDone(false)}>
    <p>The bank has approved the access. The connection was started in another browser or in the installed app. Enter this code there under Settings, Bank connection. It is valid for a short time only.</p>
    <p className="code" id="return-code">{text}</p>
    <button className="primary" onClick={() => navigator.clipboard.writeText(text).then(() => ui.toast('Code copied'), () => ui.toast('The code could not be copied'))}>Copy code</button></Sheet>
}
