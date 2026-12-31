// Pages for an app that is installed again with another icon: the page to add to the Home Screen and the first start of the new app.
import { useState } from 'react'
import { Link, openLink } from '../data/link'
import { Sync } from '../data/sync'
import { iconUrl } from './icons'
import { Field, Icon } from './kit'

export const InstallPage = ({ icon, onClose }: { icon: string; onClose: () => void }) => <main className="link-page"><img src={iconUrl(icon)} alt="" width="92" height="92" /><h1>Add this icon</h1>
  <ol className="steps"><li>Choose Share, then "Add to Home Screen".</li><li>Open the new app and enter the passphrase.</li></ol><button className="plain center" onClick={onClose}>Open the budget here instead</button></main>

export function EnterPage({ link, icon, sync, onDone, onSkip }: { link: Link; icon: string; sync: Sync; onDone: () => void; onSkip: () => void }) {
  const [pass, setPass] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const go = async () => { setBusy(true); setError(''); try { const v = await openLink(link, pass); await sync.connect(v.repo, v.token, pass); onDone() } catch (e) { setError(e instanceof Error ? e.message : String(e)); setBusy(false) } }
  return <main className="link-page"><img src={iconUrl(icon)} alt="" width="92" height="92" /><h1>Connect the budget</h1>
    <form onSubmit={e => { e.preventDefault(); if (pass && !busy) go() }}><Field label="Passphrase"><input id="link-passphrase" type="password" autoComplete="off" autoFocus value={pass} onChange={e => setPass(e.target.value)} /></Field>
      {error && <p className="note bad" role="alert">{error}</p>}<button className="primary" data-missing="Enter the passphrase." disabled={!pass || busy}>{busy ? 'Connecting' : 'Connect'}</button></form>
    <button className="plain center" onClick={onSkip}><Icon name="close" />Set up without this connection</button></main>
}
