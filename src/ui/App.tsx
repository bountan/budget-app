// Navigation, global dialogs and keyboard control.
import { useCallback, useEffect, useRef, useState } from 'react'
import { convert } from '../core/budget'
import { monthOf, today } from '../core/dates'
import { MAIN, currencyLabel, money } from '../core/money'
import { Account, Schedule, Tx, bySort, live } from '../core/types'
import { Approval } from '../data/bank'
import { Change, store } from '../data/store'
import { AccountSheet, Accounts } from './Accounts'
import { BankReturn } from './Bank'
import { Budget } from './Budget'
import { Calendar } from './Calendar'
import { ImportSheet } from './Import'
import { Reports } from './Reports'
import { Page, Settings } from './Settings'
import { TxList, TxSheet, useReview } from './Transactions'
import { toTop } from './viewport'
import { Field, Icon, UiContext, useServices, useStore, useWide } from './kit'

type Tab = 'budget' | 'calendar' | 'transactions' | 'overview' | 'reports' | 'accounts'
const TABS: [Tab, string, string][] = [['budget', 'Budget', 'leaf-budget'], ['calendar', 'Calendar', 'leaf-calendar'], ['transactions', 'All transactions', 'leaf-transactions'], ['overview', 'Overview', 'leaf-overview'], ['reports', 'Reports', 'leaf-reports']]

