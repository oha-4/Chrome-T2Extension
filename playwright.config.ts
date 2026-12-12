import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests',
  globalSetup: './tests/global-setup.ts',
  reporter: 'list',
  timeout: 30_000,
  projects: [
    // npm test: the extension against the mock portal.
    { name: 'mock', testMatch: 'login.spec.ts' },
    // npm run probe:login: the real portal, up to the matrix form.
    { name: 'real', testMatch: 'probe.spec.ts', retries: 0 },
  ],
})
