// Entry field and list of tags.
import { KeyboardEvent, useState } from 'react'
import { addTag, allTags, cleanTag, replaceTag } from '../core/tags'
import { Field, Icon, useStore, useUi } from './kit'

// Enter or a comma adds the typed tag, Backspace in the empty field removes the last one
export function TagField({ id, value, onChange }: { id: string; value: string[]; onChange: (v: string[]) => void }) {
  const s = useStore(), [text, setText] = useState(''), known = allTags(s.data).map(t => t.name)
  const add = (t: string) => { onChange(addTag(value, t, known)); setText('') }
  const key = (e: KeyboardEvent) => { if (e.key === 'Enter' && cleanTag(text)) { e.preventDefault(); add(text) } else if (e.key === 'Backspace' && !text && value.length) onChange(value.slice(0, -1)) }
  return <div className="tag-field">{value.map(t => <button type="button" className="tag" key={t} aria-label={`Remove tag ${t}`} onClick={() => onChange(value.filter(x => x !== t))}>#{t}<Icon name="close" /></button>)}
    <input id={id} list={`${id}-list`} aria-label="Add tag" placeholder={value.length ? '' : 'Add tag'} autoComplete="off" autoCapitalize="none" value={text} onKeyDown={key} onBlur={() => cleanTag(text) && add(text)}
      onChange={e => { const v = e.target.value; /[,;]$/.test(v) || (!(e.nativeEvent as InputEvent).inputType && known.includes(v)) ? add(v) : setText(v) }} />
    <datalist id={`${id}-list`}>{known.filter(t => !value.includes(t)).map(t => <option key={t} value={t} />)}</datalist></div>
}

export function TagsPage() {
  const s = useStore(), ui = useUi(), tags = allTags(s.data), [edit, setEdit] = useState(''), [name, setName] = useState(''), clean = cleanTag(name)
  const save = () => { if (clean !== edit) ui.toast('Tag renamed', s.write(replaceTag(s.data, edit, clean))); setEdit('') }
  return <>
    {!tags.length && <p className="empty">No tags yet.</p>}
    {tags.map(t => edit === t.name ? <div className="panel" key={t.name}><Field label="Name"><input id="tag-name" autoFocus value={name} onChange={e => setName(e.target.value)} /></Field><button className="primary" data-missing="Enter a name." disabled={!clean} onClick={save}>Save name</button><button className="plain center" onClick={() => setEdit('')}>Cancel</button></div>
      : <div className="rule" key={t.name}><button className="name" aria-label={`Rename tag ${t.name}`} onClick={() => { setEdit(t.name); setName(t.name) }}>#{t.name}<small>{t.count} {t.count === 1 ? 'transaction' : 'transactions'}</small></button><button className="icon-button" aria-label={`Delete tag ${t.name}`} onClick={() => ui.toast('Tag deleted', s.write(replaceTag(s.data, t.name)))}><Icon name="close" /></button></div>)}
  </>
}
