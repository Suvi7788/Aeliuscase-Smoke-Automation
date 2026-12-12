// Isolated Playwright project used only by run-local.test.js. Its tests are plain assertions: no browser,
// no application, no credentials. The tests copy this folder to a temporary directory and run it there.
const { defineConfig } = require('@playwright/test');

function resultsReporter() {
  if (process.env.FIXTURE_REPORT === 'none') return []; // simulates a run that writes no results.xml
  if (process.env.FIXTURE_REPORT === 'invalid') return [['./invalid-results-reporter.js']];
  return [['junit', { outputFile: 'results.xml' }]];
}

module.exports = defineConfig({
  testDir: './tests',
  reporter: [['line'], ...resultsReporter()],
  retries: 0,
  workers: 1,
});
