import { execFileSync } from 'node:child_process'
import { ROOT } from './fixtures'

/** Build the extension and the probe build the tests load. SKIP_BUILD=1 to reuse them. */
export default function globalSetup() {
  if (process.env.SKIP_BUILD) return
  for (const extra of [[], ['--env', 'probe']]) {
    execFileSync('npx', ['webpack', '--env', 'browser=chrome', ...extra], {
      cwd: ROOT,
      stdio: ['ignore', 'ignore', 'inherit'],
      env: { ...process.env, NODE_ENV: 'production' },
    })
  }
}
