// Decrypts a copy of the data repository without the app and writes one readable backup file per budget.
// node tools/decrypt.mjs FOLDER [DATE]
// FOLDER is the unpacked data repository. DATE selects a copy from its folder backups.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { createDecipheriv, pbkdf2Sync } from 'node:crypto'
import { gunzipSync } from 'node:zlib'
import { join } from 'node:path'
import { createInterface } from 'node:readline/promises'

const [folder, date] = process.argv.slice(2)
if (!folder || !existsSync(join(folder, 'vault.json'))) { console.error('Usage: node tools/decrypt.mjs FOLDER [DATE]. The folder must contain vault.json.'); process.exit(1) }
const root = date ? join(folder, 'backups', date) : folder
if (!existsSync(root)) { console.error(`There is no copy of ${date}.`); process.exit(1) }

const input = createInterface({ input: process.stdin, output: process.stdout }), passphrase = await input.question('Passphrase: ')
input.close()
const vault = JSON.parse(readFileSync(join(folder, 'vault.json'), 'utf8')), key = pbkdf2Sync(passphrase.normalize('NFKC'), Buffer.from(vault.salt, 'base64'), vault.iterations, 32, 'sha256')

// A file consists of 12 bytes nonce, the encrypted gzip data and 16 bytes authentication tag, all in base64. The path is part of the authentication.
function open(path, text = readFileSync(join(root, path), 'utf8')) {
  const b = Buffer.from(text, 'base64'), d = createDecipheriv('aes-256-gcm', key, b.subarray(0, 12))
  d.setAAD(Buffer.from(path)); d.setAuthTag(b.subarray(-16))
  return gunzipSync(Buffer.concat([d.update(b.subarray(12, -16)), d.final()])).toString('utf8')
}
try { open('vault.json', vault.check) } catch { console.error('The passphrase does not match.'); process.exit(1) }

const files = p => (existsSync(join(root, p)) ? readdirSync(join(root, p)).filter(f => f.endsWith('.bin')).sort() : [])
const names = existsSync(join(root, 'budgets/list.bin')) ? new Map(JSON.parse(open('budgets/list.bin')).map(r => [r.id, r.f.name?.[0]])) : new Map()
const rates = existsSync(join(root, 'rates.bin')) ? JSON.parse(open('rates.bin')) : {}
const others = existsSync(join(root, 'budgets')) ? readdirSync(join(root, 'budgets'), { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name) : []
for (const id of ['home', ...others]) {
  const at = id === 'home' ? '' : `budgets/${id}/`, shards = files(`${at}data`)
  if (!shards.length) continue
  // The bank connection contains a private key and is left out, as in the backup files of the app
  const records = shards.flatMap(f => JSON.parse(open(`${at}data/${f}`))).filter(r => !(r.k === 'settings' && r.id === 'bank')), photos = Object.fromEntries(files(`${at}photos`).map(f => [f.slice(0, -4), open(`${at}photos/${f}`)]))
  const name = `budget-${String(names.get(id) ?? id).toLowerCase().replace(/[^\p{L}\d]+/gu, '-')}-${date ?? 'latest'}.json`
  writeFileSync(name, JSON.stringify({ app: 'budget', version: 1, created: date ?? new Date().toISOString(), records, rates, photos }))
  console.log(`${name}: ${records.filter(r => r.k === 'tx' && !r.f.deleted?.[0]).length} transactions, ${records.filter(r => r.k === 'category' && !r.f.deleted?.[0]).length} categories, ${Object.keys(photos).length} photos`)
}
