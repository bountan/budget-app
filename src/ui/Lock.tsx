// App lock with a code, optionally with Face ID or fingerprint. It hides the content on this device and does not encrypt it.
import { ReactNode, useEffect, useRef, useState } from 'react'
import { fromBase64, toBase64 } from '../data/crypto'
import { Field, Icon, useUi } from './kit'

interface Lock { salt: string; hash: string; minutes: number; passkey?: string; fails?: number; until?: number }
const KEY = 'budget-lock', random = (n: number) => crypto.getRandomValues(new Uint8Array(n))
const read = (): Lock | null => { try { return JSON.parse(localStorage.getItem(KEY) ?? 'null') } catch { return null } }
const write = (l: Lock | null) => { l ? localStorage.setItem(KEY, JSON.stringify(l)) : localStorage.removeItem(KEY); dispatchEvent(new Event('budget-lock')) }
export const lockLabel = () => { const l = read(); return !l ? 'Off' : `On, ${l.minutes ? `after ${l.minutes} ${l.minutes === 1 ? 'minute' : 'minutes'}` : 'when leaving the app'}` }

async function hashCode(code: string, salt: string) {
  const raw = await crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, ['deriveBits'])
  return toBase64(new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: fromBase64(salt) as BufferSource, iterations: 300000 }, raw, 256)))
}
// Several wrong codes cause a growing pause
async function check(code: string): Promise<string> {
  const l = read()
  if (!l) return ''
  const wait = Math.ceil(((l.until ?? 0) - Date.now()) / 1000)
  if (wait > 0) return `Too many attempts. Next attempt in ${wait} seconds.`
  if (await hashCode(code, l.salt) === l.hash) { write({ ...l, fails: 0, until: 0 }); return '' }
  const fails = (l.fails ?? 0) + 1
  write({ ...l, fails, until: fails >= 5 ? Date.now() + Math.min(3600, 30 * 2 ** (fails - 5)) * 1000 : 0 })
  return 'The code is wrong.'
}
const canPasskey = async () => { try { return !!window.PublicKeyCredential && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable() } catch { return false } }
async function createPasskey() {
  const c = await navigator.credentials.create({ publicKey: { challenge: random(32), rp: { name: 'Budget' }, user: { id: random(16), name: 'Budget app lock', displayName: 'Budget app lock' }, pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }], authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' } } }) as PublicKeyCredential
  return toBase64(new Uint8Array(c.rawId))
}
async function usePasskey(id: string) {
  const c = await navigator.credentials.get({ publicKey: { challenge: random(32), allowCredentials: [{ type: 'public-key', id: fromBase64(id) as BufferSource, transports: ['internal'] }], userVerification: 'required' } }) as PublicKeyCredential
  // Bit 2 of the flags confirms that the device has verified the person
  return (new Uint8Array((c.response as AuthenticatorAssertionResponse).authenticatorData)[32] & 4) !== 0
}

// Hides the app behind the lock screen. An open form stays as it is.
export function LockGate({ children }: { children: ReactNode }) {
  const [locked, setLocked] = useState(!!read()), [opened, setOpened] = useState(!read()), last = useRef(Date.now())
  useEffect(() => {
    const lock = () => { (document.activeElement as HTMLElement | null)?.blur(); setLocked(true) }
    const idle = () => { const l = read(); if (l?.minutes && Date.now() - last.current >= l.minutes * 60000) lock() }
    const seen = () => { if (document.visibilityState === 'visible') idle(); else { last.current = Date.now(); if (read()?.minutes === 0) lock() } }
    const used = () => { idle(); last.current = Date.now() }, timer = setInterval(idle, 10000)
    document.addEventListener('visibilitychange', seen); addEventListener('pointerdown', used, true); addEventListener('keydown', used, true)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', seen); removeEventListener('pointerdown', used, true); removeEventListener('keydown', used, true) }
  }, [])
  const open = () => { last.current = Date.now(); setOpened(true); setLocked(false) }
  return <>{opened && <div className={locked ? 'locked' : ''} inert={locked}>{children}</div>}{locked && <LockScreen onOpen={open} />}</>
}

function LockScreen({ onOpen }: { onOpen: () => void }) {
  const l = read(), [code, setCode] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false), [help, setHelp] = useState(false)
  const enter = async () => { setBusy(true); const e = await check(code); setBusy(false); setCode(''); if (e) setError(e); else onOpen() }
  const scan = async () => { setError(''); try { if (await usePasskey(l!.passkey!)) onOpen(); else setError('The device did not confirm the identity.') } catch { setError('Not confirmed. The code can be used instead.') } }
  return <div className="lock"><form onSubmit={e => { e.preventDefault(); if (code && !busy) enter() }}>
    <Icon name="lock" /><h1>Budget is locked</h1>
    <input id="unlock" aria-label="Code" type="password" inputMode="numeric" autoComplete="off" autoFocus placeholder="Code" value={code} onChange={e => setCode(e.target.value)} />
    {error && <p className="note bad" role="alert">{error}</p>}
    <button className="primary" disabled={!code || busy}>{busy ? 'Checking' : 'Unlock'}</button>
    {l?.passkey && <button type="button" className="plain center" onClick={scan}>Use Face ID or fingerprint</button>}
    {help ? <p className="hint">The code cannot be recovered. Deleting the website data of this app in the browser settings removes the lock and all budget data on this device. With sync, the data returns after connecting again. Without sync, a backup file is needed.</p> : <button type="button" className="plain center" onClick={() => setHelp(true)}>Code forgotten</button>}
  </form></div>
}

