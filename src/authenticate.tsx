import React from 'react'
import { createRoot } from 'react-dom/client'
import { Authentication } from './component/Authentication'
import { i18next } from './localization/config'

const PORTAL_LANGUAGES: Record<string, string> = {
  東工大ポータル: 'ja',
  'Tokyo Tech Portal': 'en',
}

// Only the login entry pages carry these titles; other portal pages are left alone.
const language = PORTAL_LANGUAGES[document.title]
if (language) {
  i18next.changeLanguage(language)
  const appWrapper = document.createElement('div')
  document.body.insertBefore(appWrapper, document.body.firstChild)
  createRoot(appWrapper).render(<Authentication />)
}
