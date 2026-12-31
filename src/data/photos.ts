// Receipt photos on this device, stored as data addresses in a database of their own.
import { IDBPDatabase, openDB } from 'idb'

export class Photos {
  private db: Promise<IDBPDatabase> | null = null
  constructor(private name: string) {}
  private open() { return (this.db ??= openDB(this.name, 1, { upgrade: d => { d.createObjectStore('photos') } })) }
  async get(id: string): Promise<string | undefined> { return (await this.open()).get('photos', id) }
  async put(id: string, data: string) { await (await this.open()).put('photos', data, id) }
  async clear() { await (await this.open()).clear('photos') }
  async close() { if (this.db) (await this.db).close(); this.db = null }
  async ids() { return (await (await this.open()).getAllKeys('photos')) as string[] }
  async all() { const d = await this.open(), out: Record<string, string> = {}; for (const id of (await d.getAllKeys('photos')) as string[]) out[id] = await d.get('photos', id); return out }
}

// Scales a picture down so that a receipt stays readable at a small file size
export async function shrink(file: Blob, longest = 1600): Promise<string> {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image(); img.src = url
    await img.decode().catch(() => { throw new Error('This picture format cannot be read.') })
    const f = Math.min(1, longest / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas')
    c.width = Math.max(1, Math.round(img.naturalWidth * f)); c.height = Math.max(1, Math.round(img.naturalHeight * f))
    const g = c.getContext('2d')!
    // Transparent areas would turn black in a JPEG file
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height)
    return c.toDataURL('image/jpeg', 0.75)
  } finally { URL.revokeObjectURL(url) }
}
