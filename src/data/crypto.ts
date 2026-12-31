// Encryption of sync files with AES-256-GCM. The key is derived from a passphrase and never leaves the device.

export const toBase64 = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s) }
export const fromBase64 = (t: string) => Uint8Array.from(atob(t.replace(/\s/g, '')), c => c.charCodeAt(0))
const pipe = async (b: Uint8Array, s: CompressionStream | DecompressionStream) => new Uint8Array(await new Response(new Blob([b as BlobPart]).stream().pipeThrough(s as any)).arrayBuffer())

export async function deriveKey(passphrase: string, salt: Uint8Array, iterations: number) {
  const raw = await crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase.normalize('NFKC')), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations }, raw, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}
// The path is authenticated, so files cannot be exchanged with each other unnoticed
export async function seal(key: CryptoKey, path: string, text: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12)), data = await pipe(new TextEncoder().encode(text), new CompressionStream('gzip'))
  const c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(path) }, key, data as BufferSource)), out = new Uint8Array(12 + c.length)
  out.set(iv); out.set(c, 12)
  return toBase64(out)
}
export async function unseal(key: CryptoKey, path: string, sealed: string) {
  const b = fromBase64(sealed), d = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.subarray(0, 12), additionalData: new TextEncoder().encode(path) }, key, b.subarray(12) as BufferSource)
  return new TextDecoder().decode(await pipe(new Uint8Array(d), new DecompressionStream('gzip')))
}
