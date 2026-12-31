// Entry field and list of tags.
import { KeyboardEvent, useState } from 'react'
import { addTag, allTags, cleanTag, readMemos, replaceTag } from '../core/tags'
import { Field, Icon, useStore, useUi } from './kit'

// Space, Enter or a comma adds the typed tag, Backspace in the empty field removes the last one
export function TagField({ id, value, onChange }: { id: string; value: string[]; onChange: (v: string[]) => void }) {
  const s = useStore(), [text, setText] = useState(''), [open, setOpen] = useState(false), [at, setAt] = useState(-1), used = allTags(s.data), known = used.map(t => t.name), q = cleanTag(text).toLowerCase()
  const fits = open ? used.filter(t => !value.some(v => v.toLowerCase() === t.name.toLowerCase()) && t.name.toLowerCase().includes(q)).sort((x, y) => Number(y.name.toLowerCase().startsWith(q)) - Number(x.name.toLowerCase().startsWith(q)) || y.count - x.count).slice(0, 6) : []
  const add = (t: string) => { onChange(addTag(value, t, known)); setText(''); setAt(-1) }
  const key = (e: KeyboardEvent) => {
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && fits.length) { e.preventDefault(); setAt((at + (e.key === 'ArrowDown' ? 1 : at < 0 ? 0 : -1) + fits.length) % fits.length) }
    else if (e.key === 'Enter' && (fits[at] || q)) { e.preventDefault(); add(fits[at]?.name ?? text) }
    else if (e.key === 'Escape' && fits.length) { e.stopPropagation(); e.nativeEvent.stopImmediatePropagation(); setOpen(false) }
    else if (e.key === 'Backspace' && !text && value.length) onChange(value.slice(0, -1))
  }
  return <div className="tag-field">{value.map(t => <button type="button" className="tag" key={t} aria-label={`Remove tag ${t}`} onClick={() => onChange(value.filter(x => x !== t))}>#{t}<Icon name="close" /></button>)}
    <input id={id} role="combobox" aria-label="Add tag" aria-expanded={fits.length > 0} aria-controls={`${id}-list`} placeholder={value.length ? '' : '#tag'} autoComplete="off" autoCapitalize="none" value={text} onKeyDown={key} onFocus={() => setOpen(true)} onBlur={() => { setOpen(false); if (q) add(text) }}
      onChange={e => { const v = e.target.value; setOpen(true); setAt(-1); if (/[,;\s]$/.test(v) && cleanTag(v)) add(v); else setText(v.trimStart()) }} />
    {fits.length > 0 && <ul className="tag-list" id={`${id}-list`} role="listbox">{fits.map((t, i) => <li key={t.name} role="option" aria-selected={i === at}><button type="button" tabIndex={-1} onPointerDown={e => e.preventDefault()} onClick={() => add(t.name)}><span className="tag">#{t.name}</span><small>{t.count}</small></button></li>)}</ul>}</div>
}

export function TagsPage() {
  const s = useStore(), ui = useUi(), tags = allTags(s.data), [edit, setEdit] = useState(''), [name, setName] = useState(''), clean = cleanTag(name), found = readMemos(s.data)
  const save = () => { if (clean !== edit) ui.toast('Tag renamed', s.write(replaceTag(s.data, edit, clean))); setEdit('') }
  return <>
    {found.length > 0 && <button className="tool text" onClick={() => ui.toast(`Tags read from ${found.length} ${found.length === 1 ? 'memo' : 'memos'}`, s.write(found))}><Icon name="tag" />Read #words from {found.length} {found.length === 1 ? 'memo' : 'memos'}</button>}
    {!tags.length && <p className="empty">No tags yet.</p>}
    {tags.map(t => edit === t.name ? <div className="panel" key={t.name}><Field label="Name"><input id="tag-name" autoFocus value={name} onChange={e => setName(e.target.value)} /></Field><button className="primary" data-missing="Enter a name." disabled={!clean} onClick={save}>Save name</button><button className="plain center" onClick={() => setEdit('')}>Cancel</button></div>
      : <div className="rule" key={t.name}><button className="name" aria-label={`Rename tag ${t.name}`} onClick={() => { setEdit(t.name); setName(t.name) }}>#{t.name}<small>{t.count} {t.count === 1 ? 'transaction' : 'transactions'}</small></button><button className="icon-button" aria-label={`Delete tag ${t.name}`} onClick={() => ui.toast('Tag deleted', s.write(replaceTag(s.data, t.name)))}><Icon name="close" /></button></div>)}
  </>
}
