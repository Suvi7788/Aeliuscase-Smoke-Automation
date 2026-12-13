// @ts-check
import { defineConfig, devices } from '@playwright/test';
import dotenv from 'dotenv';
import path from 'path';

// Choose env: qa (default) or uat
const ENV = process.env.ENV || 'qa';

// Load .env.<env>
const envPath = path.resolve(process.cwd(), `.env.${ENV}`);
dotenv.config({ path: envPath, override: false });

export default defineConfig({
  reporter: [
    ['list'],
    ['junit', { outputFile: 'results.xml' }],
    ['html', { open: 'never' }],
  ],
  testDir: './tests',
  // Serial on purpose: every spec works on the one shared automation case (its injury, settlement panel,
  // Employer/Applicant, task and activity lists) and its tiles. Parallel workers collide on that state
  // (two settlements on one injury, cross-restored Employer/Applicant values, concurrent task saves).
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: 1,

  timeout: 100000,

  use: {
    headless: true,
    slowMo: 5000,

    // ✅ baseURL comes from env file
    baseURL: process.env.BASE_URL,

    // Records every test's first attempt and keeps the trace only when that attempt fails, so a failure
    // has network and console evidence even without retries. Retries are not recorded (one trace per
    // failed test), and a passed test leaves no trace. The filmstrip is off: the video and failure
    // screenshot below already cover it. DOM snapshots stay on because the network log needs them.
    trace: { mode: 'retain-on-first-failure', screenshots: false },
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',

    // ✅ keep separate storage state per env (so QA login doesn’t overwrite UAT)
    storageState: `storageState.${ENV}.json`,
  },

  globalSetup: './tests/setup/global-setup.js',

  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
});
