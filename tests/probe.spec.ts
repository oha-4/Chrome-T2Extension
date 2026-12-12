/**
 * Logs in to the REAL portal with the extension's own code, up to the matrix
 * form, and reports what happened. Never sends matrix answers.
 *
 *   T2_ID=... T2_PASSWORD=... npm run probe:login
 *
 * SAVE_HTML=1 also saves the pages the probe saw to probe-output/. They may
 * hold your name and session data: delete them when done.
 */
import { test, expect } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { DIST_PROBE, ROOT, launchWithExtension } from './fixtures'
import type { ProbeResult } from '../src/testing/probe'

test('reaches the matrix form on the real portal', async () => {
  const { T2_ID, T2_PASSWORD, SAVE_HTML } = process.env
  if (!T2_ID || !T2_PASSWORD) throw new Error('set T2_ID and T2_PASSWORD')

  const { context, worker } = await launchWithExtension(DIST_PROBE)
  try {
    const result: ProbeResult = await worker.evaluate(
      (account) => (globalThis as any).t2Probe(account),
      { id: T2_ID, password: T2_PASSWORD },
    )

    const lines = ['requests made by the extension:']
    result.requests.forEach((r, i) => {
      lines.push(
        `  ${String(i + 1).padStart(2)}. ${r.method.padEnd(4)} ${r.error ?? r.status ?? '(no response)'}  ${r.url}`,
      )
      if (r.location) lines.push(`              -> ${r.location}`)
    })
    lines.push('', `steps reached: ${result.steps.join(' -> ') || '(none)'}`)
    if (result.loggedInWithoutMatrix) {
      lines.push('OK: logged in after the password alone (no matrix asked)')
    } else if (result.ok) {
      lines.push(
        'OK: reached the matrix form',
        `matrix cells asked: ${result.coordinates?.join(', ')}`,
        `form fields: ${result.fieldNames?.join(', ')}`,
        `password form URL afterwards: ${result.reentry}`,
      )
    } else {
      lines.push(`FAILED: ${result.error}`)
    }

    if (SAVE_HTML) {
      const dir = path.join(ROOT, 'probe-output')
      fs.rmSync(dir, { recursive: true, force: true })
      fs.mkdirSync(dir)
      result.pages.forEach((page, i) => {
        const name = new URL(page.url).pathname.replace(/\W+/g, '_')
        fs.writeFileSync(path.join(dir, `${i + 1}${name}.html`), page.html)
      })
      lines.push('', `pages saved to ${dir} (delete them when done)`)
    }
    console.log(`\n${lines.join('\n')}\n`)

    expect(result.error).toBeUndefined()
    if (!result.loggedInWithoutMatrix) {
      expect(result.coordinates).toHaveLength(3)
    }
  } finally {
    await context.close()
  }
})
