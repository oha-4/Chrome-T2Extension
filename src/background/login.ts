import { LoginError, LoginStep } from '../runtime/messages'
import { Account } from '../storage/Account'
import { Credentials } from '../storage/credentials'
import { FormFields, Page, parsePage } from '../portal/pages'
import { LOGIN_URL, PASSWORD_FORM_URL, RESOURCE_LIST_URL } from '../portal/urls'

export class LoginFailure extends Error {
  constructor(readonly code: LoginError) {
    super(code)
  }
}

const fetchPage = async (request: Promise<Response>): Promise<Page> => {
  const response = await request
  if (!response.ok) throw new LoginFailure('INVALID_STATUS_CODE')
  return parsePage(await response.text(), response.url)
}

/**
 * Logged in when the resource list is served as it is. Logged out, GetAccess
 * redirects it to portal.pl, which shows the portal's top page with a 200.
 */
const isLoggedIn = async () => {
  const response = await fetch(RESOURCE_LIST_URL, { credentials: 'include' })
  return (
    response.ok &&
    new URL(response.url).pathname === new URL(RESOURCE_LIST_URL).pathname
  )
}

const getPage = (url: string) =>
  fetchPage(fetch(url, { credentials: 'include' }))

const submit = (fields: FormFields) =>
  fetchPage(
    fetch(LOGIN_URL, {
      method: 'POST',
      body: new URLSearchParams(fields),
      credentials: 'include',
    }),
  )

/** The matrix form, with the fields to send back alongside the answers. */
export type MatrixChallenge = Extract<Page, { kind: 'MATRIX_FORM' }>

/**
 * First half of the login: the password, then the OTP method choice if
 * GetAccess asks for it. Ends on the matrix form without answering it.
 * Throws LoginFailure.
 */
export const reachMatrixForm = async (
  account: Account,
  onStep: (step: LoginStep) => void = () => {},
): Promise<MatrixChallenge> => {
  onStep('ACCOUNT')
  const passwordForm = await getPage(PASSWORD_FORM_URL)
  if (passwordForm.kind !== 'PASSWORD_FORM') {
    throw new LoginFailure('UNEXPECTED_PAGE')
  }
  let page = await submit({
    ...passwordForm.fields,
    usr_name: account.id,
    usr_password: account.password,
  })
  if (page.kind === 'PASSWORD_FORM' || page.kind === 'LOGIN_REJECTED') {
    throw new LoginFailure('PASSWORD_INCORRECT')
  }

  onStep('MATRIX')
  if (page.kind === 'OTP_METHOD_SELECT') {
    if (!page.hasMatrix) throw new LoginFailure('MATRIX_UNAVAILABLE')
    page = await submit(page.fields)
    if (page.kind === 'MATRIX_FORM') {
      page.fields['message6'] = 'NoOtherIGAuthOption'
    }
  }
  if (page.kind !== 'MATRIX_FORM') {
    throw new LoginFailure('UNEXPECTED_PAGE')
  }
  return page
}

/** Second half: answer the matrix and confirm we are logged in. Throws LoginFailure. */
const answerMatrix = async (
  challenge: MatrixChallenge,
  matrix: Credentials['matrix'],
) => {
  const answers = Object.fromEntries(
    challenge.coordinates.map(({ column, row }, i) => [
      `message${i + 3}`,
      matrix[column][row],
    ]),
  )
  const result = await submit({ ...challenge.fields, ...answers })
  if (result.kind === 'MATRIX_FORM') throw new LoginFailure('MATRIX_INCORRECT')

  // We do not know every page GetAccess shows after the matrix, so check
  // that a protected page is now reachable instead of trusting the answer.
  if (!(await isLoggedIn())) {
    throw new LoginFailure('AUTHENTICATE_FAILURE')
  }
}

/**
 * Log in to the portal with fetch, leaving the session cookies in the
 * browser's cookie store. Must run in the background: see runtime/messages.ts.
 */
export const login = async (
  { account, matrix }: Credentials,
  onStep: (step: LoginStep) => void,
): Promise<LoginError | null> => {
  try {
    await answerMatrix(await reachMatrixForm(account, onStep), matrix)
    return null
  } catch (error) {
    if (error instanceof LoginFailure) return error.code
    console.error(error)
    return 'AUTHENTICATE_FAILURE'
  }
}
