// Loads new versions of the app. An app on the home screen is often resumed without loading its page again.
const QUIET = 20000
let registration: ServiceWorkerRegistration | undefined

// Reloads once the new version is installed, nothing is being entered and every change is stored on the device
export async function keepCurrent(settled: () => Promise<unknown>) {
  if (!('serviceWorker' in navigator)) return
  const sw = navigator.serviceWorker
  let ready = false, running = !!sw.controller, touched = 0, checked = 0
  const free = () => !document.querySelector('.sheet,.palette,.lock,.picking,.edit') && !/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName ?? '') && Date.now() - touched > QUIET
  const apply = async () => { if (!ready || !free()) return; ready = false; await settled(); location.reload() }
  const check = () => { if (document.visibilityState !== 'visible' || Date.now() - checked < 30000) return; checked = Date.now(); registration?.update().catch(() => { /* Offline, the next check follows */ }) }
  for (const e of ['pointerdown', 'keydown']) addEventListener(e, () => { touched = Date.now() }, true)
  // The first installation takes over a page that is already current
  sw.addEventListener('controllerchange', () => { if (running) { ready = true; apply() } running = true })
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') touched = 0; check(); apply() })
  setInterval(apply, 5000); setInterval(check, 600000)
  registration = await sw.register('./sw.js', { updateViaCache: 'none' }).catch(() => undefined)
}
// Fetches the latest version at once
export async function reloadApp() { await registration?.update().catch(() => { /* Offline, the stored version is loaded */ }); await new Promise(r => setTimeout(r, 1500)); location.reload() }
