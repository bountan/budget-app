// Hands the sync connection to a newly installed copy of the app. An iPhone copies only cookies into an app that is added to the Home Screen.
// The link of an icon carries repository and token encrypted with the sync key, so they can be read with the passphrase only.
import { deriveKey, fromBase64, seal, toBase64, unseal } from './crypto'

export interface Link { icon: string; salt: string; iterations: number; sealed: string }
const NAME = 'budget-link', MARK = '#link=', LABEL = 'link', DAY = 86400, folder = () => new URL('./', location.href).pathname
const pack = (l: Link) => toBase64(new TextEncoder().encode(JSON.stringify(l))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
export const unpack = (t: string): Link | null => {
  try { const l = JSON.parse(new TextDecoder().decode(fromBase64(t.replace(/-/g, '+').replace(/_/g, '/')))); return typeof l.sealed === 'string' && typeof l.salt === 'string' && l.iterations > 0 && l.iterations <= 5000000 ? l : null } catch { return null }
}
// The part of the address after # is not sent to the server
export const linkMark = async (icon: string, key: CryptoKey, vault: { salt: string; iterations: number }, repo: string, token: string, now = Date.now()) =>
  MARK + pack({ icon, salt: vault.salt, iterations: vault.iterations, sealed: await seal(key, LABEL, JSON.stringify({ repo, token, until: now + DAY * 1000 })) })
export async function openLink(l: Link, passphrase: string, now = Date.now()): Promise<{ repo: string; token: string }> {
  const key = await deriveKey(passphrase, fromBase64(l.salt), l.iterations)
  let v: { repo: string; token: string; until: number }
  try { v = JSON.parse(await unseal(key, LABEL, l.sealed)) } catch { throw new Error('The passphrase is not correct.') }
  if (v.until < now) throw new Error('The link has expired. Create a new one in the connected app.')
  return v
}

const store = (v: string, age: number) => { document.cookie = `${NAME}=${v}; Max-Age=${age}; Path=${folder()}; Secure; SameSite=Strict` }
const mark = (on?: boolean) => { try { if (on === undefined) return sessionStorage.getItem(NAME) === '1'; if (on) sessionStorage.setItem(NAME, '1'); else sessionStorage.removeItem(NAME) } catch { /* The page then shows the normal start after a reload */ } return false }
const installed = () => (navigator as { standalone?: boolean }).standalone === true || matchMedia('(display-mode: standalone)').matches
export const dropLink = () => { store('', 0); mark(false) }
export const hideInstall = () => { mark(false) }
// Reads the link from the address or the cookie. "install" is the page that is added to the Home Screen, "enter" the new app.
export function takeLink(): { step: 'install' | 'enter'; link: Link } | null {
  addEventListener('hashchange', () => { if (location.hash.startsWith(MARK)) location.reload() })
  if (location.hash.startsWith(MARK)) {
    const text = location.hash.slice(MARK.length)
    history.replaceState(null, '', location.pathname)
    if (unpack(text)) { store(text, DAY); mark(true) }
  }
  const found = document.cookie.split('; ').find(c => c.startsWith(`${NAME}=`)), link = found ? unpack(found.slice(NAME.length + 1)) : null
  return !link ? null : installed() ? { step: 'enter', link } : mark() ? { step: 'install', link } : null
}
