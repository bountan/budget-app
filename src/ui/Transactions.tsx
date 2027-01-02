// Transaction list and entry form.
import { allTags, commonTags, hasTag, isWord, joinMemo, splitMemo } from '../core/tags'
import { MemoField, TagField } from './Tags'
import { CSSProperties, Fragment, MouseEvent, ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { budgetValue, convert, monthResult } from '../core/budget'
import { addDays, dateLabel, monthOf, today } from '../core/dates'
import { CURRENCIES, MAIN, digits, symbol } from '../core/money'
import { money, spoken } from './amounts'
import { CsvStyle, toCsv } from '../core/export'
import { REPEAT, bookedAmount, continued, dueChanges, planOf, repeatId, scaleSplits, upcoming } from '../core/schedule'
import { separate } from '../core/bank'
import { Pair, bankName, findDuplicates, mergePair, renameChanges, sameName } from '../core/payee'
import { Account, Data, INCOME, Repeat, Schedule, Split, Tx, bySort, live } from '../core/types'
import { Bulk, Change, Store, bulkAccount, bulkPayee, bulkApprove, bulkTags, bulkCategory, bulkDelete, deleteTx, isTransfer, lastCategory, newId, newTxId } from '../data/store'
import { Photo, PhotoField } from './Photos'
import { Combo, AmountInput, CategorySelect, Field, Icon, PayeeField, Segments, Sheet, saveFile, useServices, useStore, useUi, useWide } from './kit'

// Transactions that wait for a confirmation or a category
export const toReview = (data: Data, uncategorized: Set<string>) => live(data.tx).filter(t => !!data.account.get(t.accountId) && !data.account.get(t.accountId)!.deleted && (t.review || uncategorized.has(t.id)))
export const useReview = () => { const s = useStore(); return useMemo(() => { const open = new Set(s.budget().flows.filter(f => !f.categoryId).map(f => f.tx.id)); return { open, list: toReview(s.data, open) } }, [s.version]) }
const WEEK = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
export const longDate = (d: string) => `${WEEK[new Date(`${d}T00:00:00Z`).getUTCDay()]}, ${dateLabel(d)}`

// Actions of an entry in the review list. Entries without a category are asked for one before the approval.
function ReviewActions({ t, open, onOpen }: { t: Tx; open: boolean; onOpen: () => void }) {
  const s = useStore(), ui = useUi(), d = s.data, matched = !!t.review && !!t.matched
  const approve = () => {
    if (open) { const e = document.getElementById(`cat-${t.id}`); ui.toast('Select a category first'); if (!e) return onOpen(); e.focus(); return }
    const mate = isTransfer(d, t) ? d.tx.get(t.transferId!)! : null
    ui.toast('Transaction approved', s.write(bulkApprove(mate && !mate.matched ? [t, mate] : [t]).changes))
  }
  return <div className="tx-acts">
    {t.review && <button className="approve" onClick={approve}><Icon name="check" /><span>Approve</span></button>}
    <button title="Edit" aria-label="Edit" onClick={onOpen}><Icon name="gear" /><span>Edit</span></button>
    {matched ? <button title="Separate" aria-label="Separate" onClick={() => ui.toast('Entries separated', s.write(separate(t)))}><Icon name="split" /><span>Separate</span></button>
      : t.review && <button title="Reject" aria-label="Reject" onClick={() => ui.toast('Transaction rejected', s.write(deleteTx(d, t)), 'deleted')}><Icon name="close" /><span>Reject</span></button>}</div>
}
// Category of a waiting entry. Other waiting entries of the same payee without a category receive it as well.
function ReviewCategory({ t }: { t: Tx }) {
  const s = useStore(), ui = useUi(), d = s.data
  const set = (categoryId: string | null) => { const more = categoryId && !t.categoryId && bankName(t) ? sameName(d, t).filter(x => !x.categoryId && !x.splits?.length) : [], undo = s.write([t, ...more].map(x => ({ kind: 'tx' as const, id: x.id, patch: { categoryId } }))); if (more.length) ui.toast(`Also applied to ${more.length} waiting ${more.length === 1 ? 'entry' : 'entries'}`, undo, 'note') }
  return <span className={`cat-pick ${t.categoryId ? '' : 'yellow'}`} onClick={e => e.stopPropagation()}><CategorySelect id={`cat-${t.id}`} label={`Category of ${t.payee || 'transaction'}`} data={d} value={t.categoryId} onChange={set} /></span>
}
// Amounts of a row. first is in the currency of the account, below is the value in the budget currency where that differs, and orig is the amount at the point of sale.
// Wide screens have a column for each of them.
// Across accounts, phones show only the entered amount and its value in the budget currency. Within an account the booked amount leads, because the balance counts in it.
const amountsOf = (s: Store, t: Tx, wide: boolean, across: boolean) => {
  const own = s.data.account.get(t.accountId)!.currency, base = s.budget().currency, value = own === base ? null : budgetValue(t, own, base, s.rates) || null, worth = value === null ? '' : money(value, base), orig = t.origCurrency && t.origAmount != null ? money(t.origAmount, t.origCurrency) : ''
  if (wide || !across) return { first: money(t.amount, own), below: worth, orig: !worth || t.origCurrency !== base ? orig : '' }
  const first = orig || money(t.amount, own), below = own === base ? money(t.amount, own) : worth
  return { first, below: below === first ? '' : below, orig: '' }
}
export function TxRow({ t, onOpen, accountName = true, picked, onPick, reviewing, open = false }: { reviewing?: boolean; open?: boolean; t: Tx; onOpen: (t: Tx, e?: MouseEvent) => void; accountName?: boolean; picked?: boolean; onPick?: (t: Tx, e: MouseEvent) => void }) {
  const s = useStore(), d = s.data, a = d.account.get(t.accountId)!, l = describeTx(d, t), needs = !l.sub && a.kind !== 'tracking' && !isTransfer(d, t), wide = useWide(), sums = amountsOf(s, t, wide, accountName)
  const Main = reviewing ? 'div' : 'button', choose = reviewing && !t.splits?.length && a.kind !== 'tracking' && !isTransfer(d, t), bank = reviewing && t.review ? t.matched?.entry : undefined
  const what = <span className="what">{choose ? <ReviewCategory t={t} /> : l.sub ? <span className="chip">{l.sub}</span> : needs ? <span className="chip yellow">Needs a category</span> : null}{!!t.photos?.length && <Icon name="camera" />}</span>
  const memo = (t.memo || !!t.tags?.length) && <span className="memo">{t.tags?.map(x => <Fragment key={x}><span className="tag">#{x}</span> </Fragment>)}{t.memo}</span>, account = accountName && <span className="acc">{a.name}</span>
  return (
    <div className={`tx ${accountName ? '' : 'single'} ${needs ? 'needs' : t.review ? 'review' : ''} ${picked ? 'picked' : ''}`}>
      {onPick && <button className={`mark ${picked ? 'on' : ''}`} role="checkbox" aria-checked={!!picked} aria-label={`Select ${l.title || 'transaction'}, ${spoken(t.amount, a.currency)}`} onClick={e => onPick(t, e)}><i>{picked && <Icon name="check" />}</i></button>}
      <Main className="tx-main" aria-pressed={reviewing ? undefined : picked} onClick={(e: MouseEvent) => onOpen(t, e)}>
        <span className="payee">{l.title}</span><span className={`num amount-cell ${wide ? 'sums' : ''} ${t.amount > 0 ? 'plus' : ''}`}>{wide && sums.orig && <small className="orig">{sums.orig}</small>}{wide && sums.below && <small className="worth">{sums.below}</small>}<span className="booked">{sums.first}</span></span>
        {wide ? <><span className="meta">{what}{memo}</span>{account}</> : <span className="second"><span className="meta">{what}{account}{memo}</span>{(sums.orig || sums.below) && <span className="others num">{sums.orig && <small>{sums.orig}</small>}{sums.below && <small className="below">{sums.below}</small>}</span>}</span>}
      </Main>
      {bank && <p className="bank-line">Matches the bank entry {[dateLabel(bank.date!), bank.imported || bank.payee, money(bank.amount!, a.currency)].filter(Boolean).join(', ')}</p>}
      {reviewing && <ReviewActions t={t} open={open} onOpen={() => onOpen(t)} />}
    </div>
  )
}
const describeTx = (d: Data, t: Tx) => isTransfer(d, t) ? { title: `Transfer ${t.amount < 0 ? 'to' : 'from'} ${d.account.get(d.tx.get(t.transferId!)!.accountId)?.name ?? ''}`, sub: t.categoryId ? d.category.get(t.categoryId)?.name ?? '' : '' }
  : { title: t.payee, sub: t.categoryId === INCOME ? 'Ready to budget' : t.splits?.length ? `Split: ${t.splits.map(p => (p.categoryId ? d.category.get(p.categoryId)?.name : null) ?? 'without category').join(', ')}` : t.categoryId ? d.category.get(t.categoryId)?.name ?? '' : '' }

// Planned transaction with its next date
function PlannedRow({ s: p, date, onOpen }: { s: Schedule; date: string; onOpen: (s: Schedule) => void }) {
  const d = useStore().data, a = d.account.get(p.accountId)!
  return <div className="tx planned"><button className="tx-main" onClick={() => onOpen(p)}><span className="payee">{p.toAccountId ? `Transfer to ${d.account.get(p.toAccountId)!.name}` : p.payee}</span><span className={`num amount-cell ${p.amount > 0 ? 'plus' : ''}`}>{money(p.amount, p.currency ?? a.currency)}</span><span className="meta"><span className="what"><Icon name="repeat" /><span>{`${dateLabel(date)}, ${REPEAT[p.every].toLowerCase()}`}</span>{!!p.splits?.length && <span className="chip">Split</span>}{p.categoryId && <span className="chip">{p.categoryId === INCOME ? 'Ready to budget' : d.category.get(p.categoryId)?.name}</span>}</span></span><span className="acc">{a.name}</span></button></div>
}

// Every plan once with its next date, folded until it is opened
function Plans({ accountId, onOpen }: { accountId?: string; onOpen: (s: Schedule) => void }) {
  const d = useStore().data, [open, setOpen] = useState(false), seen = new Set<string>(), last = live(d.schedule).reduce((m, p) => (p.start > m ? p.start : m), addDays(today(), 370))
  const list = upcoming(d, '0000', last).filter(({ s }) => (!accountId || s.accountId === accountId || s.toAccountId === accountId) && !seen.has(s.id) && seen.add(s.id))
  return list.length > 0 && <section className="plans"><button aria-expanded={open} onClick={() => setOpen(!open)}><Icon name={open ? 'down' : 'right'} /><b>Planned</b><small>{list.length}</small><span>Next on {dateLabel(list[0].date)}</span></button>{open && list.map(x => <PlannedRow key={x.s.id} s={x.s} date={x.date} onOpen={onOpen} />)}</section>
}

export function TxList({ head, accountId, review, setReview, onOpen, onPlan }: { head: ReactNode; onPlan?: (s: Schedule) => void; accountId?: string; review?: boolean; setReview?: (v: boolean) => void; onOpen: (t: Tx) => void }) {
  const s = useStore(), ui = useUi(), [q, setQ] = useState(''), [limit, setLimit] = useState(100), [picked, setPicked] = useState<Set<string> | null>(null), [saving, setSaving] = useState(false), [compare, setCompare] = useState(false), [tag, setTag] = useState(''), last = useRef(''), d = s.data, b = s.budget(), waiting = useReview(), t0 = q.trim().toLowerCase()
  const own = live(d.tx).filter(t => d.account.get(t.accountId) && !d.account.get(t.accountId)!.deleted && (!accountId || t.accountId === accountId)), ids = new Set(waiting.list.map(t => t.id))
  const tags = allTags(d), at = tags.some(x => x.name === tag) ? tag : '', list = own.filter(t => (!review || ids.has(t.id)) && (!at || hasTag(t, at))).filter(t => { if (!t0) return true; const l = describeTx(d, t); return `${l.title} ${l.sub} ${t.memo ?? ''} ${(t.tags ?? []).map(x => `#${x}`).join(' ')} ${money(t.amount, d.account.get(t.accountId)!.currency)}`.toLowerCase().includes(t0) })
    .sort((x, y) => (x.date < y.date ? 1 : x.date > y.date ? -1 : x.id < y.id ? 1 : -1))
  // Day totals are shown in the currency of the account, or in the budget currency across accounts
  const cur = accountId ? d.account.get(accountId)!.currency : b.currency, days = new Map<string, Tx[]>()
  for (const t of list.slice(0, limit)) days.set(t.date, [...(days.get(t.date) ?? []), t])
  const sum = (l: Tx[]) => l.reduce((n, t) => n + (!accountId && isTransfer(d, t) ? 0 : accountId ? t.amount : budgetValue(t, d.account.get(t.accountId)!.currency, cur, s.rates)), 0)
  // Longest amounts of the visible rows set the widths of the amount columns. A column without amounts has no width.
  const shown = list.slice(0, limit), wide = useWide(), sums = shown.map(t => amountsOf(s, t, wide, !accountId)), column = (l: string[], size: number, gap: number) => { const n = Math.max(0, ...l.map(x => x.length)); return n ? `${Math.ceil(n * size) + gap}px` : '0px' }, widths = { '--orig': column(sums.map(x => x.orig), 6.9, 16), '--worth': column(sums.map(x => x.below), 6.9, 16), '--booked': column(['          ', ...sums.map(x => x.first)], 7.6, 16) } as CSSProperties
  const chosen = picked ? list.filter(t => picked.has(t.id)) : [], doubles = useMemo(() => findDuplicates(d), [s.version]).filter(p => !accountId || p.own.accountId === accountId)
  // Shift selects everything between the last and the current entry
  const toggle = (t: Tx, e?: MouseEvent) => {
    const n = new Set(picked), from = list.findIndex(x => x.id === last.current), to = list.indexOf(t)
    if (e?.shiftKey && from >= 0) for (const x of list.slice(Math.min(from, to), Math.max(from, to) + 1)) n.add(x.id); else if (!n.delete(t.id)) n.add(t.id)
    last.current = t.id; setPicked(n.size || picked ? n : null)
  }
  const ready = list.filter(t => t.review && !waiting.open.has(t.id))
  const open = (t: Tx, e?: MouseEvent) => (picked || e?.ctrlKey || e?.metaKey || e?.shiftKey ? toggle(t, e) : onOpen(t))
  const filters = setReview && (waiting.list.length > 0 || review) && <div className="filters" role="group" aria-label="Filter"><button aria-pressed={!!review} onClick={() => setReview(!review)}>To review<small>{waiting.list.length}</small></button></div>
  const approve = review && ready.length > 0 && !picked && <button className="tool text" onClick={() => ui.toast(`${ready.length} ${ready.length === 1 ? 'transaction' : 'transactions'} approved`, s.write(bulkApprove(ready).changes))}><Icon name="check" />Approve all {ready.length}</button>
  const select = <button className={`tool ${wide ? 'text' : ''} ${picked ? 'on' : ''}`} aria-label="Select several" title="Select several transactions" aria-pressed={!!picked} onClick={() => setPicked(picked ? null : new Set())}><Icon name="tick" />{wide && 'Select'}</button>
  const share = !accountId && <button className="tool" aria-label="Export as CSV" title="Export as CSV" onClick={() => setSaving(true)}><Icon name="share" /></button>
  // On phones search and tags are signs beside the title. A tap opens the search field or the list of tags.
  const [find, setFind] = useState(false), [choosing, setChoosing] = useState(false), menu = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!choosing) return
    const out = (e: PointerEvent) => { if (!menu.current?.contains(e.target as Node)) setChoosing(false) }
    document.addEventListener('pointerdown', out)
    return () => document.removeEventListener('pointerdown', out)
  }, [choosing])
  return (
    <>
      {wide ? <>{head}<div className="toolbar"><label className="search"><Icon name="search" /><input id="search" type="search" placeholder="Search" value={q} onChange={e => setQ(e.target.value)} /></label>{filters}
        {tags.length > 0 && <span className="tag-pick"><Combo id="tag-filter" label="Filter by tag" placeholder="Tags" value={at} options={[...(at ? [{ id: '', name: 'All tags' }] : []), ...tags.map(x => ({ id: x.name, name: `#${x.name}` }))]} onChange={setTag} /></span>}{approve}
        {list.length > 0 && <>{select}{share}</>}</div></>
      : <><div className="list-top">{head}<span className="list-tools">
          {own.length > 0 && <button className={`tool ${find ? 'on' : ''}`} aria-label="Search" aria-expanded={find} onClick={() => { flushSync(() => { setFind(!find); setQ('') }); document.getElementById('search')?.focus() }}><Icon name="search" /></button>}
          {tags.length > 0 && <div className="more" ref={menu}><button className={`tool ${at || choosing ? 'on' : ''}`} aria-label="Filter by tag" aria-haspopup="menu" aria-expanded={choosing} onClick={() => setChoosing(!choosing)}><Icon name="tag" /></button>
            {choosing && <div className="more-menu" role="menu">{[...(at ? [''] : []), ...tags.map(x => x.name)].map(x => <button key={x} role="menuitemradio" aria-checked={!!x && x === at} onClick={() => { setChoosing(false); setTag(x) }}>{x ? `#${x}` : 'All tags'}</button>)}</div>}</div>}
          {list.length > 0 && <>{select}{share}</>}</span></div>
        {(find || at || filters || approve) && <div className="toolbar">{find && <label className="search"><input id="search" type="search" aria-label="Search" value={q} onChange={e => setQ(e.target.value)} /></label>}{at && <button className="active-filter" aria-label="Show all tags" onClick={() => setTag('')}>#{at}<Icon name="close" /></button>}{filters}{approve}</div>}</>}
      {doubles.length > 0 && !picked && <button className="note" onClick={() => setCompare(true)}>{doubles.length} possible {doubles.length === 1 ? 'duplicate' : 'duplicates'}<Icon name="right" /></button>}
      {onPlan && !review && !t0 && !at && !picked && <Plans accountId={accountId} onOpen={onPlan} />}
      {!list.length && <p className="empty">{review ? 'Everything is reviewed.' : 'No transactions found.'}</p>}
      <div className={`txs ${picked ? 'picking' : ''} ${review && !picked ? 'reviewing' : ''}`} style={widths}>{list.length > 0 && <div className={`tx-heads ${accountId ? 'single' : ''}`} aria-hidden="true"><span>Payee</span><span>Category</span>{!accountId && <span>Account</span>}<span>Memo</span><span className="sums">{sums.some(x => x.orig) && <span className="orig">Original</span>}{sums.some(x => x.below) && <span className="worth">{b.currency}</span>}<span className="booked">Amount</span></span></div>}{[...days].map(([day, l]) => <section key={day}><h3><span>{longDate(day)}</span><span className="num">{money(sum(l), cur)}</span></h3>{l.map(t => <TxRow key={t.id} t={t} onOpen={open} onPick={toggle} accountName={!accountId} reviewing={review && !picked} open={waiting.open.has(t.id)} picked={picked ? picked.has(t.id) : undefined} />)}</section>)}</div>
      {list.length > limit && <button className="wide-button" onClick={() => setLimit(limit + 200)}>Show more</button>}
      {picked && <BulkBar list={chosen} total={chosen.length ? money(sum(chosen), cur) : ''} all={list.length} onAll={() => setPicked(new Set(chosen.length === list.length ? [] : list.map(t => t.id)))} onDone={() => setPicked(null)} />}
      {compare && <DuplicateSheet pairs={doubles} onClose={() => setCompare(false)} />}
      {saving && <ExportSheet list={list} account="" onClose={() => setSaving(false)} />}
    </>
  )
}

// Actions for the selected transactions
function BulkBar({ list, total, all, onAll, onDone }: { list: Tx[]; total: string; all: number; onAll: () => void; onDone: () => void }) {
  const s = useStore(), ui = useUi(), d = s.data, [ask, setAsk] = useState<'category' | 'account' | 'payee' | 'tags' | null>(null), [tags, setTags] = useState<string[]>([]), [cat, setCat] = useState<string | null>(null), [name, setName] = useState(''), [acc, setAcc] = useState(''), none = !list.length
  const run = (b: Bulk, done: string) => {
    const n = list.length - b.skipped
    if (b.changes.length) ui.toast(`${n} ${n === 1 ? 'transaction' : 'transactions'} ${done}${b.skipped ? `, ${b.skipped} skipped` : ''}`, s.write(b.changes), done === 'deleted' ? done : b.skipped ? 'note' : undefined); else ui.toast('Nothing to change in this selection')
    setAsk(null); onDone()
  }
  const currencies = new Set(list.map(t => d.account.get(t.accountId)!.currency)), targets = live(d.account).filter(a => !a.closed && currencies.has(a.currency)).sort(bySort), preview = ask === 'account' && acc ? bulkAccount(d, list, acc) : ask === 'category' && cat ? bulkCategory(d, list, cat) : ask === 'payee' && name.trim() ? bulkPayee(d, list, name.trim()) : ask === 'tags' ? bulkTags(list, tags, commonTags(list).filter(t => !tags.includes(t)), allTags(d).map(t => t.name)) : null
  return <>
    <div className="bulk" role="toolbar" aria-label="Selected transactions"><div><b>{list.length} selected</b><small className="num">{total}</small></div>
      <button onClick={onAll}>{list.length === all ? 'Select none' : `Select all ${all}`}</button><button disabled={none} onClick={() => setAsk('category')}>Category</button><button disabled={none} onClick={() => setAsk('payee')}>Payee</button><button disabled={none} onClick={() => { setTags(commonTags(list)); setAsk('tags') }}>Tags</button><button disabled={none} onClick={() => setAsk('account')}>Account</button><button disabled={none} onClick={() => run(bulkApprove(list), 'approved')}>Approve</button><button disabled={none} className="red" onClick={() => run(bulkDelete(d, list), 'deleted')}>Delete</button><button aria-label="End selection" onClick={onDone}><Icon name="close" /></button></div>
    {ask && <Sheet small title={{ category: 'Set category', account: 'Move to account', payee: 'Rename payee', tags: 'Change tags' }[ask]} sub={`${list.length} ${list.length === 1 ? 'transaction' : 'transactions'}`} onClose={() => setAsk(null)}>
      {ask === 'tags' ? <Field label="Tags"><TagField id="bulk-tags" value={tags} onChange={setTags} /></Field> : ask === 'payee' ? <Field label="Payee" hint="For bank transactions, the name is also used in the future."><PayeeField id="bulk-payee" data={d} value={name} onChange={setName} /></Field> : ask === 'category' ? <Field label="Category"><CategorySelect id="bulk-category" data={d} value={cat} onChange={setCat} /></Field> : <Field label="Account" hint="Amounts are not converted, so only accounts with the same currency are listed."><select id="bulk-account" value={acc} onChange={e => setAcc(e.target.value)}><option value="">Select account</option>{targets.map(a => <option key={a.id} value={a.id}>{a.name} ({a.currency})</option>)}</select></Field>}
      {preview && ask !== 'tags' && preview.skipped > 0 && <p className="hint">{preview.skipped} {preview.skipped === 1 ? 'entry stays' : 'entries stay'} unchanged: {ask === 'payee' ? 'transfers have no payee.' : ask === 'category' ? 'transfers and entries in tracking accounts have no category.' : 'transfers, entries in another currency and entries that are already there.'}</p>}
      <button className="primary" disabled={ask !== 'tags' && !preview?.changes.length} onClick={() => run(preview!, { category: 'changed', account: 'moved', payee: 'renamed', tags: 'tagged' }[ask])}>Apply</button></Sheet>}
  </>
}

// Pairs of a bank entry and an entered or migrated one that probably describe the same payment
function DuplicateSheet({ pairs, onClose }: { pairs: Pair[]; onClose: () => void }) {
  const s = useStore(), ui = useUi(), join = (l: Pair[]) => ui.toast(`${l.length} ${l.length === 1 ? 'duplicate' : 'duplicates'} joined`, s.write(l.flatMap(mergePair)))
  const line = (t: Tx, from: string) => <span className="name">{t.payee}<small>{[dateLabel(t.date), from, t.categoryId && t.categoryId !== INCOME && s.data.category.get(t.categoryId)?.name].filter(Boolean).join(', ')}</small></span>
  return <Sheet title="Possible duplicates" onClose={onClose}>
    {!pairs.length ? <p className="empty">No possible duplicates are left.</p> : <><p className="hint">Same account and amount, close dates. Joining keeps the entered transaction.</p>
      <ul className="doubles">{pairs.map(p => <li key={p.bank.id}><div className="pair-line">{line(p.own, 'entered')}<b className="num">{money(p.own.amount, s.data.account.get(p.own.accountId)!.currency)}</b></div><div className="pair-line">{line(p.bank, 'from the bank')}</div>
        <div className="chips"><button onClick={() => join([p])}>Join</button><button onClick={() => s.write([{ kind: 'tx', id: p.own.id, patch: { apart: [...(p.own.apart ?? []), p.bank.id] } }])}>Keep both</button></div></li>)}</ul>
      {pairs.length > 1 && <button className="primary" onClick={() => join(pairs)}>Join all {pairs.length}</button>}</>}
  </Sheet>
}

export function ExportSheet({ list, account, onClose }: { list: Tx[]; account: string; onClose: () => void }) {
  const s = useStore(), ui = useUi(), [from, setFrom] = useState(list.at(-1)!.date), [to, setTo] = useState(list[0].date), [style, setStyle] = useState<CsvStyle>('local'), rows = list.filter(t => t.date >= from && t.date <= to)
  const save = async () => { try { await saveFile(`transactions-${account ? `${account.replace(/[^\p{L}\p{N}]+/gu, '-')}-` : ''}${from}-${to}.csv`, toCsv(s.data, s.rates, rows, style), 'text/csv'); onClose() } catch { ui.toast('The file could not be saved') } }
  return <Sheet small title="Export as CSV" sub={account || 'All accounts'} onClose={onClose}>
    <div className="pair"><Field label="From"><input id="export-from" type="date" value={from} onChange={e => e.target.value && setFrom(e.target.value)} /></Field><Field label="To"><input id="export-to" type="date" value={to} onChange={e => e.target.value && setTo(e.target.value)} /></Field></div>
    <div className="field"><span>Format</span><Segments label="Format" value={style} onChange={setStyle} options={[['local', 'Excel, 1,50'], ['plain', 'Standard, 1.50']]} /><small>{style === 'local' ? 'Semicolon and decimal comma, for Excel with Danish or German settings' : 'Comma and decimal point, for other programs'}</small></div>
    <p className="hint">{rows.length} {rows.length === 1 ? 'transaction' : 'transactions'}.{!account && ' A search or filter in the list also applies to the export.'} Parts of a split are separate lines.</p>
    <button className="primary" disabled={!rows.length} onClick={save}>Save file</button></Sheet>
}

// Last choices in the entry form, stored per device
const recall = (key: string) => { try { return localStorage.getItem(`budget-last-${key}`) } catch { return null } }
const remember = (key: string, v: string) => { try { localStorage.setItem(`budget-last-${key}`, v) } catch { /* The next form then starts with the defaults */ } }

type Mode = 'out' | 'in' | 'transfer'
export function TxSheet({ tx: entry, plan, accountId, onClose }: { tx?: Tx; plan?: Schedule; accountId?: string; onClose: () => void }) {
  // A planned transaction is edited in the same form
  const s = useStore(), tx: Tx | undefined = useMemo(() => {
    if (!plan) return entry
    const { currency, ...rest } = plan, amount = bookedAmount(s.data, plan, plan.start, s.rates) ?? 0
    return { ...rest, date: plan.start, amount, splits: plan.splits?.length ? scaleSplits(plan.splits, amount) : null, origCurrency: currency ?? null, origAmount: currency ? plan.amount : null }
  }, [entry, plan])
  const ui = useUi(), wide = useWide(), services = useServices(), d = s.data, accounts = live(d.account).filter(a => !a.closed || a.id === tx?.accountId).sort(bySort)
  const pair = tx?.transferId && isTransfer(d, tx) ? d.tx.get(tx.transferId) : undefined, from = pair && tx!.amount > 0 ? pair : tx, into = pair && tx!.amount > 0 ? tx : pair
  const [mode, setMode] = useState<Mode>(pair || plan?.toAccountId ? 'transfer' : tx && (plan ?? tx).amount > 0 ? 'in' : 'out'), [acc, setAcc] = useState(from?.accountId ?? accountId ?? accounts.find(a => a.id === recall('account'))?.id ?? accounts[0]?.id ?? '')
  const [to, setTo] = useState(into?.accountId ?? plan?.toAccountId ?? accounts.find(a => a.id !== acc)?.id ?? '')
  // Currency last used with an account, otherwise its own
  const usual = (id: string) => { const c = recall(`currency:${id}`); return c && MAIN.includes(c) ? c : d.account.get(id)?.currency ?? 'DKK' }
  const own = d.account.get(acc)?.currency ?? 'DKK', target = d.account.get(to)?.currency ?? 'DKK', foreign = !!tx?.origCurrency && !pair
  const [cur, setCur] = useState(foreign ? tx!.origCurrency! : tx ? own : usual(acc)), [amount, setAmount] = useState<number | null>(from ? Math.abs(foreign ? tx!.origAmount! : from.amount) : null)
  // Code typed for an exceptional currency, null while a listed one is selected
  const [other, setOther] = useState<string | null>(null)
  const setCurrency = (c: string) => {
    // Keeps the typed number when the number of decimals differs
    if (amount !== null && digits(c) !== digits(cur)) setAmount(Math.round(amount * 10 ** (digits(c) - digits(cur))))
    setCur(c); setBooked(null)
    if (c !== own && c in CURRENCIES) services?.refreshRates([c, own])
  }
  // Manually corrected amounts take precedence over the converted ones
  const [booked, setBooked] = useState<number | null>(foreign ? Math.abs(tx!.amount) : null), [received, setReceived] = useState<number | null>(into ? into.amount : plan?.received ?? null)
  const [payee, setPayee] = useState(tx?.payee ?? ''), [cat, setCat] = useState<string | null>(from?.categoryId ?? null), [date, setDate] = useState(tx?.date ?? today()), [text, setText] = useState(() => joinMemo(tx?.memo ?? '', from?.tags ?? plan?.tags ?? [])), source = tx && !plan ? planOf(d, from!) : undefined, [every, setEvery] = useState<Repeat | ''>(plan?.every ?? source?.every ?? '')
  const [splits, setSplits] = useState<{ categoryId: string | null; amount: number | null }[] | null>(tx?.splits?.length ? tx.splits.map(x => ({ ...x, amount: Math.abs(x.amount) })) : null)
  const [tried, setTried] = useState(false), [always, setAlways] = useState(true), [odd, setOdd] = useState<string[]>(() => (from?.tags ?? plan?.tags ?? []).filter(t => !isWord(t))), [photos, setPhotos] = useState<Photo[]>((from?.photos ?? []).map(id => ({ id })))
  const converted = amount === null ? null : convert(amount, cur, own, date, s.rates), native = cur === own ? amount : booked ?? converted
  const arriving = amount === null ? null : own === target ? amount : received ?? convert(amount, own, target, date, s.rates)
  const rate = s.rates.rate(cur, own, date), tracking = d.account.get(acc)?.kind === 'tracking', needsCategory = !tracking && (mode !== 'transfer' || d.account.get(to)?.kind === 'tracking')
  // Value in the budget currency. A corrected amount keeps its own rate.
  const base = s.budget().currency, based = native === null || own === base ? null : tx && !plan && native === Math.abs(tx.amount) && date === tx.date && acc === tx.accountId ? Math.abs(budgetValue(tx, own, base, s.rates)) : convert(native, own, base, date, s.rates), [rebook, setRebook] = useState(false)
  // Split parts are entered in the account currency
  const rest = splits && native !== null ? native - splits.reduce((x, p) => x + (p.amount ?? 0), 0) : 0
  // Value of a planned entry in the budget currency
  const worth = own === base ? native : based
  // Repeated entries and new entries with a future date become planned transactions
  const planned = !!plan || (!tx && (every !== '' || date > today())), repeats = !!tx && !plan && !source && every !== '', unrated = (planned || repeats) && mode !== 'transfer' && cur !== own && !(cur in CURRENCIES)
  const problem = !accounts.length ? 'An account is needed first.' : other !== null && other.length !== 3 && mode !== 'transfer' ? 'Enter the code of the other currency.' : !amount ? 'Enter an amount.' : unrated ? `Planned entries in ${cur} are not possible, because no daily rate exists.` : native === null || (native === 0 && cur !== own) ? `No exchange rate for ${cur}. Enter the booked amount.` : mode === 'transfer' && (!to || to === acc) ? 'Choose two different accounts.' : mode === 'transfer' && !arriving ? 'Enter the received amount.' : splits && mode !== 'transfer' && rest !== 0 ? `Split amounts differ from the total by ${money(rest, own)}.` : ''
  const switchAccount = (id: string) => { setOther(null); if (!tx && mode !== 'transfer') setCur(usual(id)); else if (cur === own) setCur(d.account.get(id)?.currency ?? 'DKK'); setAcc(id); setBooked(null); setReceived(null) }
  // A changed name of a bank entry can apply to later entries of the same payee
  const name = payee.trim(), known = tx && !plan && mode !== 'transfer' ? bankName(tx) : '', renamed = !!known && !!name && name !== tx!.payee, others = useMemo(() => (known ? sameName(d, tx!) : []), [known, s.version])
  const save = () => {
    if (problem || native === null) { setTried(true); if (!amount) document.getElementById('amount')?.focus(); return }
    if (!tx) { remember('account', acc); if (mode !== 'transfer' && MAIN.includes(cur)) remember(`currency:${acc}`, cur) }
    // Every #word of the memo is stored as a tag
    const { memo, tags: words } = splitMemo(text, allTags(d).map(t => t.name)), tags = [...words, ...odd]
    const changes: Change[] = [], base = { date, memo, review: false, ...(tx?.matched ? { matched: null } : {}), deleted: false, ...(tags.length || from?.tags?.length ? { tags } : {}) }
    const sign = mode === 'in' ? 1 : -1, parts: Split[] | null = splits?.length && mode !== 'transfer' ? splits.filter(p => p.amount).map(p => ({ categoryId: p.categoryId, amount: sign * p.amount! })) : null
    const schedule = (id: string): Schedule => ({ id, accountId: acc, amount: sign * amount!, payee: mode === 'transfer' ? '' : payee.trim(), memo, categoryId: parts || !needsCategory ? null : cat, start: date, every: every || 'once', currency: mode !== 'transfer' && cur !== own ? cur : null, toAccountId: mode === 'transfer' ? to : null, received: mode === 'transfer' && own !== target ? received : null, splits: parts, ...(tags.length || plan?.tags?.length ? { tags } : {}), ...(plan?.day && date !== plan.start ? { day: null } : {}) })
    if (planned) {
      const id = plan?.id ?? newId(), v = schedule(id)
      const undo = s.write([{ kind: 'schedule', id, patch: { ...v, deleted: false } }]), before = d.tx.size
      if (services) services.backend.enterDue(today()); else s.enter(dueChanges(s.data, today(), s.rates))
      ui.toast(plan ? 'Planned transaction updated' : 'Transaction planned', s.data.tx.size > before ? undefined : undo, 'edit')
      return onClose()
    }
    for (const p of photos) if (p.data) services?.backend.photos.put(p.id, p.data).catch(() => services.backend.onError('The photo could not be stored on this device. Free storage may be needed.'))
    const pictures = photos.length || from?.photos?.length ? { photos: photos.map(p => p.id) } : {}
    if (mode === 'transfer') {
      const a = from?.id ?? newTxId(date), b = into?.id ?? newTxId(date)
      changes.push({ kind: 'tx', id: a, patch: { ...base, ...pictures, accountId: acc, amount: -amount!, payee: '', categoryId: needsCategory ? cat : null, transferId: b, splits: null, origAmount: null, origCurrency: null } })
      changes.push({ kind: 'tx', id: b, patch: { ...base, accountId: to, amount: arriving, payee: '', categoryId: into?.categoryId ?? null, transferId: a, splits: null, origAmount: null, origCurrency: null } })
    } else {
      if (pair) changes.push({ kind: 'tx', id: pair.id, patch: { deleted: true } })
      changes.push({ kind: 'tx', id: tx?.id ?? newTxId(date), patch: { ...base, ...pictures, accountId: acc, amount: sign * native, payee: payee.trim(), categoryId: parts || tracking ? null : cat, transferId: null, splits: parts, origAmount: cur === own ? null : sign * amount!, origCurrency: cur === own ? null : cur } })
    }
    // Other waiting entries of the same payee receive the name and, if they have none, the category
    const follow = known && !parts ? others.flatMap(x => { const patch = { ...(renamed && always && x.payee !== name ? { payee: name } : {}), ...(cat && !tracking && !x.categoryId && !x.splits?.length && (renamed ? always : true) ? { categoryId: cat } : {}) }; return Object.keys(patch).length ? [{ kind: 'tx' as const, id: x.id, patch }] : [] }) : []
    if (renamed && always) changes.push(...renameChanges(d, tx!, name).filter(c => c.kind === 'rule'))
    changes.push(...follow)
    const next = repeats ? continued(date, every as Repeat, today()) : null
    if (next) changes.push({ kind: 'schedule', id: repeatId(from!), patch: { ...schedule(repeatId(from!)), ...next, deleted: false } })
    ui.toast(!tx ? 'Transaction added' : next ? `Saved. The next entry is planned for ${dateLabel(next.start)}.` : follow.length ? `Saved, also applied to ${follow.length} waiting ${follow.length === 1 ? 'entry' : 'entries'}` : renamed && always ? 'Saved. The name applies to later bank entries too.' : 'Transaction updated', s.write(changes), tx && !next && follow.length ? 'note' : undefined)
    onClose()
  }
  // Line below the amount: value in the budget currency. Wide screens show the booked amount for an entry in the budget currency from an account in another one.
  const shown = cur !== base ? (worth ? money(worth, base) : '') : wide && cur !== own && !planned ? (native ? money(native, own) : '') : null
  // An account is shown without its currency unless two accounts have the same name
  const title = (a: Account) => (accounts.some(x => x.id !== a.id && x.name === a.name) ? `${a.name} (${a.currency})` : a.name), splitting = needsCategory && mode !== 'transfer'
  const currency = mode !== 'transfer' && <select id="currency" aria-label="Currency" value={other === null ? cur : 'other'} onChange={e => { if (e.target.value === 'other') setOther(''); else { setOther(null); setCurrency(e.target.value) } }}>{[...new Set([...MAIN, own, ...(other === null ? [cur] : [])])].map(c => <option key={c}>{c}</option>)}<option value="other">Other</option></select>
  const account = <Field icon="bank" key="account" label={mode === 'transfer' ? 'From account' : 'Account'}><select id="account" value={acc} onChange={e => switchAccount(e.target.value)}>{accounts.map(a => <option key={a.id} value={a.id}>{title(a)}</option>)}</select></Field>
  const repeat = <select id="repeat" aria-label="Repeat" disabled={!!source} value={every} onChange={e => setEvery(e.target.value as Repeat)}>{!plan && <option value="">{!tx && date > today() ? 'Once, on that date' : 'Never'}</option>}{(Object.entries(REPEAT) as [Repeat, string][]).filter(([k]) => plan || k !== 'once').map(([k, l]) => <option key={k} value={k}>{l}{source && ', change in the planned entry'}</option>)}</select>
  return (
    <Sheet page title={plan ? 'Edit planned transaction' : tx ? 'Edit transaction' : 'Add transaction'} onClose={onClose} foot={<button className="primary" onClick={save}>{planned ? 'Save plan' : tx?.review ? 'Save and approve' : 'Save'}</button>}>
      <div className={`mode ${mode}`}><Segments label="Type" value={mode} onChange={m => { setMode(m); setOther(null); if (m === 'transfer') setCur(own); else if (mode === 'transfer') setCur(tx ? own : usual(acc)); if (m === 'in' && !tx && !cat) setCat(INCOME); if (m === 'out' && cat === INCOME) setCat(null) }} options={[['in', 'Inflow'], ['out', 'Outflow'], ['transfer', 'Transfer']]} /></div>
      <div className={`amount-row ${mode}`}><AmountInput id="amount" label="Amount" big lead={!currency ? undefined : <span className="currency">{symbol(cur)}<Icon name="down" />{currency}</span>} value={amount} currency={cur} onChange={v => { setAmount(v); setBooked(null); setReceived(null) }} /></div>
      {other !== null && mode !== 'transfer' && <Field label="Other currency" hint={other.length === 3 && !(other in CURRENCIES) ? 'No daily rate exists for this currency. The booked amount is needed.' : 'Three-letter code, for example GBP, JPY or ISK'}><input id="other-currency" list="currencies" maxLength={3} autoCapitalize="characters" autoComplete="off" autoFocus value={other} onChange={e => { const c = e.target.value.toUpperCase().replace(/[^A-Z]/g, ''); setOther(c); if (c.length === 3) setCurrency(c) }} /><datalist id="currencies">{Object.keys(CURRENCIES).filter(c => !MAIN.includes(c)).map(c => <option key={c} value={c}>{CURRENCIES[c]}</option>)}</datalist></Field>}
      {mode !== 'transfer' && (!planned && cur !== own && (rebook || !rate || (!!amount && !native)) ? <label className="booked-line" onFocus={() => setRebook(true)}><span>{wide ? `Booked in ${own}` : 'Booked'}</span><AmountInput id="booked" value={native || null} currency={own} onChange={setBooked} />{!rate && <small>No rate available for this date.</small>}</label>
        : shown !== null && (planned || cur === own || !amount ? <p className="rate-line num">{amount && shown ? shown : '\u00a0'}</p>
          : <button className="rate-line num" title="Change the booked amount" onClick={() => { setRebook(true); setTimeout(() => document.getElementById('booked')?.focus()) }}>{shown || '\u00a0'}</button>))}
      <div className="rows open">
      {mode !== 'transfer' && <Field icon="user" label="Payee"><PayeeField id="payee" data={d} value={payee} onChange={setPayee} onDone={p => { if (!cat && !splits) setCat(lastCategory(d, p) ?? (mode === 'in' ? INCOME : null)) }} /></Field>}
      {renamed && <label className="switch"><input id="always" type="checkbox" checked={always} onChange={e => setAlways(e.target.checked)} /><span>Always use this name for "{known}"</span></label>}
      {mode === 'transfer' && account}
      {mode === 'transfer' && <Field icon="bank" label="To account"><select id="account-to" value={to} onChange={e => { setTo(e.target.value); setReceived(null) }}><option value="">Select account</option>{accounts.filter(a => a.id !== acc).map(a => <option key={a.id} value={a.id}>{title(a)}</option>)}</select></Field>}
      {mode === 'transfer' && own !== target && <Field label={`Received in ${target}`} hint={planned ? 'Without a change, each transfer is converted at the rate of its date.' : 'Converted at the daily rate. Can be replaced by the amount that actually arrived.'}><AmountInput id="received" value={arriving} currency={target} onChange={setReceived} /></Field>}
      {needsCategory && !(splits && mode !== 'transfer') && <Field icon="folder" label="Category"><CategorySelect id="category" data={d} value={cat} onChange={setCat} income={mode !== 'transfer'} /></Field>}
      {splitting && splits && (
        <div className="panel">{splits.map((p, i) => <div className="split" key={i}><CategorySelect id={`split-${i}`} label={`Category of part ${i + 1}`} data={d} value={p.categoryId} onChange={v => setSplits(splits.map((x, j) => (j === i ? { ...x, categoryId: v } : x)))} />
          <AmountInput id={`split-amount-${i}`} label={`Amount of part ${i + 1}`} value={p.amount} currency={own} onChange={v => setSplits(splits.map((x, j) => (j === i ? { ...x, amount: v } : x)))} /></div>)}
          <p className={`left ${rest < 0 ? 'over' : rest ? '' : 'none'}`} aria-live="polite"><span>Left</span><b className="num">{money(rest, own)}</b></p>
          <div className="chips"><button onClick={() => setSplits([...splits, { categoryId: null, amount: rest > 0 ? rest : null }])}>Add part</button><button onClick={() => setSplits(null)}>Remove split</button></div></div>)}
      {mode !== 'transfer' && account}
      <div className="minor"><Field icon="cal" label="Date"><input id="date" type="date" value={date} onChange={e => e.target.value && setDate(e.target.value)} /></Field><Field icon="note" label="Memo"><MemoField id="memo" placeholder="Memo" value={text} onChange={setText} /></Field></div>
      {odd.length > 0 && <Field icon="tag" label="Tags"><span className="tag-field">{odd.map(t => <button type="button" className="tag" key={t} aria-label={`Remove tag ${t}`} onClick={() => setOdd(odd.filter(x => x !== t))}>#{t}<Icon name="close" /></button>)}</span></Field>}
      </div>
      <div className="extras">{splitting && !splits && <button className="plain" onClick={() => setSplits([{ categoryId: cat, amount: native }, { categoryId: null, amount: null }])}><Icon name="split" />Split</button>}
        <label className={`plain ${every ? 'on' : ''}`}><Icon name="repeat" />{every ? REPEAT[every] : 'Repeat'}{repeat}</label>
        {services && !planned && <PhotoField short photos={photos} onChange={setPhotos} newId={newId} />}</div>
      {problem && tried && <p className="note bad" role="alert">{problem}</p>}
      {plan && <button className="danger" onClick={() => { ui.toast('Planned transaction deleted', s.write([{ kind: 'schedule', id: plan.id, patch: { deleted: true } }]), 'deleted'); onClose() }}>Delete planned transaction</button>}
      {tx && !plan && <button className="danger" onClick={() => { ui.toast('Transaction deleted', s.write(deleteTx(d, tx)), 'deleted'); onClose() }}>Delete transaction</button>}
    </Sheet>
  )
}
