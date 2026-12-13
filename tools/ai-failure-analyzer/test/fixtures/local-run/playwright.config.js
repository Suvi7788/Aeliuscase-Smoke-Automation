// Isolated Playwright project used only by the analyzer's workflow tests. Its tests are plain assertions:
// no application, no credentials. The tests copy this folder to a temporary directory and run it there.
// Environment variables select the failure to simulate:
//   FIXTURE_REPORT=none|invalid         no results.xml, or a broken one
//   FIXTURE_GLOBAL_SETUP=<mode>         see setup/global-setup.js
//   FIXTURE_GLOBAL_TEARDOWN=fail        global teardown throws after the tests
//   FIXTURE_CONFIG_ERROR=1              this file fails to load
if (process.env.FIXTURE_CONFIG_ERROR) require('./does-not-exist');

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
  globalSetup: './setup/global-setup.js',
  globalTeardown: './setup/global-teardown.js',
});
