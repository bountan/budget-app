// Entry point of the preview: sample data in memory only.
import { createRoot } from 'react-dom/client'
import { today } from './core/dates'
import { dueChanges } from './core/schedule'
import { demoChanges, demoRates } from './data/demo'
import { store } from './data/store'
import { App } from './ui/App'
import { appearance, setAppearance } from './ui/theme'
import '@fontsource-variable/figtree/wght.css'
import './ui/style.css'

if (appearance() !== 'system') setAppearance(appearance())
store.preview = true
store.write(demoChanges())
store.setRates(demoRates())
store.write(dueChanges(store.data, today()))
store.past = []
createRoot(document.getElementById('root')!).render(<App />)
