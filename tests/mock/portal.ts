/**
 * A stand-in for portal.nap.gsic.titech.ac.jp and rp.nap.gsic.titech.ac.jp,
 * following the flow observed on the real servers (2026-12):
 *
 *   GET  /GetAccess/Login?Template=userpass_key   password form, JSESSIONID
 *   POST /GetAccess/Login (password)              302 -> rp /Router/
 *   GET  rp /Router/                              302 -> /portal.pl?GAREASONCODE=13
 *   GET  /portal.pl?GAREASONCODE=13               302 -> /GetAccess/Login?Template=idg_key
 *   GET  /GetAccess/Login?Template=idg_key        matrix form
 *   POST /GetAccess/Login (matrix)                302 -> /GetAccess/ResourceList
 *
 * Logged out, /GetAccess/ResourceList redirects to /portal.pl?GAREASONCODE=-1,
 * which serves the portal's top page with a 200.
 *
 * What the real servers do on a wrong password or matrix is not known; the
 * mock picks answers the extension must treat as failures.
 */
import https from 'node:https'
import crypto from 'node:crypto'
import { AddressInfo } from 'node:net'

export const PORTAL = 'https://portal.nap.gsic.titech.ac.jp'
export const RP = 'https://rp.nap.gsic.titech.ac.jp'

export const ACCOUNT = { id: 'TESTUSER', password: 'correct-password' }
/** The cells the mock asks for, with their answers. */
export const MATRIX_ANSWERS = { B3: 'X', D5: 'Y', G1: 'Z' } as const

/** A 10x7 matrix card holding MATRIX_ANSWERS, every other cell 'A'. */
export const matrixCard = (
  answers: Record<string, string> = MATRIX_ANSWERS,
) => {
  const card = Array.from({ length: 10 }, () => Array<string>(7).fill('A'))
  for (const [cell, value] of Object.entries(answers)) {
    card[cell.charCodeAt(0) - 65][Number(cell.slice(1)) - 1] = value
  }
  return card
}

export type Scenario =
  | 'matrix'
  /** After the password, the Router sends the user to change it. */
  | 'password-change'
  /**
   * The browser has passed the matrix before, and GetAccess lets it in
   * after the password alone: the Router leads to the resource list.
   */
  | 'skip-matrix'
  /**
   * The user has OTP or a soft token registered too: after the password,
   * GetAccess asks which method to use. The matrix is one of the choices,
   * but not the first.
   */
  | 'otp-select'
  /** As otp-select, without the matrix among the choices. */
  | 'otp-select-without-matrix'

const OTP_SCENARIOS: Scenario[] = ['otp-select', 'otp-select-without-matrix']

/** What the mock saw of a request. Form field names only, never values. */
export type LoggedRequest = {
  method: string
  url: string
  origin?: string
  referer?: string
  cookies: string[]
  fields: string[]
  template?: string
}

type Session = { csrf: string; stage: 'start' | 'password' | 'done' }

const portalPage = (body: string) =>
  `<html><head><title>東工大ポータル</title></head><body>${body}</body></html>`

