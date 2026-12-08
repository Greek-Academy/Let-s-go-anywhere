import { defineConfig, devices } from '@playwright/test'

const port = Number(process.env.PLAYWRIGHT_FIREBASE_PORT ?? 5186)
if (!Number.isInteger(port) || port < 1 || port > 65535)
  throw new Error('PLAYWRIGHT_FIREBASE_PORT must be an integer between 1 and 65535')
const baseURL = `http://127.0.0.1:${port}`

export default defineConfig({
  testDir: './firebase/browser',
  outputDir: 'firebase-test-results',
  fullyParallel: false,
  workers: 1,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'firebase-playwright-report' }]],
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 1000 } },
    },
    { name: 'mobile', use: { ...devices['iPhone 13'], defaultBrowserType: 'chromium' } },
    { name: 'mobile-webkit', use: { ...devices['iPhone 13'] } },
  ],
  webServer: {
    command: `vite build --mode emulator && vite preview --mode emulator --host 127.0.0.1 --port ${port} --strictPort`,
    url: baseURL,
    reuseExistingServer: false,
  },
})
