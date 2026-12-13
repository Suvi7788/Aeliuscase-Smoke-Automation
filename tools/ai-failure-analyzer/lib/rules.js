'use strict';

const { CATEGORIES: C } = require('./categories');

// Rule-based signals. Each signal points at one category with a weight between 0 and 1; a
// signal is evidence, not a verdict. guardrails.js turns signals into a classification.
//
// Rules run locally on the raw (unredacted) failure; their output reaches a provider only
// through buildEvidence(), which redacts it.

function sig(category, rule, weight, detail) {
  return { category, rule, weight, detail };
}

function firstMatch(re, ...texts) {
  for (const t of texts) {
    const m = re.exec(String(t || ''));
    if (m) return m[0].slice(0, 160);
  }
  return null;
}

/** Lines of a page snapshot that look like alerts, dialogs or error messages. */
function snapshotAlertLines(snapshotText) {
  return String(snapshotText || '')
    .split(/\r?\n/)
    .filter((l) => /\b(alert|alertdialog|dialog|toast|snackbar|status)\b/i.test(l) || /error|failed|went wrong|exception|unavailable/i.test(l));
}

/**
 * @param {object} failure  from parseJunit
 * @param {object} context  { snapshotText?: string }  raw page snapshot (local only)
 * @returns {Array<{category, rule, weight, detail}>}
 */
