import React, { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import toast, { Toaster } from 'react-hot-toast'
import {
  LoginError,
  LoginEvent,
  requestLogin,
  sendMessage,
} from '../runtime/messages'
import { destinationAfterLogin } from '../portal/urls'

/** Errors the options page cannot fix, so no "open options" button. */
const ERRORS_WITHOUT_OPTIONS: LoginError[] = [
  'MATRIX_UNAVAILABLE',
  'UNEXPECTED_PAGE',
]

const ATTEMPT_KEY = 't2extension:lastLoginAttempt'
const RETRY_INTERVAL_MS = 30_000

/**
 * A failed login can land us back on a portal page that starts another one.
 * Remember the last attempt in this tab so we stop instead of looping.
 */
const markAttempt = (): boolean => {
  const last = Number(sessionStorage.getItem(ATTEMPT_KEY) ?? 0)
  const now = Date.now()
  if (now - last < RETRY_INTERVAL_MS) return false
  sessionStorage.setItem(ATTEMPT_KEY, String(now))
  return true
}

/** Shows login progress as toasts while the background logs in. */
export const Authentication: React.FC = () => {
  const translation = useTranslation()
  const t = (key: string) => translation.t(`Authentication.${key}`)

  useEffect(() => {
    let toastId: string | undefined

    const onEvent = (event: LoginEvent) => {
      switch (event.type) {
        case 'STEP':
          if (event.step === 'MATRIX' && toastId) {
            toast.success(t('AUTHENTICATING_ACCOUNT_SUCCESS'), { id: toastId })
          }
          toastId = toast.loading(t(`AUTHENTICATING_${event.step}`))
          return
        case 'DONE':
          location.href = destinationAfterLogin(location.href)
          return
        case 'ERROR':
          toast.error(
            <div>
              <div>{t(`ERROR_${event.error}`)}</div>
              {!ERRORS_WITHOUT_OPTIONS.includes(event.error) && (
                <button
                  onClick={() => sendMessage({ type: 'OPEN_OPTIONS_PAGE' })}
                >
                  {t('OPEN_OPTIONS')}
                </button>
              )}
            </div>,
            { id: toastId },
          )
          return
      }
    }

    if (markAttempt()) {
      requestLogin(onEvent)
    } else {
      onEvent({ type: 'ERROR', error: 'RECENTLY_ATTEMPTED' })
    }
  }, [])

  return <Toaster />
}