export const startMockPortal = async (options: {
  scenario: Scenario
  key: string
  cert: string
}) => {
  const sessions = new Map<string, Session>()
  const ssoTokens = new Set<string>()
  const requests: LoggedRequest[] = []

  const server = https.createServer(options, async (req, res) => {
    const host = (req.headers.host ?? '').split(':')[0]
    const url = new URL(req.url ?? '/', `https://${host}`)
    const cookies = Object.fromEntries(
      (req.headers.cookie ?? '')
        .split(/;\s*/)
        .filter(Boolean)
        .map((c) => c.split('=') as [string, string]),
    )
    const body = await new Promise<URLSearchParams>((resolve) => {
      let data = ''
      req.on('data', (chunk) => (data += chunk))
      req.on('end', () => resolve(new URLSearchParams(data)))
    })
    requests.push({
      method: req.method ?? '',
      url: url.href,
      origin: req.headers.origin,
      referer: req.headers.referer,
      cookies: Object.keys(cookies),
      fields: [...body.keys()],
      template: body.get('Template') ?? undefined,
    })

    const html = (content: string, headers: Record<string, string> = {}) => {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        ...headers,
      })
      res.end(content)
    }
    const redirect = (
      location: string,
      headers: Record<string, string | string[]> = {},
    ) => {
      res.writeHead(302, { Location: location, ...headers })
      res.end()
    }
    const session = sessions.get(cookies.JSESSIONID)

    if (host === 'rp.nap.gsic.titech.ac.jp' && url.pathname === '/Router/') {
      if (!ssoTokens.has(cookies.GASTATE)) {
        return redirect(`${PORTAL}/portal.pl?GAREASONCODE=-1`)
      }
      if (options.scenario === 'skip-matrix') {
        return redirect(`${PORTAL}/GetAccess/ResourceList`)
      }
      if (OTP_SCENARIOS.includes(options.scenario)) {
        return redirect(`${PORTAL}/GetAccess/Login?Template=otp_select`)
      }
      return options.scenario === 'password-change'
        ? redirect(`${PORTAL}/GetAccess/ChangePassword`)
        : redirect(
            `${PORTAL}/portal.pl?GASF=CERTIFICATE,IG.GRID&GAREASONCODE=13&GAIDENTIFICATIONID=UserPassword`,
          )
    }
    if (host !== 'portal.nap.gsic.titech.ac.jp') {
      res.writeHead(404)
      return res.end()
    }

    switch (`${req.method} ${url.pathname}`) {
      case 'GET /':
        return html(portalPage('portal top'))
      case 'GET /portal.pl':
        if (url.searchParams.get('GAREASONCODE') === '13') {
          return redirect(
            `${PORTAL}/GetAccess/Login?Template=idg_key&AUTHMETHOD=IG&GAREASONCODE=13`,
          )
        }
        return html(portalPage('portal.pl'))
      case 'GET /GetAccess/Login': {
        if (url.searchParams.get('Template') === 'otp_select') {
          if (session?.stage !== 'password') return html('session lost')
          const methods = [
            'OTPAuthOption',
            ...(options.scenario === 'otp-select' ? ['GridAuthOption'] : []),
            'TokenROAuthOption',
          ]
          return html(`<HTML><HEAD><TITLE>Entrust GetAccess</TITLE></HEAD><BODY>
            <FORM NAME="login" METHOD="POST" ACTION="${PORTAL}/GetAccess/Login">
            Select Label for OTP
            <SELECT NAME="AUTHMETHOD">
            ${methods.map((m) => `<OPTION VALUE="${m}">${m}`).join('\n')}
            </SELECT>
            <input type='hidden' name='Template' value="otp_select">
            <input type='hidden' name='CSRFFormToken' value='${session.csrf}'>
            </FORM></BODY></HTML>`)
        }
        if (url.searchParams.get('Template') === 'idg_key') {
          if (session?.stage !== 'password') return html('session lost')
          return html(`<HTML><HEAD><TITLE>Entrust GetAccess</TITLE></HEAD><BODY>
            <FORM NAME="login" METHOD="POST" ACTION="${PORTAL}/GetAccess/Login">
            [B,3] <INPUT TYPE="password" NAME="message3" VALUE="">
            [D,5] <INPUT TYPE="password" NAME="message4" VALUE="">
            [G,1] <INPUT TYPE="password" NAME="message5" VALUE="">
            <input type='hidden' name='Template' value="idg_key">
            <input type='hidden' name='CSRFFormToken' value='${session.csrf}'>
            </FORM></BODY></HTML>`)
        }
        const id = crypto.randomBytes(8).toString('hex')
        const csrf = crypto.randomBytes(8).toString('hex')
        sessions.set(id, { csrf, stage: 'start' })
        return html(
          `<HTML><HEAD><TITLE>Entrust GetAccess</TITLE></HEAD><BODY>
          <FORM NAME="login" METHOD="POST" ACTION="${PORTAL}/GetAccess/Login">
          <INPUT TYPE="text" NAME="usr_name" VALUE="">
          <INPUT TYPE="password" NAME="usr_password" VALUE="">
          <input type="submit" name="OK" value="OK">
          <input type='hidden' name='Template' value="userpass_key">
          <input type='hidden' name='AUTHMETHOD' value="UserPassword">
          <input type='hidden' name='CSRFFormToken' value='${csrf}'>
          </FORM></BODY></HTML>`,
          {
            'Set-Cookie': `JSESSIONID=${id}; Path=/GetAccess; Secure; HttpOnly`,
          },
        )
      }
      case 'POST /GetAccess/Login': {
        if (!session || body.get('CSRFFormToken') !== session.csrf) {
          return html('bad session')
        }
        if (body.get('Template') === 'userpass_key') {
          if (
            body.get('usr_name') !== ACCOUNT.id ||
            body.get('usr_password') !== ACCOUNT.password
          ) {
            return redirect(`${PORTAL}/portal.pl?GAREASONCODE=-1`)
          }
          session.stage =
            options.scenario === 'skip-matrix' ? 'done' : 'password'
          const token = crypto.randomBytes(8).toString('hex')
          ssoTokens.add(token)
          return redirect(
            `${RP}/Router/?refurl=${PORTAL}/GetAccess/ResourceList`,
            {
              'Set-Cookie': [
                `GASTATE=${token}; Domain=titech.ac.jp; Path=/; Secure; HttpOnly`,
                ...(options.scenario === 'skip-matrix'
                  ? [
                      `AUTHED=${cookies.JSESSIONID}; Domain=titech.ac.jp; Path=/; Secure; HttpOnly`,
                    ]
                  : []),
              ],
            },
          )
        }
        if (
          body.get('Template') === 'otp_select' &&
          session.stage === 'password'
        ) {
          if (body.get('AUTHMETHOD') !== 'GridAuthOption') {
            return html(
              '<TITLE>Entrust GetAccess</TITLE>Enter your one-time password',
            )
          }
          return redirect(
            `${PORTAL}/GetAccess/Login?Template=idg_key&AUTHMETHOD=IG`,
          )
        }
        if (
          body.get('Template') === 'idg_key' &&
          session.stage === 'password'
        ) {
          // After the method choice, GetAccess expects to hear that no other
          // method follows the matrix.
          if (
            OTP_SCENARIOS.includes(options.scenario) &&
            body.get('message6') !== 'NoOtherIGAuthOption'
          ) {
            return html('<TITLE>Entrust GetAccess</TITLE>Authentication failed')
          }
          const answers = [
            body.get('message3'),
            body.get('message4'),
            body.get('message5'),
          ]
          if (answers.join() !== Object.values(MATRIX_ANSWERS).join()) {
            return html('<TITLE>Entrust GetAccess</TITLE>Authentication failed')
          }
          session.stage = 'done'
          return redirect(`${PORTAL}/GetAccess/ResourceList`, {
            'Set-Cookie': `AUTHED=${cookies.JSESSIONID}; Domain=titech.ac.jp; Path=/; Secure; HttpOnly`,
          })
        }
        return html('bad state')
      }
      case 'GET /GetAccess/ChangePassword':
        return html(
          '<TITLE>Change password</TITLE><FORM><INPUT TYPE="password" NAME="new_password"></FORM>',
        )
      case 'GET /GetAccess/ResourceList':
        if (sessions.get(cookies.AUTHED)?.stage === 'done') {
          return html(`<TITLE>Resource List</TITLE>LOGGED_IN ${url.search}`)
        }
        return redirect(`${PORTAL}/portal.pl?GAREASONCODE=-1`)
    }
    res.writeHead(404)
    res.end()
  })

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return {
    port: (server.address() as AddressInfo).port,
    requests,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections()
        server.close(() => resolve())
      }),
  }
}

export type MockPortal = Awaited<ReturnType<typeof startMockPortal>>