function evaluateRules(failure, context = {}) {
  const error = failure.error || '';
  const callLog = failure.callLog || '';
  const stdout = `${failure.stdout || ''}\n${failure.stderr || ''}`;
  const stack = (failure.stack || []).join('\n');
  const snapshot = context.snapshotText || '';
  const alerts = snapshotAlertLines(snapshot).join('\n');
  const all = `${error}\n${callLog}`;
  const signals = [];
  let m;

  // ---- Environment ------------------------------------------------------------------------
  if ((m = firstMatch(/net::ERR_[A-Z_]+|\bE(?:CONNREFUSED|CONNRESET|NOTFOUND|AI_AGAIN|TIMEDOUT|HOSTUNREACH)\b|socket hang up|getaddrinfo\s+\w+/, all, stdout))) {
    signals.push(sig(C.ENVIRONMENT, 'network-error', 0.9, m));
  }
  if ((m = firstMatch(/\b50[234]\b[^\n]{0,40}(Bad Gateway|Service (Temporarily )?Unavailable|Gateway Time-?out)|\b(Bad Gateway|Service (Temporarily )?Unavailable|Gateway Time-?out)\b/i, all, stdout, alerts))) {
    signals.push(sig(C.ENVIRONMENT, 'gateway-or-service-unavailable', 0.85, m));
  }
  if ((m = firstMatch(/page\.goto: Timeout[^\n]*|Navigation timeout[^\n]*|net::ERR_ABORTED/, all))) {
    signals.push(sig(C.ENVIRONMENT, 'navigation-timeout', 0.7, m));
  }
  if ((m = firstMatch(/Missing (BASE_URL|TEST_USERNAME|TEST_PASSWORD)[^\n]*|storageState[^\n]*(ENOENT|no such file)/, all, stdout))) {
    signals.push(sig(C.ENVIRONMENT, 'configuration-or-login-setup', 0.9, m));
  }
  if ((m = firstMatch(/Target (page, context or browser has been closed|closed)|browser has disconnected|Browser closed|Page crashed|crashed/i, all))) {
    signals.push(sig(C.ENVIRONMENT, 'browser-closed-or-crashed', 0.55, m));
  }

  // ---- Automation -------------------------------------------------------------------------
  if ((m = firstMatch(/strict mode violation[^\n]*/, all))) {
    signals.push(sig(C.AUTOMATION, 'strict-mode-violation', 0.9, m));
  }
  if ((m = firstMatch(/\b(TypeError|ReferenceError|SyntaxError|RangeError)\b[^\n]*/, error))) {
    const inOwnCode = /[\\/](tests|pages|utils|helpers|fixtures|config)[\\/]/.test(stack) || /[\\/](tests|pages)[\\/]/.test(error);
    signals.push(sig(C.AUTOMATION, 'script-error', inOwnCode ? 0.85 : 0.5, m));
  }
  if ((m = firstMatch(/intercepts pointer events|element is not (visible|stable|enabled|editable)|detached from the DOM|outside of the viewport/i, all))) {
    signals.push(sig(C.AUTOMATION, 'element-not-actionable', 0.65, m));
  }

  const waitedForLocator = /waiting for (getBy|locator|page\.locator|\$|frame)/i.test(callLog) || /waiting for/i.test(callLog);
  const resolved = /locator resolved to|resolved to \d+ element|×\s*locator resolved/i.test(callLog);
  const timedOut = /Timeout\s*:?\s*\d+\s*ms|Timeout \d+ms exceeded|timed out/i.test(all);
  if (waitedForLocator && !resolved && timedOut && !/Expected/.test(error)) {
    const terms = [...`${error}\n${callLog}`.matchAll(/["'`]([^"'`]{3,60})["'`]/g)].map((x) => x[1].toLowerCase());
    const onPage = snapshot && terms.some((t) => snapshot.toLowerCase().includes(t));
    if (onPage) {
      signals.push(sig(C.AUTOMATION, 'element-on-page-but-locator-did-not-match', 0.7, 'locator text appears in the page snapshot'));
    } else {
      // The element is not there: a changed UI, missing data or a page that did not load.
      signals.push(sig(C.AUTOMATION, 'element-not-found', 0.4, 'locator never resolved'));
      signals.push(sig(C.APPLICATION, 'element-missing-from-page', 0.3, 'expected element absent from the page'));
      signals.push(sig(C.TEST_DATA, 'element-missing-maybe-no-data', 0.3, 'expected element absent from the page'));
    }
  }

  if ((m = firstMatch(/Test timeout of \d+ms exceeded[^\n]*/, all))) {
    signals.push(sig(C.AUTOMATION, 'test-timeout', 0.35, m));
    signals.push(sig(C.ENVIRONMENT, 'test-timeout-slow-environment', 0.3, m));
  }

  const attempts = failure.attempts || [];
  if (attempts.length > 1) {
    const kinds = new Set(attempts.map((a) => a.message.split('\n')[0].replace(/\d+/g, 'N')));
    if (kinds.size > 1) signals.push(sig(C.AUTOMATION, 'different-error-on-each-retry', 0.4, `${kinds.size} different errors across ${attempts.length} attempts`));
  }

  // ---- Test data --------------------------------------------------------------------------
  if ((m = firstMatch(/already exists|duplicate (record|entry|key|value)|is already (taken|in use|registered)/i, all, stdout, alerts))) {
    signals.push(sig(C.TEST_DATA, 'duplicate-record', 0.75, m));
  }
  if ((m = firstMatch(/no (records?|results|data|matching [\w ]+) (were )?(found|available)|record not found|could not find (the )?(case|record|user|party|document)[^\n]*/i, all, stdout))) {
    signals.push(sig(C.TEST_DATA, 'record-not-found', 0.7, m));
  } else if ((m = firstMatch(/no (records?|results|data) (were )?(found|available)/i, alerts))) {
    signals.push(sig(C.TEST_DATA, 'page-shows-no-records', 0.45, m));
  }
  if (/toHaveCount|toBeGreaterThan|length/.test(error) && /Received:?\s*0\b|Received length:\s*0\b|Received array:\s*\[\]/.test(error)) {
    signals.push(sig(C.TEST_DATA, 'empty-list', 0.55, 'the list the test needed was empty'));
  }
  if ((m = firstMatch(/[\\/]data[\\/][\w-]+\.json|testData\.[\w.]+|faker\.[\w.]+/, error, stack))) {
    signals.push(sig(C.TEST_DATA, 'test-data-file-in-error', 0.4, m));
  }

  // ---- Application ------------------------------------------------------------------------
  if ((m = firstMatch(/something went wrong|internal server error|unexpected error|an error (has )?occurred|unhandled exception|server error/i, alerts))) {
    signals.push(sig(C.APPLICATION, 'error-message-on-page', 0.8, m));
  }
  if ((m = firstMatch(/\b500\b[^\n]{0,30}Internal Server Error|status(?: code)?:?\s*500\b/i, all, stdout))) {
    signals.push(sig(C.APPLICATION, 'http-500', 0.75, m));
  }
  const valueMismatch = /Expected[^\n]*:[^\n]*\n[^\n]*Received/.test(error) && /toHave(Text|Value|Values|Count|Attribute|URL|Title)|toBe\b|toEqual|toContain|toMatch/.test(error);
  if (valueMismatch) {
    // On its own this cannot tell a wrong application value from a test that checked too early
    // or targeted the wrong element, so it supports both and decides neither.
    signals.push(sig(C.APPLICATION, 'value-mismatch', 0.45, 'the page showed a different value than expected'));
    signals.push(sig(C.AUTOMATION, 'value-mismatch-timing-or-target', 0.35, 'assertion may have run too early or on the wrong element'));
  } else if (/^\s*Error:\s+(?!expect\(|locator|page\.|Timeout|browser|net::)[^\n]{10,}/.test(error) && !/\b(TypeError|ReferenceError)\b/.test(error)) {
    // A custom assertion message written in the test ("the thread shows a different number ...").
    signals.push(sig(C.APPLICATION, 'custom-assertion-failed', 0.4, error.split('\n')[0].trim().slice(0, 160)));
    signals.push(sig(C.AUTOMATION, 'custom-assertion-may-be-wrong', 0.3, 'the check itself may be wrong'));
  }

  return signals;
}

module.exports = { evaluateRules, snapshotAlertLines };
