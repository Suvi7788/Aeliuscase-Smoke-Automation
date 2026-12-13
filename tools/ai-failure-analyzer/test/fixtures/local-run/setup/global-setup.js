// Global setup for the isolated fixture project. It does nothing unless FIXTURE_GLOBAL_SETUP selects
// a failure to simulate. No real site, account or credential is involved.
const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');
const { chromium } = require('@playwright/test');

async function globalSetup() {
  const mode = process.env.FIXTURE_GLOBAL_SETUP;
  if (!mode) return;

  if (mode === 'missing-credentials') {
    throw new Error('Missing TEST_USERNAME or TEST_PASSWORD environment variables');
  }
  if (mode === 'crash') {
    process.exit(3); // Playwright stops at once: no error message, no results.xml
  }
  if (mode === 'leaks-credentials') {
    // Like a login helper that puts the credentials it used into its error message.
    const env = dotenv.parse(fs.readFileSync(path.join(__dirname, '..', `.env.${process.env.ENV || 'qa'}`)));
    throw new Error(`Login rejected for ${env.TEST_USERNAME} with password ${env.TEST_PASSWORD}`);
  }
  if (mode === 'login-timeout') {
    // Like tests/setup/global-setup.js: the login never reaches the dashboard. Local page, no network.
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      await page.setContent('<form><input name="user"><button>Log in</button></form>');
      await page.waitForURL(/dashboard/, { timeout: 1000 });
    } finally {
      await browser.close();
    }
  }
}

module.exports = globalSetup;
