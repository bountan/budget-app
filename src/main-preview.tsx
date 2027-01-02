// Entry point of the preview: sample data in memory only.
import { createRoot } from 'react-dom/client'
import { today } from './core/dates'
import { dueChanges } from './core/schedule'
import { demoChanges, demoRates } from './data/demo'
import { store } from './data/store'
import { App } from './ui/App'
import { apply } from './ui/theme'
import '@fontsource-variable/figtree/wght.css'
import './ui/style.css'
import './ui/line.css'

apply()
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => apply())
store.preview = true
store.write(demoChanges())
store.setRates(demoRates())
store.write(dueChanges(store.data, today(), store.rates))
store.past = []
createRoot(document.getElementById('root')!).render(<App />)
