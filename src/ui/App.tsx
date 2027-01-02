// Navigation, global dialogs and keyboard control.
import { useCallback, useEffect, useRef, useState } from 'react'
import { convert } from '../core/budget'
import { monthOf, today } from '../core/dates'
import { MAIN, currencyLabel } from '../core/money'
import { money, useConcealed } from './amounts'
import { Account, Schedule, Tx, bySort, live } from '../core/types'
import { Approval } from '../data/bank'
import { Change, store } from '../data/store'
import { AccountSheet, Accounts } from './Accounts'
import { BankReturn } from './Bank'
import { Budget } from './Budget'
import { ImportSheet } from './Import'
import { Reports } from './Reports'
import { Page, Settings } from './Settings'
import { TxList, TxSheet, useReview } from './Transactions'
import { toTop } from './viewport'
import { Conceal, Field, Icon, Notice, UiContext, useServices, useStore, useWide, touchPad, useNav, NavHandle } from './kit'
import { Keypad } from './Keypad'

type Tab = 'budget' | 'transactions' | 'dashboard' | 'reports' | 'accounts'
const TABS: [Tab, string, string][] = [['budget', 'Budget', 'budget'], ['transactions', 'All transactions', 'transactions'], ['dashboard', 'Dashboard', 'overview'], ['reports', 'Reports', 'reports']]

