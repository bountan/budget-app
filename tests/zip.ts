// Small ZIP writer for test files. Short contents are stored, longer ones compressed.
import { crc32, deflateRawSync } from 'node:zlib'

export function zip(files: Record<string, string>): Buffer<ArrayBuffer> {
  const parts: Buffer[] = [], directory: Buffer[] = []
  let at = 0
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text), n = Buffer.from(name), method = raw.length > 100 ? 8 : 0, data = method ? deflateRawSync(raw) : raw, common = Buffer.alloc(26)
    common.writeUInt16LE(20, 0); common.writeUInt16LE(method, 4); common.writeUInt32LE(crc32(raw), 10); common.writeUInt32LE(data.length, 14); common.writeUInt32LE(raw.length, 18); common.writeUInt16LE(n.length, 22)
    const rest = Buffer.alloc(14); rest.writeUInt32LE(at, 10)
    parts.push(Buffer.from('PK\x03\x04', 'latin1'), common, n, data); directory.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), common, rest, n); at += 30 + n.length + data.length
  }
  const d = Buffer.concat(directory), end = Buffer.alloc(22), count = Object.keys(files).length
  end.write('PK\x05\x06', 'latin1'); end.writeUInt16LE(count, 8); end.writeUInt16LE(count, 10); end.writeUInt32LE(d.length, 12); end.writeUInt32LE(at, 16)
  return Buffer.concat([...parts, d, end])
}