export function LockPage() {
  const ui = useUi(), [l, setL] = useState(read()), [code, setCode] = useState(''), [again, setAgain] = useState(''), [able, setAble] = useState(false), [error, setError] = useState('')
  useEffect(() => { canPasskey().then(setAble) }, [])
  const set = (v: Lock | null) => { write(v); setL(v) }
  const start = async () => { const salt = toBase64(random(16)); set({ salt, hash: await hashCode(code, salt), minutes: 1 }); setCode(''); setAgain(''); ui.toast('App lock is on') }
  const stop = async () => { const e = await check(code); if (e) return setError(e); set(null); setCode(''); setError(''); ui.toast('App lock is off') }
  const passkey = async (on: boolean) => { setError(''); try { set({ ...l!, passkey: on ? await createPasskey() : undefined }) } catch { setError('Face ID or fingerprint could not be set up.') } }
  if (!l) return <form onSubmit={e => { e.preventDefault(); if (code.length >= 4 && code === again) start() }}>
    <p>The app asks for a code when it is opened. The lock applies to this device only.</p>
    <p className="hint">It hides the content from other people who use this device. It does not encrypt the stored data; the lock of the device itself does that.</p>
    <Field label="Code" hint="At least 4 characters. It cannot be recovered."><input id="lock-code" type="password" inputMode="numeric" autoComplete="off" value={code} onChange={e => setCode(e.target.value)} /></Field>
    <Field label="Repeat the code"><input id="lock-again" type="password" inputMode="numeric" autoComplete="off" value={again} onChange={e => setAgain(e.target.value)} /></Field>
    {again && again.length >= code.length && code !== again && <p className="note bad">The codes differ.</p>}
    <button className="primary" disabled={code.length < 4 || code !== again}>Turn on</button>
  </form>
  return <form onSubmit={e => { e.preventDefault(); if (code) stop() }}>
    <Field label="Lock"><select id="lock-after" value={l.minutes} onChange={e => set({ ...l, minutes: Number(e.target.value) })}><option value={0}>When leaving the app</option>{[1, 5, 15].map(n => <option key={n} value={n}>After {n} {n === 1 ? 'minute' : 'minutes'} without use</option>)}</select></Field>
    {(able || l.passkey) && <label className="switch"><input id="lock-passkey" type="checkbox" checked={!!l.passkey} onChange={e => passkey(e.target.checked)} /><span>Face ID or fingerprint</span></label>}
    <Field label="Code, to turn the lock off"><input id="lock-off" type="password" inputMode="numeric" autoComplete="off" value={code} onChange={e => setCode(e.target.value)} /></Field>
    {error && <p className="note bad">{error}</p>}
    <button className="danger" disabled={!code}>Turn off</button>
  </form>
}
