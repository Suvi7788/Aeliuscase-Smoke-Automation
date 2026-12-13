'use strict';

const { describeCallPath } = require('./source');

// Puts a failure's evidence in order for a person (and later an AI provider) to reason about:
//   facts            read directly from the error, the stack, the code or the network log
//   observations     what the artifacts show, without interpreting it
//   possibleExplanations   hypotheses consistent with the facts; never confirmed here
//   recommendedInvestigations   concrete next checks
//   missingEvidence  what would have helped and was not available
// It never chooses a category: classification stays with rules.js and guardrails.js.

/** The shape of the failure, from its error text. */
function failureKind(error) {
  const e = String(error || '');
  if (/(waitForResponse|waitForRequest)[^\n]*Timeout|Timeout[^\n]*waiting for event "(response|request)"/.test(e)) return 'network-wait-timeout';
  if (/strict mode violation/.test(e)) return 'strict-mode-violation';
  if (/\b(TypeError|ReferenceError|SyntaxError|RangeError)\b/.test(e)) return 'script-error';
  if (/page\.(goto|waitForURL)|net::ERR_|Navigation timeout/.test(e)) return 'navigation';
  if (/Test timeout of \d+ms exceeded/.test(e)) return 'test-timeout';
  if (/expect\([^)]*\)\.\w+/.test(e) && /Expected|Received/.test(e)) return 'assertion-mismatch';
  if (/expect\([^)]*\)\.\w+/.test(e) || /Locator:|locator\.\w+: Timeout|waiting for (getBy|locator)/.test(e)) return 'locator-timeout';
  if (/^\s*Error:\s+(?!expect\(|locator|page\.)/.test(e)) return 'custom-assertion';
  return 'other';
}

function headline(error) {
  return String(error || '').split('\n').map((l) => l.trim()).find(Boolean) || '(no error message)';
}

function timeoutMs(error) {
  const m = /Timeout (\d+)ms exceeded|timeout of (\d+)ms/i.exec(String(error || ''));
  return m ? Number(m[1] || m[2]) : null;
}

function requestLabel(exp) {
  return `${exp.method || '(any method)'} ${exp.pattern || '(no URL pattern found)'}`;
}

function entryLabel(n) {
  const status = n.status != null ? `HTTP ${n.status}` : n.failure || 'no response';
  return `${n.method} ${n.host ? `${n.host}` : ''}${n.path} -> ${status}${n.errorMessage ? ` (${n.errorMessage})` : ''}`;
}

/**
 * @param {object} input
 *   failure       from parseJunit (raw, local)
 *   source        from collectSourceEvidence
 *   network       { available, reason, expected: matchExpected(), trace: readTrace() public view }
 *   pageMessages  messages read from the page snapshot
 *   artifacts     from collectArtifacts
 *   specFile      tests/<file> for the re-run command
 */
