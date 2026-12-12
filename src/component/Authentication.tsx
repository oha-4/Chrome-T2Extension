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
              {event.detail && (
                <div style={{ fontSize: '0.75em', opacity: 0.7 }}>
                  {event.detail}
                </div>
              )}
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

    requestLogin(onEvent)
  }, [])

  return <Toaster />
}
