/**
 * Background entry of the probe build (webpack --env probe), used by
 * tests/probe.spec.ts. Not part of the released extension.
 *
 * Runs the real login code against the real portal up to the matrix form,
 * and stops there: it never sends matrix answers, so it cannot count as a
 * failed matrix attempt.
 */
import { LoginFailure, reachMatrixForm } from '../background/login'
import { describePage, parsePage } from '../portal/pages'
import { PASSWORD_FORM_URL } from '../portal/urls'
import { installLoginRequestHeaders } from '../background/requestHeaders'
import { LoginStep } from '../runtime/messages'
import { Account } from '../storage/Account'

/** One hop of a request: method, URL, and how it ended. Never bodies or headers. */
export type ProbeRequest = {
  method: string
  url: string
  status?: number
  location?: string
  error?: string
}

/** The page a fetch finally landed on, after redirects. */
export type ProbePage = { url: string; html: string }

export type ProbeResult = {
  ok: boolean
  steps: LoginStep[]
  error?: string
  coordinates?: string[]
  fieldNames?: string[]
  /** GetAccess let us in after the password alone. */
  loggedInWithoutMatrix?: boolean
  /** What the login form URL returns once the password has been accepted. */
  reentry?: string
  requests: ProbeRequest[]
  pages: ProbePage[]
}

const requests: (ProbeRequest & { requestId: string })[] = []
const lastHop = (requestId: string) =>
  [...requests].reverse().find((r) => r.requestId === requestId)

// Only this extension's own requests.
const filter = { urls: ['https://*.titech.ac.jp/*'] }
const ours = (details: { initiator?: string }) =>
  details.initiator === self.location.origin

chrome.webRequest.onBeforeRequest.addListener((details) => {
  if (ours(details)) {
    requests.push({
      requestId: details.requestId,
      method: details.method,
      url: details.url,
    })
  }
  return undefined
}, filter)
chrome.webRequest.onBeforeRedirect.addListener((details) => {
  const hop = ours(details) && lastHop(details.requestId)
  if (hop)
    Object.assign(hop, {
      status: details.statusCode,
      location: details.redirectUrl,
    })
}, filter)
chrome.webRequest.onCompleted.addListener((details) => {
  const hop = ours(details) && lastHop(details.requestId)
  if (hop) hop.status = details.statusCode
}, filter)
chrome.webRequest.onErrorOccurred.addListener((details) => {
  const hop = ours(details) && lastHop(details.requestId)
  if (hop) hop.error = details.error
}, filter)

const pages: ProbePage[] = []
const originalFetch = globalThis.fetch
globalThis.fetch = async (...args: Parameters<typeof fetch>) => {
  const response = await originalFetch(...args)
  pages.push({ url: response.url, html: await response.clone().text() })
  return response
}

/**
 * A user who reloads or comes back mid-login starts over from the password
 * form URL while the server still holds the half-done session. Record what
 * that URL serves in this state. Only a GET: no answers are sent.
 */
const describeReentry = async () => {
  const response = await originalFetch(PASSWORD_FORM_URL, {
    credentials: 'include',
  })
  return describePage(parsePage(await response.text(), response.url))
}

const probe = async (account: Account): Promise<ProbeResult> => {
  const steps: LoginStep[] = []
  requests.length = 0
  pages.length = 0
  const recorded = () => ({
    requests: requests.map(({ requestId, ...hop }) => hop),
    pages: [...pages],
  })
  try {
    await installLoginRequestHeaders()
    const reached = await reachMatrixForm(account, (step) => steps.push(step))
    if (reached.kind === 'LOGGED_IN') {
      return { ok: true, steps, loggedInWithoutMatrix: true, ...recorded() }
    }
    return {
      ok: true,
      steps,
      coordinates: reached.coordinates.map(
        ({ column, row }) => `${String.fromCharCode(65 + column)}${row + 1}`,
      ),
      fieldNames: Object.keys(reached.fields),
      reentry: await describeReentry(),
      ...recorded(),
    }
  } catch (error) {
    return {
      ok: false,
      steps,
      error: error instanceof LoginFailure ? error.message : String(error),
      ...recorded(),
    }
  }
}

Object.assign(globalThis, { t2Probe: probe })