export function App({ approval, notice }: { approval?: Approval | null; notice?: string }) {
  const s = useStore(), wide = useWide(), services = useServices(), [bank, setBank] = useState<string | null>(null), [tab, setTab] = useState<Tab>('budget'), [month, setMonth] = useState(monthOf(today())), [account, setAccount] = useState<string | null>(null), [review, setReview] = useState(false), [search, setSearch] = useState(false), [menu, setMenu] = useState(false), [fresh, setFresh] = useState(false)
  const [tx, setTx] = useState<Tx | 'new' | null>(null), [plan, setPlan] = useState<Schedule | null>(null), [settings, setSettings] = useState<Page | null>(null), [toast, setToast] = useState<{ text: string; undo?: Change[] | (() => void) } | null>(null), [back, setBack] = useState(approval ?? null), timer = useRef(0), waiting = useReview().list.length
  const show = useCallback((text: string, undo?: Change[] | (() => void)) => { setToast({ text, undo }); clearTimeout(timer.current); timer.current = window.setTimeout(() => setToast(null), 5000) }, [])
  useEffect(() => { if (notice) show(notice) }, [notice])
  const go = (t: Tab, id: string | null = null) => { setTab(t); setAccount(id); setReview(false); setMenu(false); toTop() }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (document.querySelector('.lock')) return
      const typing = /^(INPUT|SELECT|TEXTAREA)$/.test((e.target as HTMLElement).tagName), open = document.querySelector('.sheet,.palette'), mod = e.metaKey || e.ctrlKey
      if (e.key === 'Escape') setMenu(false)
      if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); if (!open) setSearch(true); return }
      if (typing || open) return
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? store.redo() : store.undo(); return }
      if (!mod && !e.altKey && e.key.toLowerCase() === 'a') { e.preventDefault(); setTx('new') }
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [])
  const b = s.budget(), all = live(s.data.account).filter(a => !a.closed).sort(bySort), value = (l: Account[]) => l.reduce((n, a) => n + convert(b.balances.get(a.id) ?? 0, a.currency, b.currency, today(), s.rates), 0)
  // Reminder before the approval of the bank ends
  const link = services?.sync.bank, days = link?.daysLeft ?? null, renew = link?.expired ? 'The approval of the bank has expired. No transactions are fetched.' : link && days !== null && days <= 10 && !link.waiting && link.status?.step === 'ready' ? `The approval of the bank ends in ${days} ${days === 1 ? 'day' : 'days'}.` : ''
  const closed = live(s.data.account).filter(a => a.closed).sort(bySort), sections: [string, Account[]][] = [['Budget', all.filter(a => a.kind !== 'tracking')], ['Tracking', all.filter(a => a.kind === 'tracking')], ['Closed', closed]]
  // Collapsed account groups, stored per device
  const [folded, setFolded] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem('budget-folded') ?? '["Closed"]') } catch { return ['Closed'] } }), fold = (t: string) => { const n = folded.includes(t) ? folded.filter(x => x !== t) : [...folded, t]; setFolded(n); try { localStorage.setItem('budget-folded', JSON.stringify(n)) } catch { /* The state then lasts until the app is closed */ } }
  const tabs = (list: Tab[]) => list.map(id => { const [, label, icon] = TABS.find(t => t[0] === id)!; return <button key={id} aria-label={label} aria-current={tab === id || (id === 'overview' && tab === 'reports') ? 'page' : undefined} onClick={() => go(id)}><Icon name={icon} />{id === 'transactions' && waiting > 0 && <i className="badge" />}</button> })
  return (
    <UiContext.Provider value={{ toast: show }}>
      <div className="app">
        {menu && <div className="scrim" onClick={() => setMenu(false)} />}
        <nav className={`rail ${menu ? 'open' : ''}`} aria-label="Main">
          {services && <button className="budget-switch" aria-label={`Budgets, open: ${services.backend.list.name(services.backend.id)}`} onClick={() => { setMenu(false); setSettings('budgets') }}><b>{services.backend.list.name(services.backend.id)}</b><Icon name="updown" /></button>}
          <button className="find" onClick={() => { setMenu(false); setSearch(true) }}><Icon name="search" />Quick actions<kbd>{/Mac|iP/.test(navigator.platform) ? '\u2318K' : 'Ctrl K'}</kbd></button>
          <div className="rail-main">{[TABS.slice(0, 3), TABS.slice(3)].map(x => x.filter(t => wide || t[0] !== 'calendar')).map((part, i) => <div key={i}>{part.map(([id, label, icon]) => <button key={id} aria-current={tab === id ? 'page' : undefined} onClick={() => go(id)}><Icon name={icon} />{label}{id === 'transactions' && waiting > 0 && <small>{waiting}</small>}</button>)}</div>)}
            {!wide && <div><button aria-current={tab === 'accounts' ? 'page' : undefined} onClick={() => go('accounts')}><Icon name="leaf-bank" />Accounts</button></div>}</div>
          {wide && <div className="rail-accounts"><div className="rail-head"><button className="rail-title" aria-current={tab === 'accounts' && !account ? 'page' : undefined} onClick={() => go('accounts')}><b>Accounts</b><Icon name="right" /></button><button aria-label="New account" title="New account" onClick={() => { setMenu(false); setFresh(true) }}><Icon name="plus" /></button><button aria-label="Account list" title="Account list" onClick={() => go('accounts')}><Icon name="lines" /></button></div>
            {sections.filter(x => x[1].length).map(([title, list]) => <div key={title}><button className="rail-group" aria-expanded={!folded.includes(title)} onClick={() => fold(title)}><Icon name={folded.includes(title) ? 'right' : 'down'} /><span>{title}{title === 'Closed' ? ` (${list.length})` : ''}</span><span className="num">{money(value(list), b.currency)}</span></button>{!folded.includes(title) && list.map(a => <button key={a.id} aria-current={tab === 'accounts' && account === a.id ? 'page' : undefined} onClick={() => go('accounts', a.id)}><span className="name">{a.name}</span><span className="num">{money(b.balances.get(a.id) ?? 0, a.currency)}</span></button>)}</div>)}</div>}
          <div className="rail-end"><button aria-label="Undo" title="Undo" disabled={!s.past.length} onClick={() => s.undo()}><Icon name="undo" /></button><button aria-label="Redo" title="Redo" disabled={!s.future.length} onClick={() => s.redo()}><Icon name="redo" /></button><span className="gap" />{services && !wide && <SyncLine onClick={() => { setMenu(false); setSettings('sync') }} />}<button className="rail-settings" aria-label="Settings" title="Settings" onClick={() => { setMenu(false); setSettings('main') }}><Icon name="gear" /></button></div>
          {services && wide && <SyncLine onClick={() => { setMenu(false); setSettings('sync') }} />}
        </nav>
        <div className="view">
          {waiting > 0 && (wide || tab === 'transactions') && !(tab === 'transactions' && review) && <button className="banner" onClick={() => { go('transactions'); setReview(true) }}><b>!</b><span>{waiting} {waiting === 1 ? 'transaction' : 'transactions'} to review</span><em>Review<Icon name="right" /></em></button>}
          {services?.sync.state.error && !services.sync.state.offline && <button className="note bad" onClick={() => setSettings('sync')}>{services.sync.state.error}<Icon name="right" /></button>}
          {renew && <button className="note" onClick={() => setSettings('bank')}>{renew}<Icon name="right" /></button>}
          {services && !s.data.settings.has('main') && <Welcome onOpen={setSettings} />}
          {tab === 'budget' && <Budget month={month} setMonth={setMonth} />}
          {tab === 'calendar' && <Calendar onTx={setTx} onPlan={setPlan} />}
          {tab === 'transactions' && <main><h1 className="title">All transactions</h1><TxList review={review} setReview={setReview} onOpen={setTx} onPlan={setPlan} /></main>}
          {tab === 'accounts' && <Accounts open={account} setOpen={id => { setAccount(id); toTop() }} onTx={setTx} onPlan={setPlan} onImport={setBank} />}
          {(tab === 'overview' || tab === 'reports') && <Reports overview={tab === 'overview'} onReport={() => go('reports')} onBudget={() => { setMonth(monthOf(today())); go('budget') }} />}
          {s.preview && <p className="sample">Preview with invented data and sample exchange rates. Changes are lost on reload.</p>}
        </div>
        {tab !== 'reports' && tab !== 'overview' && <button className="fab" onClick={() => setTx('new')}><Icon name="plus" />Transaction</button>}
        <nav className="tabs" aria-label="Sections">{tabs(['budget', 'overview', 'transactions'])}<button aria-label="Menu" aria-expanded={menu} onClick={() => setMenu(!menu)}><Icon name="menu" /></button></nav>
      </div>
      {tx && <TxSheet tx={tx === 'new' ? undefined : tx} accountId={account ?? undefined} onClose={() => setTx(null)} />}
      {fresh && <AccountSheet onClose={() => setFresh(false)} />}
      {plan && <TxSheet plan={plan} onClose={() => setPlan(null)} />}
      {bank && s.data.account.get(bank) && <ImportSheet account={s.data.account.get(bank)!} onClose={() => setBank(null)} />}
      {settings && <Settings start={settings} onClose={() => setSettings(null)} />}
      {back && services && <BankReturn approval={back} onDone={open => { setBack(null); if (open) setSettings('bank') }} />}
      {search && <Palette onClose={() => setSearch(false)} actions={[...TABS.filter(t => wide || t[0] !== 'calendar').map(([id, label, icon]) => ({ label, icon, run: () => go(id) })), { label: 'Accounts', icon: 'leaf-bank', run: () => go('accounts') }, { label: 'Add transaction', icon: 'plus', run: () => setTx('new') }, { label: 'Settings', icon: 'gear', run: () => setSettings('main') }, { label: 'Import YNAB budget', icon: 'receipt', run: () => setSettings('ynab') }, ...(services?.backend.list.items() ?? []).filter(x => x.id !== services!.backend.id).map(x => ({ label: `Open budget ${x.name}`, icon: 'layers', run: () => { services!.budgets.open(x.id) } })), ...all.map(a => ({ label: a.name, icon: 'wallet', run: () => go('accounts', a.id) }))]} openTx={t => setTx(t)} />}
      <div className="toast-area" role="status">{toast && <div className="toast">{toast.text}{toast.undo && <button onClick={() => { const u = toast.undo!; if (typeof u === 'function') u(); else store.past.at(-1) === u ? store.undo() : store.write(u); setToast(null) }}>Undo</button>}</div>}</div>
    </UiContext.Provider>
  )
}

