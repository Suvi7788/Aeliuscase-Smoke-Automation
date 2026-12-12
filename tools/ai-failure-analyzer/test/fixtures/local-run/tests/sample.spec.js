// Synthetic tests for the test:local workflow tests. Select one with --grep @fixture-pass or @fixture-fail.
const { test, expect } = require('@playwright/test');

test('adds two numbers @fixture-pass', () => {
  expect(1 + 1).toBe(2);
});

test('shows the expected case status @fixture-fail', () => {
  const shownStatus = 'Draft';
  expect(shownStatus, 'case status').toBe('Open');
});

test('reports the environment it ran in @fixture-env', () => {
  // The npm script tests read this line back from results.xml to check which ENV Playwright received.
  console.log(`FIXTURE_ENV=${process.env.ENV ?? '(unset)'}`);
});
