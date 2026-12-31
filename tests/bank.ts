// Stand-in for Enable Banking, and the job of the data repository run on this computer.
import { execFile } from 'node:child_process'
import { createVerify, generateKeyPairSync } from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import type { github } from './github.ts'

const keys = generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } })
export const secrets: Record<string, string> = { APP_ID: 'app-1', APP_KEY: keys.privateKey }
export const booked = (ref: string | null, date: string, amount: string, name: string, text: string[] = [], more = {}) => ({ entry_reference: ref, transaction_id: Math.random().toString(), transaction_amount: { currency: 'DKK', amount: amount.replace('-', '') }, credit_debit_indicator: amount[0] === '-' ? 'DBIT' : 'CRDT', status: 'BOOK', booking_date: date, creditor: amount[0] === '-' ? { name } : null, debtor: amount[0] === '-' ? null : { name }, remittance_information: text, ...more })
export function bank() {
  const s = { calls: [] as string[], more: [] as string[], fail: null as null | { status: number; error: string }, valid: 90, accounts: { one: [], two: [] } as Record<string, ReturnType<typeof booked>[]>, balance: { one: '900.50', two: '200.00' } as Record<string, string>, session: '', state: '', redirect: '', close: () => server.close() }
  const server = http.createServer(async (q, r) => {
    let body = ''
    for await (const c of q) body += c
    const u = new URL(q.url!, 'http://x'), send = (status: number, j: unknown) => { r.writeHead(status, { 'content-type': 'application/json' }); r.end(JSON.stringify(j)) }, [h, p, sign] = (q.headers.authorization ?? '').replace('Bearer ', '').split('.'), j = body ? JSON.parse(body) : {}
    s.calls.push(`${q.method} ${u.pathname}${u.search}`)
    const claims = p ? JSON.parse(Buffer.from(p, 'base64url').toString()) : {}, head = h ? JSON.parse(Buffer.from(h, 'base64url').toString()) : {}
    if (!sign || !createVerify('RSA-SHA256').update(`${h}.${p}`).verify(keys.publicKey, sign, 'base64url') || head.kid !== 'app-1' || claims.aud !== 'api.enablebanking.com' || claims.exp < Date.now() / 1000) return send(401, { error: 'UNAUTHORIZED', message: 'Invalid token' })
    if (s.fail) return send(s.fail.status, { error: s.fail.error, message: s.fail.error })
    if (u.pathname === '/aspsps') return send(200, { aspsps: [{ name: 'Danske Bank', country: 'DK', maximum_consent_validity: 15552000 }, { name: 'L\u00e5n & Spar Bank', country: 'DK', maximum_consent_validity: s.valid * 86400 }, ...s.more.map(name => ({ name, country: 'DK' }))] })
    if (u.pathname === '/auth') { if (Date.parse(j.access.valid_until) > Date.now() + s.valid * 86400000 || j.aspsp.name !== 'L\u00e5n & Spar Bank') return send(422, { error: 'WRONG_REQUEST' }); s.state = j.state; s.redirect = j.redirect_url; return send(200, { url: 'https://bank.example/login', authorization_id: 'x' }) }
    if (q.method === 'POST' && u.pathname === '/sessions') { if (j.code !== 'code-1') return send(422, { error: 'WRONG_AUTHORIZATION_CODE', message: 'Wrong code' }); s.session = `s${Math.random()}`; return send(200, { session_id: s.session, access: { valid_until: new Date(Date.now() + s.valid * 86400000).toISOString() }, accounts: ['one', 'two'].map(k => ({ uid: `${k}@${s.session}`, identification_hash: `hash-${k}`, name: k === 'one' ? 'L\u00f8nkonto' : 'Opsparing', currency: 'DKK', account_id: { iban: k === 'one' ? 'DK0000000000001111' : 'DK0000000000002222' } })) }) }
    if (q.method === 'DELETE') { s.session = ''; return send(200, { message: 'OK' }) }
    const [, , uid, what] = decodeURIComponent(u.pathname).split('/'), [k, session] = uid.split('@')
    if (session !== s.session) return send(401, { error: 'CLOSED_SESSION', message: 'Session is closed' })
    if (what === 'balances') return send(200, { balances: [{ balance_type: 'CLAV', balance_amount: { currency: 'DKK', amount: '99999.00' } }, { balance_type: 'ITBD', balance_amount: { currency: 'DKK', amount: s.balance[k] } }] })
    // Pages of two entries; the first page is empty but refers to the next one
    const list = s.accounts[k].filter(t => t.booking_date >= u.searchParams.get('date_from')!), at = Number(u.searchParams.get('continuation_key') ?? -1)
    return at < 0 ? send(200, { transactions: [], continuation_key: '0' }) : send(200, { transactions: list.slice(at, at + 2), continuation_key: at + 2 < list.length ? String(at + 2) : null })
  }).listen(0)
  return Object.assign(s, { port: () => (server.address() as any).port as number })
}
// Script step of the job file
export const script = () => fs.readFileSync('src/bank.yml', 'utf8').split("<<'SCRIPT'\n")[1].split(/\n\s*SCRIPT\n/)[0].replace(/^ {10}/gm, '')
export async function runJob(g: ReturnType<typeof github>, api: { port: () => number }, env = secrets) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bank-')), files = () => new Map(g.trees.get(g.commits.get(g.head)!.tree)!)
  fs.mkdirSync(path.join(dir, 'bank')); fs.writeFileSync(path.join(dir, 'job.mjs'), script())
  for (const [p, id] of files()) if (p.startsWith('bank/')) fs.writeFileSync(path.join(dir, p), g.blobs.get(id)!)
  const log = await new Promise<string>((ok, no) => execFile('node', ['job.mjs'], { cwd: dir, env: { PATH: process.env.PATH, BANK_API: `http://127.0.0.1:${api.port()}`, ...env } }, (e, out, err) => (e ? no(new Error(err)) : ok(out + err))))
  g.put(new Map(fs.readdirSync(path.join(dir, 'bank')).map(f => [`bank/${f}`, fs.readFileSync(path.join(dir, 'bank', f), 'utf8')])), 'bank/')
  fs.rmSync(dir, { recursive: true })
  return log
}
