import { login } from './background/login'
import { installLoginRequestHeaders } from './background/requestHeaders'
import { LOGIN_PORT_NAME, LoginEvent, Message } from './runtime/messages'
import { loadCredentials } from './storage/credentials'

chrome.runtime.onMessage.addListener((message: Message) => {
  switch (message.type) {
    case 'OPEN_OPTIONS_PAGE':
      chrome.runtime.openOptionsPage()
      return
  }
})

const isOwnContentScript = (sender?: chrome.runtime.MessageSender) =>
  sender?.id === chrome.runtime.id && sender.tab !== undefined

chrome.runtime.onConnect.addListener(async (port) => {
  if (port.name !== LOGIN_PORT_NAME || !isOwnContentScript(port.sender)) {
    port.disconnect()
    return
  }
  let connected = true
  port.onDisconnect.addListener(() => (connected = false))
  const post = (event: LoginEvent) => connected && port.postMessage(event)

  const loaded = await loadCredentials()
  if (!loaded.ok) {
    post({ type: 'ERROR', error: loaded.error })
    return
  }
  await installLoginRequestHeaders()
  const error = await login(loaded.credentials, (step) =>
    post({ type: 'STEP', step }),
  )
  post(error ? { type: 'ERROR', error } : { type: 'DONE' })
})
