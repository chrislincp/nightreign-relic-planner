import { createRoot } from 'react-dom/client'
import { loadComparatorModule } from '@/domain/integrity/first-difference'
import { App } from './app'
import './styles.css'

function render() {
  createRoot(document.getElementById('root')!).render(<App />)
}

void loadComparatorModule().then(render, render)