export function App({ approval, notice }: { approval?: Approval | null; notice?: string }) {
  // Hiding amounts draws every page again
  useConcealed()
  const s = useStore(), wide = useWide(), services = useServices(), [bank, setBank] = useState<string | null>(null), [place, setTab] = useState<Tab>('budget'), [month, setMonth] = useState(monthOf(today())), [account, setAccount] = useState<string | null>(null), [review, setReview] = useState(false), [menu, setMenu] = useState(false), [fresh, setFresh] = useState(false)
  const [tx, setTx] = useState<Tx | 'new' | null>(null), [plan, setPlan] = useState<Schedule | null>(null), [settings, setSettings] = useState<Page | null>(null), [toast, setToast] = useState<{ text: string; undo?: Change[] | (() => void) } | null>(null), [back, setBack] = useState(approval ?? null), timer = useRef(0), waiting = useReview().list.length, nav = useNav(), slim = wide && nav.slim
  // On phones the dashboard is the first view of the reports
  const tab = place === 'dashboard' && !wide ? 'reports' : place
  const show = useCallback((text: string, undo?: Change[] | (() => void), kind?: Notice) => { const narrow = !matchMedia('(min-width:1000px)').matches; if (narrow && (kind === 'edit' || (undo && !kind))) return; setToast({ text, undo: narrow && kind === 'note' ? undefined : undo }); clearTimeout(timer.current); timer.current = window.setTimeout(() => setToast(null), 5000) }, [])
  useEffect(() => { if (notice) show(notice) }, [notice])
  // Every click in the menu opens the page anew
  const [visit, setVisit] = useState(0), go = (t: Tab, id: string | null = null) => { setTab(t); setVisit(n => n + 1); setAccount(id); setReview(false); setMenu(false); toTop() }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (document.querySelector('.lock')) return
      const typing = /^(INPUT|SELECT|TEXTAREA)$/.test((e.target as HTMLElement).tagName), open = document.querySelector('.sheet'), mod = e.metaKey || e.ctrlKey
      if (e.key === 'Escape') setMenu(false)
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
  const tabs = (list: Tab[]) => list.map(id => { const [, label, icon] = TABS.find(t => t[0] === id)!; return <button key={id} aria-label={label} aria-current={tab === id ? 'page' : undefined} onClick={() => go(id)}><Icon name={icon} />{id === 'transactions' && waiting > 0 && <i className="badge" />}</button> })
  return (
    <UiContext.Provider value={{ toast: show }}>
      <div className="app">
        {menu && <div className="scrim" onClick={() => setMenu(false)} />}
        <nav className={`rail ${menu ? 'open' : ''} ${slim ? 'slim' : ''}`} aria-label="Main">
          {services && <button className="budget-switch" aria-label={`Budgets, open: ${services.backend.list.name(services.backend.id)}`} title={slim ? services.backend.list.name(services.backend.id) : undefined} onClick={() => { setMenu(false); setSettings('budgets') }}><b>{services.backend.list.name(services.backend.id)}</b><Icon name="updown" /></button>}
          <div className="rail-main"><div>{TABS.filter(x => wide || x[0] !== 'dashboard').map(([id, label, icon]) => <button key={id} title={slim ? label : undefined} aria-current={tab === id ? 'page' : undefined} onClick={() => go(id)}><Icon name={icon} /><span>{label}</span>{id === 'transactions' && waiting > 0 && <small>{waiting}</small>}</button>)}</div>
            {(!wide || slim) && <div><button title={slim ? 'Accounts' : undefined} aria-current={tab === 'accounts' ? 'page' : undefined} onClick={() => go('accounts')}><Icon name="bank" /><span>Accounts</span></button></div>}
            {!wide && <div className="apart"><button className="rail-settings" onClick={() => { setMenu(false); setSettings('main') }}><Icon name="gear" />Settings</button></div>}</div>
          {wide && !slim && <div className="rail-accounts"><div className="rail-head"><button className="rail-title" aria-current={tab === 'accounts' && !account ? 'page' : undefined} onClick={() => go('accounts')}><b>Accounts</b><Icon name="right" /></button></div>
            {sections.filter(x => x[1].length).map(([title, list]) => <div key={title}><button className="rail-group" aria-expanded={!folded.includes(title)} onClick={() => fold(title)}><Icon name={folded.includes(title) ? 'right' : 'down'} /><span>{title}{title === 'Closed' ? ` (${list.length})` : ''}</span><span className="num">{money(value(list), b.currency)}</span></button>{!folded.includes(title) && list.map(a => <button key={a.id} aria-current={tab === 'accounts' && account === a.id ? 'page' : undefined} onClick={() => go('accounts', a.id)}><span className="name">{a.name}</span><span className="num">{money(b.balances.get(a.id) ?? 0, a.currency)}</span></button>)}</div>)}</div>}
          <div className="rail-end">{!wide && <><span className="gap" /><Conceal /></>}{services && <SyncLine onClick={() => { setMenu(false); setSettings('sync') }} />}{wide && <><span className="gap" /><button className="rail-settings" aria-label="Settings" title="Settings" onClick={() => { setMenu(false); setSettings('main') }}><Icon name="gear" /></button><button className="rail-fold" aria-label={slim ? 'Show full sidebar' : 'Reduce sidebar to signs'} title={slim ? 'Show full sidebar' : 'Reduce sidebar to signs'} aria-expanded={!slim} onClick={() => nav.fold(!slim)}><Icon name={slim ? 'unfold' : 'fold'} /></button></>}</div>
          {wide && <NavHandle width={nav.width} put={nav.put} />}
        </nav>
        <div className="view">
          {waiting > 0 && (wide || tab === 'transactions') && !(tab === 'transactions' && review) && <button className="banner" onClick={() => { go('transactions'); setReview(true) }}><Icon name="alert" /><span>{waiting} {waiting === 1 ? 'transaction' : 'transactions'} to review</span><em>Review<Icon name="right" /></em></button>}
          {services?.sync.state.error && !services.sync.state.offline && <button className="note bad" onClick={() => setSettings('sync')}>{services.sync.state.error}<Icon name="right" /></button>}
          {renew && <button className="note" onClick={() => setSettings('bank')}>{renew}<Icon name="right" /></button>}
          {services && !s.data.settings.has('main') && <Welcome onOpen={setSettings} />}
          {tab === 'budget' && <Budget month={month} setMonth={setMonth} />}
          {tab === 'transactions' && <main><TxList head={<h1 className="title">All transactions</h1>} review={review} setReview={setReview} onOpen={setTx} onPlan={setPlan} /></main>}
          {tab === 'accounts' && <Accounts open={account} setOpen={id => { setAccount(id); toTop() }} onTx={setTx} onPlan={setPlan} onImport={setBank} />}
          {(tab === 'reports' || tab === 'dashboard') && <Reports key={visit} board={tab === 'dashboard'} onBoard={on => setTab(on ? 'dashboard' : 'reports')} onBudget={() => { setMonth(monthOf(today())); go('budget') }} />}
          {s.preview && <p className="sample">Preview with invented data and sample exchange rates. Changes are lost on reload.</p>}
        </div>
        {tab !== 'reports' && tab !== 'dashboard' && <button className="fab" onClick={() => setTx('new')}><Icon name="plus" />Transaction</button>}
        <nav className="tabs" aria-label="Sections">{tabs(['budget', 'reports', 'transactions'])}<button aria-label="Menu" aria-expanded={menu} onClick={() => setMenu(!menu)}><Icon name="menu" /></button></nav>
      </div>
      {tx && <TxSheet tx={tx === 'new' ? undefined : tx} accountId={account ?? undefined} onClose={() => setTx(null)} />}
      {fresh && <AccountSheet onClose={() => setFresh(false)} />}
      {plan && <TxSheet plan={plan} onClose={() => setPlan(null)} />}
      {bank && s.data.account.get(bank) && <ImportSheet account={s.data.account.get(bank)!} onClose={() => setBank(null)} />}
      {settings && <Settings start={settings} onClose={() => setSettings(null)} onAccount={() => { setSettings(null); setFresh(true) }} />}
      {back && services && <BankReturn approval={back} onDone={open => { setBack(null); if (open) setSettings('bank') }} />}
      {touchPad && !wide && <Keypad />}
      <div className="toast-area" role="status">{toast && <div className="toast">{toast.text}{toast.undo && <button onClick={() => { const u = toast.undo!; if (typeof u === 'function') u(); else store.past.at(-1) === u ? store.undo() : store.write(u); setToast(null) }}>Undo</button>}</div>}</div>
    </UiContext.Provider>
  )
}

// Tells by sign and color of its circle whether every change has reached the data repository. Phones add the text for problems.
function SyncLine({ onClick }: { onClick: () => void }) {
  useStore()
  const sv = useServices()!, st = sv.sync.state, open = sv.backend.dirty.size > 0, [tone, text, sign] = !st.on ? ['off', 'Sync is off', 'unsynced'] : st.offline ? ['off', open ? 'Offline, changes are stored here' : 'Offline', 'unsynced'] : st.error ? ['bad', open ? 'Not uploaded yet' : 'Sync failed', 'alert'] : st.busy ? ['wait', 'Syncing', 'clock'] : open ? ['wait', 'Upload in a few seconds', 'clock'] : ['ok', 'All changes synced', 'synced']
  return <button className={`sync-line ${tone}`} aria-label={`Sync: ${text}`} title={st.error ? `${text}: ${st.error}` : text} onClick={onClick}><Icon name={sign} /><span>{text}</span></button>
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