function buildDiagnosis({ failure, source, network, pageMessages = [], artifacts, specFile, envName }) {
  const kind = failureKind(failure.error);
  const facts = [];
  const observations = [];
  const explanations = [];
  const investigations = [];
  const missing = [];
  const ms = timeoutMs(failure.error);
  const trace = network?.trace;
  const expected = network?.expected || [];

  // ---- Facts ------------------------------------------------------------------------------
  facts.push(`Error: ${headline(failure.error)}`);
  if (source?.callPath?.length) facts.push(`Failed at ${describeCallPath(source.callPath)}`);
  if (source?.failingTestLine && source.testDeclaration?.line && source.failingTestLine.line !== source.testDeclaration.line) {
    facts.push(`The test is declared at ${source.testDeclaration.file}:${source.testDeclaration.line}; the step that failed is at line ${source.failingTestLine.line}`);
  }
  for (const exp of expected) {
    facts.push(`The code was waiting for ${requestLabel(exp)}${exp.declaredAt ? ` (passed in at ${exp.declaredAt})` : ''}`);
    if (kind === 'network-wait-timeout') facts.push(`No response matching it arrived within ${ms ? `${ms} ms` : 'the wait timeout'}`);
    if (exp.seen === true) facts.push(`The network log shows it was sent: ${exp.matches.map(entryLabel).join('; ')}`);
    if (exp.seen === false) facts.push(`The network log does not contain it: ${exp.note}`);
  }
  if (failure.retries) facts.push(`Failed on all ${failure.retries + 1} attempts`);

  // ---- Observations -----------------------------------------------------------------------
  if (pageMessages.length) observations.push(`Messages on the page when it failed: ${pageMessages.map((m) => `"${m}"`).join(', ')}`);
  for (const exp of expected.filter((x) => x.seen === false)) {
    if (exp.sameUrlOtherMethod?.length) observations.push(`Same URL, other method: ${exp.sameUrlOtherMethod.map(entryLabel).join('; ')}`);
    if (exp.similarRequests?.length) observations.push(`Requests to the same API area: ${exp.similarRequests.map(entryLabel).join('; ')}`);
  }
  if (trace?.available) {
    if (trace.failedRequests.length) observations.push(`Failed API requests during the test: ${trace.failedRequests.map(entryLabel).join('; ')}`);
    if (trace.pageErrors.length) observations.push(`Uncaught errors in the page: ${trace.pageErrors.map((e) => `"${e.message}"${e.count > 1 ? ` x${e.count}` : ''}`).join('; ')}`);
    if (trace.consoleErrors.length) observations.push(`Console errors: ${trace.consoleErrors.map((e) => `"${e.text}"${e.count > 1 ? ` x${e.count}` : ''}`).join('; ')}`);
    if (!trace.failedRequests.length && !trace.pageErrors.length && !trace.consoleErrors.length) observations.push('The trace shows no failed API request, console error or page error.');
  }
  if (artifacts?.screenshot) observations.push('A screenshot of the page at the failure is available.');

  // ---- Possible explanations (unconfirmed) -------------------------------------------------
  const add = (text, basis) => explanations.push({ text, basis, confirmed: false });
  const anyExpected = expected[0];
  switch (kind) {
    case 'network-wait-timeout':
      if (anyExpected?.seen === true) {
        add('The request was sent but its response arrived after the wait gave up, or the response did not satisfy the wait condition.', 'the request is in the network log');
      } else if (anyExpected?.seen === false && (anyExpected.sameUrlOtherMethod?.length || anyExpected.similarRequests?.length)) {
        add('The application sent a different request than the test expects (another endpoint or method). The application or the test may have changed.', 'similar requests are in the network log');
      } else {
        add('The application never sent the request: the save may have been blocked in the browser (a validation message, a disabled button, the click not registering).', anyExpected?.seen === false ? 'the request is not in the network log' : 'consistent with the timeout; not checked without a network log');
        add('The application sent the request to a different endpoint or with a different method than the test\'s URL pattern expects.', 'the wait matches on method and URL pattern');
        add('The request was sent but the server took longer than the wait timeout to respond.', 'consistent with a timeout; would show in the network log');
      }
      if (pageMessages.length) add('A message shown on the page (see observations) stopped the operation.', 'page snapshot');
      break;
    case 'locator-timeout':
      add('The element did not appear: the page may not have reached the expected state (an earlier step failed silently, data is missing, or the page was slow).', 'the locator never matched');
      add('The locator no longer matches the element: its text, role or attributes changed.', 'compare the locator with the page snapshot');
      break;
    case 'assertion-mismatch':
      add('The application showed a different value than expected.', 'Expected/Received in the error');
      add('The assertion ran before the page had updated, or checked a different element than intended.', 'same error is possible from timing or targeting');
      break;
    case 'custom-assertion':
      add('The condition the test checks was not met in the application.', 'the test\'s own assertion message');
      add('The check itself may be stricter than, or out of date with, the application\'s behaviour.', 'custom assertions encode assumptions');
      break;
    case 'navigation':
      add('The application or the network was unavailable or slow while the test ran.', 'navigation error');
      break;
    case 'test-timeout':
      add('A step waited for something that never happened; the step running at the timeout is the place to look.', 'test timeout');
      add('The environment was slower than usual.', 'test timeout');
      break;
    case 'strict-mode-violation':
      add('The locator matches more than one element; it needs to be narrowed.', 'strict mode violation');
      break;
    case 'script-error':
      add('A coding error in the test or page object (for example, reading a field of missing test data).', 'script error in the stack');
      break;
    default:
      add('No specific explanation can be suggested from the error alone.', 'unrecognised error');
  }
  if (trace?.available && trace.failedRequests.some((n) => n.status >= 500)) add('A server error during the test may be related to the failure.', 'HTTP 5xx in the network log; not proof that it caused this failure');

  // ---- Recommended investigations ---------------------------------------------------------
  const target = `${specFile}${source?.testDeclaration?.line ? `:${source.testDeclaration.line}` : ''}`;
  if (!trace?.available) investigations.push(`Re-run only this test with a trace, which records network and console activity: \`npm run test:${envName || '<env>'} -- ${target} --trace on\`, then open the trace's Network tab.`);
  if (anyExpected && kind === 'network-wait-timeout') {
    investigations.push(`In the trace or the browser's Network tab, check whether ${requestLabel(anyExpected)} is sent when the form is saved, and with which method, URL and status.`);
    investigations.push('Do the same steps manually in the environment and see whether the save completes, and which request it sends.');
  }
  if (artifacts?.screenshot) investigations.push('Open the screenshot: is the form still open, is a validation or warning message shown?');
  if (kind === 'locator-timeout' || kind === 'assertion-mismatch') investigations.push('Compare the locator and expected value with the page snapshot (error-context.md).');
  if (source?.callPath?.length) investigations.push(`Review the code at ${source.callPath[0].file}:${source.callPath[0].line}${source.callPath[1] ? ` and its caller ${source.callPath[1].file}:${source.callPath[1].line}` : ''}.`);

  // ---- Missing evidence -------------------------------------------------------------------
  if (!trace?.available) missing.push(`Network and console log: ${network?.reason || 'no trace'}`);
  else if (network && network.available === false) missing.push(`Network log: ${network.reason}`);
  if (!artifacts?.pageSnapshot) missing.push('Page snapshot (error-context.md) not found');
  if (!artifacts?.screenshot) missing.push('Screenshot not found');
  if (artifacts?.missing?.length) missing.push(`${artifacts.missing.length} artifact(s) listed in results.xml but not on disk`);
  for (const u of source?.unavailable || []) missing.push(`Source: ${u}`);
  for (const exp of expected.filter((x) => x.seen === null && trace?.available)) missing.push(`Could not check the expected request: ${exp.note}`);

  return { kind, facts, observations, possibleExplanations: explanations, recommendedInvestigations: investigations, missingEvidence: missing };
}

module.exports = { buildDiagnosis, failureKind };
