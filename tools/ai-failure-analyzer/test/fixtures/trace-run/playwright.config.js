// Isolated Playwright project for the first-attempt trace tests (trace-run.test.js). It runs against a
// throwaway localhost page with fake data: no application, no credentials. The tests copy this folder
// to a temporary directory and pass the AeliusCase project's own trace setting in FIXTURE_TRACE, so
// what is tested is the setting playwright.config.js really uses.
//   FIXTURE_TRACE    JSON of use.trace from the project config (required)
//   FIXTURE_RETRIES  retries (default 0)
const { defineConfig } = require('@playwright/test');

module.exports = defineConfig({
  testDir: './tests',
  reporter: [['line'], ['junit', { outputFile: 'results.xml' }], ['html', { open: 'never' }]],
  retries: Number(process.env.FIXTURE_RETRIES || 0),
  workers: 1,
  timeout: 30000,
  use: {
    trace: JSON.parse(process.env.FIXTURE_TRACE),
    screenshot: 'only-on-failure',
    video: 'off',
  },
});
