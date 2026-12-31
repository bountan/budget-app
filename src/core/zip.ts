// Reads and writes ZIP archives.
export const isZip = (b: Uint8Array) => b[0] === 0x50 && b[1] === 0x4b && b[2] === 3 && b[3] === 4

export async function unzip(b: Uint8Array<ArrayBuffer>): Promise<{ name: string; bytes: Uint8Array }[]> {
  const v = new DataView(b.buffer, b.byteOffset, b.length)
  // The directory at the end holds the reliable sizes
  let end = b.length - 22
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--
  if (end < 0) throw new Error('The ZIP file is incomplete.')
  const out: { name: string; bytes: Uint8Array }[] = []
  for (let i = 0, at = v.getUint32(end + 16, true); i < v.getUint16(end + 10, true); i++) {
    if (v.getUint32(at, true) !== 0x02014b50) throw new Error('The ZIP file cannot be read.')
    const flags = v.getUint16(at + 8, true), method = v.getUint16(at + 10, true), size = v.getUint32(at + 20, true), nameLength = v.getUint16(at + 28, true), start = v.getUint32(at + 42, true), name = new TextDecoder().decode(b.subarray(at + 46, at + 46 + nameLength))
    at += 46 + nameLength + v.getUint16(at + 30, true) + v.getUint16(at + 32, true)
    if (name.endsWith('/')) continue
    if (flags & 1 || (method !== 0 && method !== 8)) throw new Error('The ZIP file is encrypted or uses an unknown format.')
    const from = start + 30 + v.getUint16(start + 26, true) + v.getUint16(start + 28, true), raw = b.slice(from, from + size)
    out.push({ name, bytes: method === 0 ? raw : new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()) })
  }
  return out
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n })
const crc32 = (b: Uint8Array) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }

export async function makeZip(files: { name: string; text: string }[]): Promise<Uint8Array<ArrayBuffer>> {
  const parts: Uint8Array<ArrayBuffer>[] = [], directory: Uint8Array<ArrayBuffer>[] = [], length = (l: Uint8Array[]) => l.reduce((n, x) => n + x.length, 0)
  const block = (size: number, fields: [number, number, 2 | 4][]) => { const b = new Uint8Array(size), v = new DataView(b.buffer); for (const [at, value, bytes] of fields) bytes === 2 ? v.setUint16(at, value, true) : v.setUint32(at, value, true); return b }
  for (const f of files) {
    const name = new TextEncoder().encode(f.name), raw = new TextEncoder().encode(f.text), data = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()), start = length(parts)
    // Shared fields of both headers: UTF-8 names, deflate, 1 January 1980, checksum, sizes
    const common = (at: number): [number, number, 2 | 4][] => [[at, 20, 2], [at + 2, 0x800, 2], [at + 4, 8, 2], [at + 8, 33, 2], [at + 10, crc32(raw), 4], [at + 14, data.length, 4], [at + 18, raw.length, 4], [at + 22, name.length, 2]]
    parts.push(block(30, [[0, 0x04034b50, 4], ...common(4)]), name, data)
    directory.push(block(46, [[0, 0x02014b50, 4], [4, 20, 2], ...common(6), [42, start, 4]]), name)
  }
  const end = block(22, [[0, 0x06054b50, 4], [8, files.length, 2], [10, files.length, 2], [12, length(directory), 4], [16, length(parts), 4]]), all = [...parts, ...directory, end], out = new Uint8Array(length(all))
  let at = 0
  for (const x of all) { out.set(x, at); at += x.length }
  return out
}
