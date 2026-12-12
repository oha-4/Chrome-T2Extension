/**
 * Protocol between content scripts and the background service worker.
 *
 * Login runs in the background because GetAccess now redirects through
 * rp.nap.gsic.titech.ac.jp, a different origin: a content script's fetch is
 * bound by CORS there and fails, while the background's fetch is not, thanks
 * to host_permissions.
 */

export type LoginStep = 'ACCOUNT' | 'MATRIX'

export type LoginError =
  | 'ACCOUNT_NOT_SET'
  | 'MATRIX_NOT_SET'
  | 'LOAD_FAILURE'
  | 'PASSWORD_INCORRECT'
  | 'MATRIX_UNAVAILABLE'
  | 'MATRIX_INCORRECT'
  | 'UNEXPECTED_PAGE'
  | 'INVALID_STATUS_CODE'
  | 'AUTHENTICATE_FAILURE'
  /** Raised by the content script itself: see Authentication.tsx. */
  | 'RECENTLY_ATTEMPTED'

/** Events the background posts on a login port, in order, ending with DONE or ERROR. */
export type LoginEvent =
  | { type: 'STEP'; step: LoginStep }
  | { type: 'DONE' }
  | { type: 'ERROR'; error: LoginError }

export const LOGIN_PORT_NAME = 'login'

/** One-shot messages sent with chrome.runtime.sendMessage. */
export type Message = { type: 'OPEN_OPTIONS_PAGE' }

export const sendMessage = (message: Message): Promise<void> =>
  chrome.runtime.sendMessage(message)

/**
 * Ask the background to log in, calling onEvent for each event until the
 * login ends.
 */
export const requestLogin = (onEvent: (event: LoginEvent) => void) => {
  const port = chrome.runtime.connect({ name: LOGIN_PORT_NAME })
  let finished = false
  port.onMessage.addListener((event: LoginEvent) => {
    if (event.type !== 'STEP') {
      finished = true
      port.disconnect()
    }
    onEvent(event)
  })
  port.onDisconnect.addListener(() => {
    // The background went away without telling us how it ended.
    if (!finished) onEvent({ type: 'ERROR', error: 'AUTHENTICATE_FAILURE' })
  })
}
