// Receipt photos of a transaction.
import { useEffect, useState } from 'react'
import { shrink } from '../data/photos'
import { Icon, Sheet, useServices } from './kit'

export interface Photo { id: string; data?: string }
// short names the button "Photo", for the row of options on phones
export function PhotoField({ photos, onChange, newId, short }: { short?: boolean; photos: Photo[]; onChange: (p: Photo[]) => void; newId: () => string }) {
  const [open, setOpen] = useState<Photo | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const add = async (files: File[]) => {
    setError(''); setBusy(true)
    const out: Photo[] = []
    for (const f of files) try { out.push({ id: newId(), data: await shrink(f) }) } catch (e) { setError((e as Error).message) }
    setBusy(false); if (out.length) onChange([...photos, ...out])
  }
  return <div className="photos"><span className="photo-row">{photos.map((p, i) => <button type="button" key={p.id} aria-label={`Open photo ${i + 1}`} onClick={() => setOpen(p)}><Picture p={p} /></button>)}
    <label className="plain"><Icon name="camera" />{busy ? 'Preparing' : short ? 'Photo' : photos.length ? 'Add' : 'Add receipt photo'}<input id="photo" type="file" accept="image/*" multiple onChange={e => { const f = [...e.target.files ?? []]; e.target.value = ''; add(f) }} /></label></span>
    {error && <p className="note bad">{error}</p>}
    {open && <Sheet title="Receipt" onClose={() => setOpen(null)}><Picture p={open} large /><button className="danger" onClick={() => { onChange(photos.filter(p => p.id !== open.id)); setOpen(null) }}>Remove photo</button></Sheet>}
  </div>
}
// Loads the picture from the device or from the data repository
function Picture({ p, large }: { p: Photo; large?: boolean }) {
  const sv = useServices(), [data, setData] = useState(p.data ?? ''), [note, setNote] = useState('')
  useEffect(() => { let on = true; if (!p.data && sv) sv.sync.photo(p.id).then(d => on && (d ? setData(d) : setNote('This photo has not arrived from the other device yet.')), () => on && setNote('This photo could not be loaded. The device may be offline.')); return () => { on = false } }, [p.id])
  return data ? <img src={data} alt="Receipt" className={large ? 'large' : ''} /> : large ? <p className="empty">{note || 'Loading'}</p> : <Icon name={note ? 'alert' : 'receipt'} />
}
