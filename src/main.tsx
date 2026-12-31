// Entry point of the app: device storage, rates, sync and offline support.
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Backend } from './data/backend'
import { takeApproval } from './data/bank'
import { updateRates } from './data/rates'
import { today } from './core/dates'
import { store } from './data/store'
import { Sync } from './data/sync'
import { App } from './ui/App'
import { LockGate } from './ui/Lock'
import { ServicesContext } from './ui/kit'
import { startIcon } from './ui/icons'
import { apply } from './ui/theme'
import '@fontsource-variable/figtree/wght.css'
import './ui/style.css'

const approval = takeApproval()
apply()
startIcon()
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => apply())

async function start() {
  const root = createRoot(document.getElementById('root')!)
  let backend: Backend
  try { backend = await Backend.open(store) } catch (e) {
    root.render(<p className="note bad">The device storage cannot be opened. Private browsing mode may be active. {String(e)}</p>)
    return
  }
  // Asks the browser not to clear the data when storage runs low
  navigator.storage?.persist?.().catch(() => {})
  const sync = new Sync(backend), enterDue = () => backend.enterDue(today())
  let rateError = '', signature = ''
  const refreshRates = async (extra: string[] = [], force = false) => {
    try { await updateRates(backend, extra, force); rateError = '' } catch (e) { rateError = `Exchange rates could not be updated. ${navigator.onLine ? (e instanceof Error ? e.message : String(e)) : 'The device is offline.'}` }
    store.notify()
    enterDue()
  }
  sync.onState = () => store.refresh()
  backend.onError = text => alert(text)
  root.render(<StrictMode><ServicesContext.Provider value={{ backend, sync, refreshRates, rateError: () => rateError }}><LockGate><App approval={approval} /></LockGate></ServicesContext.Provider></StrictMode>)
  // Planned transactions are entered once their date is reached
  enterDue()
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
  setInterval(() => document.visibilityState === 'visible' && sync.state.error && !sync.state.offline && sync.run(), 60000)
  await sync.start()
}
start()
if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register('./sw.js')
