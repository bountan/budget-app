// Entry point of the app: device storage, rates, sync and offline support.
import { toTop, watchViewport } from './ui/viewport'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Backend } from './data/backend'
import { takeApproval } from './data/bank'
import { BudgetList } from './data/budgets'
import { updateRates } from './data/rates'
import { today } from './core/dates'
import { Change, newId, store } from './data/store'
import { Sync } from './data/sync'
import { dropLink, hideInstall, takeLink } from './data/link'
import { keepCurrent } from './data/update'
import { App } from './ui/App'
import { LockGate } from './ui/Lock'
import { Services, ServicesContext } from './ui/kit'
import { ICONS, setIcon, startIcon } from './ui/icons'
import { EnterPage, InstallPage } from './ui/Link'
import { apply } from './ui/theme'
import '@fontsource-variable/figtree/wght.css'
import './ui/style.css'
import './ui/line.css'

const approval = takeApproval()
apply()
startIcon()
let handed = takeLink()
// A click anywhere in a date field opens the calendar. Browsers without this function keep their own behavior.
document.addEventListener('click', e => { const t = e.target; if (t instanceof HTMLInputElement && t.type === 'date' && !t.disabled) try { t.showPicker() } catch { t.focus() } })
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => apply())

async function start() {
  watchViewport()
  const root = createRoot(document.getElementById('root')!)
  let backend: Backend, sync!: Sync
  // The budget that was open last on this device
  const NAME = 'budget', KEY = 'budget-open', last = () => { try { return localStorage.getItem(KEY) } catch { return null } }
  const open = async (pick: (l: BudgetList) => string) => {
    const b = await Backend.open(store, NAME, pick)
    try { localStorage.setItem(KEY, b.id) } catch { /* The next start then opens the first budget */ }
    return b
  }
  try { backend = await open(l => l.pick(last())) } catch (e) {
    root.render(<p className="note bad">The device storage cannot be opened. Private browsing mode may be active. {String(e)}</p>)
    return
  }
  // Asks the browser not to clear the data when storage runs low
  navigator.storage?.persist?.().catch(() => {})
  const enterDue = () => backend.enterDue(today())
  let rateError = '', signature = ''
  const refreshRates = async (extra: string[] = [], force = false, since = '') => {
    try { await updateRates(backend, extra, force, undefined, since); rateError = '' } catch (e) { rateError = `Exchange rates could not be updated. ${navigator.onLine ? (e instanceof Error ? e.message : String(e)) : 'The device is offline.'}` }
    store.notify()
    enterDue()
  }
  // An app that is already connected does not need the link any more
  if (handed?.step === 'enter' && await backend.shared.get('meta', 'sync')) { dropLink(); handed = null }
  const handIcon = handed && ICONS.some(i => i.id === handed!.link.icon) ? handed.link.icon : null
  if (handed?.step === 'enter' && handIcon) setIcon(handIcon)
  let used = false
  const show = (notice?: string) => {
    sync = new Sync(backend)
    sync.onState = () => store.refresh()
    sync.onGone = () => { load(l => l.pick(null), 'This budget was deleted on another device.') }
    backend.onError = text => alert(text)
    if (handed) {
      const { step, link } = handed, pic = handIcon ?? ICONS[0].id, next = (drop: boolean) => { handed = null; if (drop) dropLink(); else hideInstall(); sync.close(); show(); sync.start() }
      return root.render(<StrictMode>{step === 'install' ? <InstallPage icon={pic} onClose={() => next(false)} /> : <EnterPage link={link} icon={pic} sync={sync} onDone={() => next(true)} onSkip={() => next(true)} />}</StrictMode>)
    }
    root.render(<StrictMode><ServicesContext.Provider value={{ backend, sync, refreshRates, rateError: () => rateError, budgets }}><LockGate><App key={backend.id} approval={used ? null : approval} notice={notice} /></LockGate></ServicesContext.Provider></StrictMode>)
    used = true
    // Planned transactions are entered once their date is reached
    enterDue()
  }
  // Replaces the open budget. The previous one finishes a running exchange in the background.
  const load = async (pick: (l: BudgetList) => string, notice?: string, first?: Change[]) => {
    const old = backend
    sync.close(); old.detach(); await old.settled()
    backend = await open(pick)
    if (first) store.enter(first)
    show(notice); sync.start(); toTop()
    return old
  }
  const budgets: Services['budgets'] = {
    open: async id => { await load(l => l.pick(id)) },
    create: async (name, changes, notice) => { const id = newId(); await backend.list.rename(id, name); await load(() => id, notice, changes) },
    remove: async id => { await backend.list.remove(id); const old = await load(l => l.pick(null)); await Backend.wipe(NAME, old.id); await backend.list.keep(old.id, false) },
  }
  show()
  // New currencies or older transactions can require additional rates
  const check = () => {
    const d = store.data, next = [d.settings.get('main')?.currency, ...[...d.account.values()].map(a => a.currency), [...d.tx.values()].reduce((m, t) => (!t.deleted && t.date < m ? t.date : m), '9')].join()
    if (next !== signature) { signature = next; refreshRates() }
  }
  store.subscribe(check); check()
  const wake = () => { if (document.visibilityState === 'visible') { enterDue(); sync.run(); refreshRates() } else if (backend.dirty.size) sync.run() }
  document.addEventListener('visibilitychange', wake)
  addEventListener('online', wake)
  addEventListener('pagehide', () => { if (backend.dirty.size) sync.run() })
  // One small request per check: up to 360 per hour and device, the GitHub limit is 5000 per hour
  setInterval(() => document.visibilityState === 'visible' && navigator.onLine && (!sync.state.error || sync.state.offline) && sync.check(), 10000)
  // A window that stays open receives the rates of the day and planned transactions as well. The rates are requested at most once per hour.
  setInterval(() => document.visibilityState === 'visible' && navigator.onLine && refreshRates(), 900000)
  setInterval(() => document.visibilityState === 'visible' && sync.state.error && !sync.state.offline && sync.run(), 60000)
  if (import.meta.env.PROD) keepCurrent(() => backend.settled())
  await sync.start()
}
start()
