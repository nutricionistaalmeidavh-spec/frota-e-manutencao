import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: 'tests/e2e',
  use: {
    baseURL: 'http://127.0.0.1:4173',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  webServer: { command: 'npm run preview:web', url: 'http://127.0.0.1:4173', reuseExistingServer: true },
  reporter: [['list'], ['html', { outputFolder: 'qa-artifacts/playwright-report', open: 'never' }]],
});