// Tells whether every change has reached the data repository
function SyncLine({ onClick }: { onClick: () => void }) {
  useStore()
  const sv = useServices()!, st = sv.sync.state, open = sv.backend.dirty.size > 0, [tone, text] = !st.on ? ['off', 'Sync is off'] : st.offline ? ['off', open ? 'Offline, changes are stored here' : 'Offline'] : st.error ? ['bad', open ? 'Not uploaded yet' : 'Sync failed'] : st.busy ? ['wait', 'Syncing'] : open ? ['wait', 'Upload in a few seconds'] : ['ok', 'All changes synced']
  return <button className={`sync-line ${tone}`} title={st.error || undefined} onClick={onClick}><i /><span>{text}</span></button>
}

// Quick actions: sections, accounts and recent transactions by name
function Palette({ actions, openTx, onClose }: { actions: { label: string; icon: string; run: () => void }[]; openTx: (t: Tx) => void; onClose: () => void }) {
  const s = useStore(), [q, setQ] = useState(''), [at, setAt] = useState(0), t = q.trim().toLowerCase()
  const found = t.length > 1 ? live(s.data.tx).filter(x => `${x.payee} ${x.memo ?? ''}`.toLowerCase().includes(t)).sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 6) : []
  const list = [...actions.filter(a => a.label.toLowerCase().includes(t)), ...found.map(x => ({ label: [x.payee, x.date, money(x.amount, s.data.account.get(x.accountId)?.currency ?? 'DKK')].filter(Boolean).join(', '), icon: 'receipt', run: () => openTx(x) }))], run = (i: number) => { const a = list[i]; if (a) { onClose(); a.run() } }
  return <div className="veil top" onClick={e => e.target === e.currentTarget && onClose()}><div className="palette" role="dialog" aria-modal="true" aria-label="Search">
    <label className="search"><Icon name="search" /><input autoFocus id="palette" placeholder="Search section, account, payee" value={q} onChange={e => { setQ(e.target.value); setAt(0) }} onKeyDown={e => { if (e.key === 'Escape') onClose(); if (e.key === 'Enter') run(at); if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setAt(Math.max(0, Math.min(list.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))) } }} /></label>
    <ul>{list.map((a, i) => <li key={i}><button className={i === at ? 'at' : ''} onPointerEnter={() => setAt(i)} onClick={() => run(i)}><Icon name={a.icon} />{a.label}</button></li>)}{!list.length && <li className="empty">Nothing found.</li>}</ul></div></div>
}

// First start: currency of the budget, or connection to existing data
function Welcome({ onOpen }: { onOpen: (p: Page) => void }) {
  const s = useStore(), [currency, setCurrency] = useState('DKK')
  return (
    <section className="card report welcome">
      <h2>Set up the budget</h2>
      <Field label="Budget currency" hint="Can be changed later. Each account has its own currency."><select id="first-currency" value={currency} onChange={e => setCurrency(e.target.value)}>{MAIN.map(c => <option key={c} value={c}>{currencyLabel(c)}</option>)}</select></Field>
      <button className="primary" onClick={() => s.write([{ kind: 'settings', id: 'main', patch: { currency } }])}>Start with an empty budget</button>
      <div className="welcome-links"><button className="tool text" onClick={() => onOpen('ynab')}><Icon name="receipt" />Import a YNAB budget</button><button className="tool text" onClick={() => onOpen('sync')}><Icon name="repeat" />Connect to an existing budget</button><button className="tool text" onClick={() => onOpen('backup')}><Icon name="note" />Restore a backup file</button></div>
    </section>
  )
}
