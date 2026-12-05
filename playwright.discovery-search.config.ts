import { defineConfig } from '@playwright/test'
import base from './playwright.config'

const port = Number(process.env.PLAYWRIGHT_DISCOVERY_PORT ?? 5178)
const backendPort = Number(process.env.PLAYWRIGHT_DISCOVERY_BACKEND_PORT ?? 4183)
if (
  [port, backendPort].some((p) => !Number.isInteger(p) || p < 1 || p > 65535) ||
  port === backendPort
)
  throw new Error('Discovery app and backend ports must be distinct valid ports')

export default defineConfig({
  ...base,
  testDir: './tools/discovery-search/tests',
  outputDir: 'discovery-search-test-results',
  reporter: [['list'], ['html', { outputFolder: 'discovery-search-report', open: 'never' }]],
  use: { ...base.use, baseURL: `http://127.0.0.1:${port}` },
  webServer: [
    {
      command: `npm run research:demo -- --port ${backendPort} --data-dir .local-research/discovery-tests`,
      url: `http://127.0.0.1:${backendPort}`,
      reuseExistingServer: false,
    },
    {
      command: `npm run dev -- --host 127.0.0.1 --port ${port} --strictPort`,
      url: `http://127.0.0.1:${port}`,
      reuseExistingServer: false,
      env: { DRIVEPLUS_SEARCH_BACKEND_PORT: String(backendPort) },
    },
  ],
})
