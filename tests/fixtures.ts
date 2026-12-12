import {
  test as base,
  chromium,
  BrowserContext,
  Worker,
} from '@playwright/test'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Scenario, MockPortal, startMockPortal } from './mock/portal'

export const ROOT = path.resolve(__dirname, '..')
export const DIST = path.join(ROOT, 'dist')
export const DIST_PROBE = path.join(ROOT, 'dist-probe')

/** Launch Chromium with an unpacked extension in a throwaway profile. */
export const launchWithExtension = async (
  extensionPath: string,
  extraArgs: string[] = [],
) => {
  const context = await chromium.launchPersistentContext('', {
    // Branded Chrome no longer loads unpacked extensions from the command line.
    channel: 'chromium',
    args: [
      `--disable-extensions-except=${extensionPath}`,
      `--load-extension=${extensionPath}`,
      ...extraArgs,
    ],
  })
  const worker =
    context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'))
  return { context, worker }
}

/** Store credentials where the options page would, in @extend-chrome/storage's layout. */
export const seedCredentials = (
  worker: Worker,
  credentials: { id?: string; password?: string; matrix?: string[][] },
) => {
  const items: Record<string, unknown> = {}
  if (credentials.id !== undefined) {
    items['extend-chrome/storage__account_keys'] = ['id', 'password']
    items['extend-chrome/storage__account--id'] = credentials.id
    items['extend-chrome/storage__account--password'] = credentials.password
  }
  if (credentials.matrix) {
    items['extend-chrome/storage__matrix_keys'] = ['value']
    items['extend-chrome/storage__matrix--value'] = credentials.matrix
  }
  return worker.evaluate((items) => chrome.storage.sync.set(items), items)
}

type TestFixtures = {
  scenario: Scenario
  extensionPath: string
  portal: MockPortal
  context: BrowserContext
  worker: Worker
}
type WorkerFixtures = { tls: { key: string; cert: string } }

/**
 * Tests against the mock portal. The browser resolves the real portal host
 * names to the mock, so the extension runs exactly as built.
 */
export const test = base.extend<TestFixtures, WorkerFixtures>({
  scenario: ['matrix', { option: true }],
  extensionPath: [DIST, { option: true }],

  tls: [
    async ({}, use) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't2-tls-'))
      execFileSync(
        'openssl',
        [
          'req',
          '-x509',
          '-newkey',
          'rsa:2048',
          '-nodes',
          '-days',
          '1',
          '-keyout',
          path.join(dir, 'key.pem'),
          '-out',
          path.join(dir, 'cert.pem'),
          '-subj',
          '/CN=mock portal',
          '-addext',
          'subjectAltName=DNS:portal.nap.gsic.titech.ac.jp,DNS:rp.nap.gsic.titech.ac.jp',
        ],
        { stdio: 'ignore' },
      )
      await use({
        key: fs.readFileSync(path.join(dir, 'key.pem'), 'utf8'),
        cert: fs.readFileSync(path.join(dir, 'cert.pem'), 'utf8'),
      })
      fs.rmSync(dir, { recursive: true, force: true })
    },
    { scope: 'worker' },
  ],

  portal: async ({ scenario, tls }, use) => {
    const portal = await startMockPortal({ scenario, ...tls })
    await use(portal)
    await portal.close()
  },

  context: async ({ extensionPath, portal }, use) => {
    const target = `127.0.0.1:${portal.port}`
    const { context } = await launchWithExtension(extensionPath, [
      `--host-resolver-rules=MAP portal.nap.gsic.titech.ac.jp ${target}, MAP rp.nap.gsic.titech.ac.jp ${target}`,
      // The mock's certificate is self-signed; this covers the extension's own requests too.
      '--ignore-certificate-errors',
    ])
    await use(context)
    await context.close()
  },

  worker: async ({ context }, use) => {
    await use(
      context.serviceWorkers()[0] ??
        (await context.waitForEvent('serviceworker')),
    )
  },
})

export { expect } from '@playwright/test'
