import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import StaffApp from './staff/StaffApp'
import { currentAppPath, restoreGithubPagesRoute } from './staff/routing'
import './styles.css'

restoreGithubPagesRoute()
const isStaffRoute = /^\/(login|staff|dashboard)(\/|$)/.test(currentAppPath())

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>{isStaffRoute ? <StaffApp /> : <App />}</React.StrictMode>,
)
