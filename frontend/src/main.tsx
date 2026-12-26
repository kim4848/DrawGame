import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { HelmetProvider } from 'react-helmet-async'
import './index.css'
import App from './App'
import { initializeSentry } from './config/sentry'
import { initializePlausible } from './config/plausible'

// Initialize Sentry error tracking
initializeSentry()

// Initialize Plausible analytics
initializePlausible()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <HelmetProvider>
      <App />
    </HelmetProvider>
  </StrictMode>,
)
