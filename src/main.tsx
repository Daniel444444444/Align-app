import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './styles.css'
import { MobileStatus, ScreenLoadBoundary } from './components/MobileSupport'

createRoot(document.getElementById('root')!).render(
  <StrictMode><MobileStatus /><ScreenLoadBoundary><App /></ScreenLoadBoundary></StrictMode>,
)
