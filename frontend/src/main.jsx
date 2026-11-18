import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import './theme.css'
import './buttons.css'
import { captureStudentVerification } from './utils/verificationToken.js'

captureStudentVerification(window.location, window.history)

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
