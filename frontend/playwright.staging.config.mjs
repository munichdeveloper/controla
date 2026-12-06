import { defineConfig, devices } from '@playwright/test';

// Smoke tests against a deployed instance (default: CE staging on Coolify).
// Unlike ./e2e nothing is mocked: every request reaches the real backend.
// They only read and log in/out, so they are safe to run against staging at any time.
export default defineConfig({
  testDir: './e2e-staging',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never', outputFolder: 'playwright-staging-report' }]] : 'list',
  timeout: 60_000,
  use: {
    baseURL: process.env.STAGING_URL || 'https://controla.test.digitalsmallbusiness.de',
    locale: 'de-DE',
    timezoneId: 'Europe/Berlin',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: {
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    },
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
