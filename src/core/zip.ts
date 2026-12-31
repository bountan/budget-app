// Reads the files of a ZIP archive.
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
