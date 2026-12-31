// Import of bank files with preview.
import { useEffect, useMemo, useState } from 'react'
import { dateLabel } from '../core/dates'
import { FileKind, ImportRow, decode, fileKind, guessMapping, importChanges, matchRows, openingShift, parseCsv, readCamt, readCsv, readOfx, readQif } from '../core/import'
import { money } from '../core/money'
import { Account, CsvMapping } from '../core/types'
import { Change, newTxId } from '../data/store'
import { CategorySelect, Field, Sheet, useStore, useUi } from './kit'

const STATE = { new: 'New', match: 'Completes an existing entry', known: 'Already imported' }

export function ImportSheet({ account, onClose }: { account: Account; onClose: () => void }) {
  const s = useStore(), ui = useUi(), cur = account.currency, [file, setFile] = useState<{ name: string; text: string; kind: FileKind } | null>(null), [map, setMap] = useState<CsvMapping | null>(null)
  const [again, setAgain] = useState(false), [keep, setKeep] = useState(true), [off, setOff] = useState<Set<number>>(new Set()), [cats, setCats] = useState<Record<number, string | null>>({}), [error, setError] = useState('')
  const load = async (f?: File) => {
    if (!f) return
    const text = decode(new Uint8Array(await f.arrayBuffer())), kind = fileKind(text)
    setError(''); setOff(new Set()); setCats({}); setFile({ name: f.name, text, kind })
    if (kind !== 'csv') return setMap(null)
    const guess = guessMapping(text), saved = account.csv
    // A saved assignment is reused while the file still has the same column titles position
    setMap(saved && saved.delimiter === guess.delimiter && saved.header === guess.header ? { ...saved, skip: guess.skip } : guess)
  }
  const parsed = useMemo((): { rows: ImportRow[]; failed: number } => {
    if (!file) return { rows: [], failed: 0 }
    if (file.kind === 'csv') return map ? readCsv(file.text, map, cur) : { rows: [], failed: 0 }
    return { rows: (file.kind === 'ofx' ? readOfx : file.kind === 'qif' ? readQif : readCamt)(file.text, cur), failed: 0 }
  }, [file, map, cur])
  const rows = useMemo(() => matchRows(parsed.rows, account, s.data, again), [parsed, account, s.version, again])
  useEffect(() => { setOff(new Set()); setCats({}) }, [parsed])
  const chosen = rows.map((r, i) => ({ ...r, categoryId: i in cats ? cats[i] : r.categoryId })).filter((r, i) => r.state !== 'known' && !off.has(i)), count = (k: string) => rows.filter(r => r.state === k).length
  const shift = openingShift(chosen, account, s.data), foreign = rows.find(r => r.currency && r.currency !== cur)?.currency
  const table = file?.kind === 'csv' && map ? parseCsv(file.text, map.delimiter) : [], titles = map ? table[map.skip] ?? [] : [], sample = map ? table[map.skip + (map.header ? 1 : 0)] ?? [] : []
  const set = (p: Partial<CsvMapping>) => setMap({ ...map!, ...p })
  const column = (label: string, k: 'date' | 'payee' | 'memo' | 'amount' | 'inflow' | 'outflow' | 'id') => <Field label={label}><select id={`col-${k}`} value={map![k]} onChange={e => set({ [k]: Number(e.target.value) })}><option value={-1}>Not used</option>{sample.map((v, i) => <option key={i} value={i}>{map!.header ? titles[i] || `Column ${i + 1}` : `Column ${i + 1}`}{v ? `: ${v.slice(0, 24)}` : ''}</option>)}</select></Field>
  const twoColumns = !!map && map.amount < 0
  const apply = () => {
    try {
      const changes: Change[] = importChanges(chosen, account, s.data, newTxId, keep)
      if (map) changes.push({ kind: 'account', id: account.id, patch: { csv: map } })
      ui.toast(`${chosen.filter(r => r.state === 'new').length} transactions imported, ${chosen.filter(r => r.state === 'match').length} completed`, s.write(changes)); onClose()
    } catch (e) { setError(String(e)) }
  }
  return (
    <Sheet title={`Import to ${account.name}`} onClose={onClose}>
      <Field label="Bank file" hint="CSV, OFX, QFX, QIF or CAMT.053 (XML). The file is read on this device only."><input id="bank-file" type="file" onChange={e => load(e.target.files?.[0])} /></Field>
      {error && <p className="note bad">{error}</p>}
      {map && (
        <details open={!account.csv || !rows.length}><summary>Columns and format</summary><div className="panel">
          {column('Date', 'date')}
          <Field label="Date format"><select id="date-format" value={map.dateFormat} onChange={e => set({ dateFormat: e.target.value })}><option value="DMY">Day, month, year</option><option value="YMD">Year, month, day</option><option value="MDY">Month, day, year</option></select></Field>
          {column('Payee', 'payee')}{column('Memo', 'memo')}
          <label className="switch"><input type="checkbox" checked={twoColumns} onChange={e => set(e.target.checked ? { amount: -1 } : { amount: Math.max(0, map.outflow), inflow: -1, outflow: -1 })} /><span>Separate columns for inflow and outflow</span></label>
          {twoColumns ? <>{column('Inflow', 'inflow')}{column('Outflow', 'outflow')}</> : column('Amount', 'amount')}
          <label className="switch"><input type="checkbox" checked={map.flip} onChange={e => set({ flip: e.target.checked })} /><span>Reverse the sign of all amounts</span></label>
          {column('Transaction number', 'id')}
          <Field label="Delimiter"><select id="delimiter" value={map.delimiter} onChange={e => set({ delimiter: e.target.value })}><option value=";">Semicolon</option><option value=",">Comma</option><option value={'\t'}>Tab</option><option value="|">Vertical bar</option></select></Field>
          <Field label="Lines before the data"><input id="skip" inputMode="numeric" value={map.skip} onChange={e => set({ skip: Math.min(200, Number(e.target.value.replace(/\D/g, ''))) })} /></Field>
          <label className="switch"><input type="checkbox" checked={map.header} onChange={e => set({ header: e.target.checked })} /><span>First line contains column titles</span></label>
        </div></details>
      )}
      {file && !rows.length && <p className="note bad">No transactions found. {file.kind === 'csv' ? 'The column assignment may need a correction.' : ''}</p>}
      {rows.length > 0 && <>
        <p>{count('new')} new, {count('match')} complete existing entries, {count('known')} already imported.{parsed.failed > 0 && ` ${parsed.failed} lines without valid date or amount are skipped.`}</p>
        {foreign && <p className="note bad">The file contains amounts in {foreign}, but this account uses {cur}.</p>}
        <label className="switch"><input type="checkbox" checked={again} onChange={e => setAgain(e.target.checked)} /><span>Import deleted transactions again</span></label>
        {shift && <label className="switch"><input type="checkbox" checked={keep} onChange={e => setKeep(e.target.checked)} /><span>Adjust the opening balance so that today's balance stays the same</span></label>}
        <ul className="import">{rows.slice(0, 300).map((r, i) => (
          <li key={i} className={r.state === 'known' || off.has(i) ? 'out' : ''}>
            <input type="checkbox" aria-label={`Import ${r.name}`} disabled={r.state === 'known'} checked={r.state !== 'known' && !off.has(i)} onChange={() => { const n = new Set(off); n.has(i) ? n.delete(i) : n.add(i); setOff(n) }} />
            <span className="name">{r.name || 'Without payee'}<small>{dateLabel(r.date)}. {STATE[r.state]}</small></span><span className="num">{money(r.amount, cur)}</span>
            {r.state === 'new' && !off.has(i) && account.kind !== 'tracking' && <CategorySelect id={`import-cat-${i}`} label={`Category for ${r.name}`} data={s.data} value={i in cats ? cats[i] : r.categoryId} onChange={v => setCats({ ...cats, [i]: v })} />}
          </li>))}</ul>
        {rows.length > 300 && <p className="empty">The first 300 of {rows.length} lines are shown. All are imported.</p>}
        <button className="primary" data-enter="off" disabled={!chosen.length} onClick={apply}>Import {chosen.length} {chosen.length === 1 ? 'line' : 'lines'}</button>
      </>}
    </Sheet>
  )
}
