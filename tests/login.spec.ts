import { test, expect, seedCredentials, DIST_PROBE } from './fixtures'
import { ACCOUNT, MATRIX_ANSWERS, PORTAL, matrixCard } from './mock/portal'
import type { ProbeResult } from '../src/testing/probe'

const credentials = { ...ACCOUNT, matrix: matrixCard() }

test.describe('auto login', () => {
  test('logs in and opens the resource list', async ({ context, worker }) => {
    await seedCredentials(worker, credentials)
    const page = await context.newPage()
    await page.goto(`${PORTAL}/`)
    await expect(page).toHaveURL(`${PORTAL}/GetAccess/ResourceList`)
    await expect(page.locator('body')).toContainText('LOGGED_IN')
  })

  test('returns to the page the user was heading to', async ({
    context,
    worker,
  }) => {
    await seedCredentials(worker, credentials)
    const page = await context.newPage()
    const destination = `${PORTAL}/GetAccess/ResourceList?from=uri`
    await page.goto(
      `${PORTAL}/portal.pl?GAREASONCODE=-1&URI=${encodeURIComponent(destination)}`,
    )
    await expect(page).toHaveURL(destination)
    await expect(page.locator('body')).toContainText('LOGGED_IN')
  })

  test('sends the login form as the portal would', async ({
    context,
    worker,
    portal,
  }) => {
    await seedCredentials(worker, credentials)
    const page = await context.newPage()
    await page.goto(`${PORTAL}/`)
    await expect(page.locator('body')).toContainText('LOGGED_IN')

    const posts = portal.requests.filter((r) => r.method === 'POST')
    expect(posts.map((r) => r.template)).toEqual(['userpass_key', 'idg_key'])
    for (const post of posts) {
      expect(post.origin).toBe(PORTAL)
      expect(post.referer).toBe(`${PORTAL}/GetAccess/Login`)
      expect(post.cookies).toContain('JSESSIONID')
    }
  })

  test('reports a wrong password', async ({ context, worker }) => {
    await seedCredentials(worker, { ...credentials, password: 'wrong' })
    const page = await context.newPage()
    await page.goto(`${PORTAL}/`)
    await expect(
      page.getByText('アカウントまたはパスワードが違います'),
    ).toBeVisible()
    await expect(page).toHaveURL(`${PORTAL}/`)
  })

  test('reports a wrong matrix, and tries again on reload', async ({
    context,
    worker,
  }) => {
    await seedCredentials(worker, {
      ...credentials,
      matrix: matrixCard({ ...MATRIX_ANSWERS, B3: 'Q' }),
    })
    const page = await context.newPage()
    await page.goto(`${PORTAL}/`)
    await expect(page.getByText('認証に失敗しました')).toBeVisible()
    await expect(page).toHaveURL(`${PORTAL}/`)

    await page.reload()
    await expect(page.getByText('認証に失敗しました')).toBeVisible()
    await expect(page).toHaveURL(`${PORTAL}/`)
  })

  test('reports credentials that are not set', async ({ context }) => {
    const page = await context.newPage()
    await page.goto(`${PORTAL}/`)
    await expect(page.getByText('アカウントが設定されていません')).toBeVisible()
  })

  test.describe('when the portal asks for a new password', () => {
    test.use({ scenario: 'password-change' })

    test('stops and asks the user to log in by hand', async ({
      context,
      worker,
    }) => {
      await seedCredentials(worker, credentials)
      const page = await context.newPage()
      await page.goto(`${PORTAL}/`)
      await expect(
        page.getByText(
          '想定外の画面が表示されました。手動でログインしてください',
        ),
      ).toBeVisible()
      // The toast says where it stopped, for bug reports.
      await expect(
        page.getByText(
          'after password: OTHER "Change password" portal.nap.gsic.titech.ac.jp/GetAccess/ChangePassword',
        ),
      ).toBeVisible()
    })
  })
})

test.describe('when the portal skips the matrix for this browser', () => {
  test.use({ scenario: 'skip-matrix' })

  test('logs in after the password alone', async ({
    context,
    worker,
    portal,
  }) => {
    await seedCredentials(worker, credentials)
    const page = await context.newPage()
    await page.goto(`${PORTAL}/`)
    await expect(page).toHaveURL(`${PORTAL}/GetAccess/ResourceList`)
    await expect(page.locator('body')).toContainText('LOGGED_IN')
    expect(portal.requests.filter((r) => r.template === 'idg_key')).toEqual([])
  })
})

test.describe('when OTP or a token is registered too', () => {
  test.describe('and the matrix is one of the methods', () => {
    test.use({ scenario: 'otp-select' })

    test('chooses the matrix and logs in', async ({
      context,
      worker,
      portal,
    }) => {
      await seedCredentials(worker, credentials)
      const page = await context.newPage()
      await page.goto(`${PORTAL}/`)
      await expect(page).toHaveURL(`${PORTAL}/GetAccess/ResourceList`)
      await expect(page.locator('body')).toContainText('LOGGED_IN')

      const posts = portal.requests.filter((r) => r.method === 'POST')
      expect(posts.map((r) => r.template)).toEqual([
        'userpass_key',
        'otp_select',
        'idg_key',
      ])
      expect(posts[2].fields).toContain('message6')
    })
  })

  test.describe('and the matrix is not among them', () => {
    test.use({ scenario: 'otp-select-without-matrix' })

    test('reports that the matrix is unavailable', async ({
      context,
      worker,
    }) => {
      await seedCredentials(worker, credentials)
      const page = await context.newPage()
      await page.goto(`${PORTAL}/`)
      await expect(
        page.getByText('マトリクス認証が利用できません'),
      ).toBeVisible()
      await expect(page).toHaveURL(`${PORTAL}/`)
    })
  })
})

test.describe('probe build', () => {
  test.use({ extensionPath: DIST_PROBE })

  test('stops at the matrix form without answering it', async ({
    worker,
    portal,
  }) => {
    const result: ProbeResult = await worker.evaluate(
      (account) => (globalThis as any).t2Probe(account),
      ACCOUNT,
    )
    expect(result.error).toBeUndefined()
    expect(result.ok).toBe(true)
    expect(result.coordinates).toEqual(Object.keys(MATRIX_ANSWERS))
    expect(result.requests.map((r) => [r.method, r.status])).toEqual([
      ['GET', 200],
      ['POST', 302],
      ['GET', 302],
      ['GET', 302],
      ['GET', 200],
      // The password form URL once more, to report what it serves mid-login.
      ['GET', 200],
    ])
    expect(result.reentry).toMatch(/^PASSWORD_FORM /)
    // The whole point of the probe: no matrix answers ever reach the server.
    expect(portal.requests.filter((r) => r.template === 'idg_key')).toEqual([])
  })

  test('reports a wrong password', async ({ worker }) => {
    const result: ProbeResult = await worker.evaluate(
      (account) => (globalThis as any).t2Probe(account),
      { ...ACCOUNT, password: 'wrong' },
    )
    expect(result.error).toMatch(/^PASSWORD_INCORRECT/)
  })
})
