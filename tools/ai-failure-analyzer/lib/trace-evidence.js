'use strict';

const path = require('path');
const { readTrace, matchExpected, publicTrace, readTraceSummary, matchExpectedFromSummary } = require('./trace');

// Network and browser evidence for one failed test, and what is available or missing and why.
// The source is the trace of the test's earliest failed attempt that has one (artifacts.traceEvidence):
// the raw trace.zip when it is there, otherwise its saved, redacted summary (trace.summary.json) when
// the raw trace was removed after an earlier analysis. Nothing here is redacted yet: callers redact.

const HTTP_FAILURES_PER_TEST = 5;
const GROUP_ITEMS = 10;

function abs(root, rel) {
  return path.join(root, ...rel.split('/'));
}

/** Why there is no trace for this failure. */
function noTraceReason(failure, artifacts) {
  const listedButMissing = (artifacts.items || []).filter((i) => (i.kind === 'trace' || i.kind === 'traceSummary') && !i.exists);
  if (listedButMissing.length) return `the trace listed in results.xml is missing (${listedButMissing[0].path}); it was moved or deleted after the run`;
  if ((failure.retries || 0) === 0) {
    return 'no trace was recorded for this test: the trace setting the run used did not record its only attempt (with the older setting \'on-first-retry\', only retries are recorded); re-run it with --trace on';
  }
  return 'no trace was recorded for any attempt of this test (check the trace setting the run used)';
}

/**
 * @returns {{ network, trace, logs, raw, status }}
 *   network  the evidence.network object (expected requests, counts, failed and recent API requests)
 *   trace    publicTrace() of the source, or null: console errors, page errors, failed resources
 *   raw      the readTrace() result when the raw trace was read (for writing a summary), else null
 *   status   { source, attempt, otherAttempts, traceFile, summaryFile, network, browser } with reasons
 */
function traceEvidence(failure, artifacts, artifactsRoot, expected) {
  const te = artifacts.traceEvidence;
  const base = { otherAttempts: te?.otherAttempts || [], traceFile: te?.trace?.path || null, summaryFile: te?.summary?.path || null, attempt: te ? te.attempt : null };
  if (!te) {
    const reason = noTraceReason(failure, artifacts);
    return {
      network: { available: false, reason, expectedRequests: matchExpected(expected, null) },
      trace: null,
      raw: null,
      status: { ...base, source: null, network: { available: false, reason }, browser: { available: false, reason } },
    };
  }

  let source = null;
  let read = null;
  let readProblem = null;
  if (te.trace) {
    read = readTrace(abs(artifactsRoot, te.trace.path));
    if (read.available) source = 'trace';
    else readProblem = read.reason;
  }
  if (!source && te.summary) {
    const summary = readTraceSummary(abs(artifactsRoot, te.summary.path));
    if (summary.available) {
      read = summary;
      source = 'trace-summary';
    } else {
      readProblem = readProblem ? `${readProblem}; ${summary.reason}` : summary.reason;
    }
  }
  if (!source) {
    const reason = readProblem || 'the trace could not be read';
    return {
      network: { available: false, reason, traceFile: base.traceFile, expectedRequests: matchExpected(expected, null) },
      trace: null,
      raw: null,
      status: { ...base, source: null, network: { available: false, reason }, browser: { available: false, reason } },
    };
  }

  const logs = read.logs || { network: true, browser: true };
  const fromSummary = source === 'trace-summary';
  const pub = fromSummary ? read : publicTrace(read);
  let expectedRequests;
  if (!logs.network) expectedRequests = matchExpected(expected, null).map((x) => ({ ...x, note: 'the trace has no network log' }));
  else expectedRequests = fromSummary ? matchExpectedFromSummary(expected, read) : matchExpected(expected, read);

  const where = fromSummary ? `the saved summary ${te.summary.path} (the raw trace was removed after an earlier analysis)` : te.trace.path;
  const networkReason = logs.network ? null : `the trace has no network log (${where}); Playwright records network traffic only when the trace keeps DOM snapshots`;
  const browserReason = logs.browser ? null : `the trace has no browser event log (${where})`;
  const network = logs.network
    ? {
        available: true,
        source,
        traceFile: base.traceFile,
        summaryFile: fromSummary ? te.summary.path : null,
        fromAttempt: te.attempt,
        counts: pub.counts,
        expectedRequests,
        failedRequests: pub.failedRequests,
        recentApiRequests: pub.recentApiRequests,
        failedResources: pub.failedResources,
      }
    : { available: false, reason: networkReason, source, traceFile: base.traceFile, fromAttempt: te.attempt, expectedRequests };
  // Drop fields of a saved summary that are not trace evidence.
  const { fromSummary: _f, savedExpectedRequests: _s, createdAt: _c, traceFile: _t, traceSha1: _h, traceBytes: _b, ...browserTrace } = pub;
  return {
    network,
    trace: logs.browser ? browserTrace : null,
    raw: fromSummary ? null : read,
    status: {
      ...base,
      source,
      network: { available: logs.network, reason: networkReason },
      browser: { available: logs.browser, reason: browserReason },
    },
  };
}

function httpFailureOf(n) {
  const out = { method: n.method, host: n.host, path: n.path, status: n.status };
  if (n.failure) out.failure = n.failure;
  if (n.errorMessage) out.errorMessage = n.errorMessage;
  return out;
}

/**
 * The per-test row of the evidence table: what exists for this failure, what is missing and why.
 * @param {object} failure
 * @param {object} ev  traceEvidence() result
 */
function testDiagnostics(failure, ev) {
  const s = ev.status;
  const counts = ev.network.counts || ev.trace?.counts || null;
  const missing = [];
  if (!s.network.available && !s.browser.available && s.network.reason === s.browser.reason) missing.push({ evidence: 'network and console', reason: s.network.reason });
  else {
    if (!s.network.available) missing.push({ evidence: 'network', reason: s.network.reason });
    if (!s.browser.available) missing.push({ evidence: 'console', reason: s.browser.reason });
  }
  if (!failure.artifacts.pageSnapshot) missing.push({ evidence: 'page snapshot', reason: 'no error-context.md was saved for this test' });
  return {
    trace: {
      recorded: Boolean(s.traceFile || s.summaryFile),
      source: s.source, // 'trace' | 'trace-summary' | null
      attempt: s.attempt,
      file: s.traceFile,
      summaryFile: s.summaryFile,
      otherAttempts: s.otherAttempts,
    },
    network: {
      available: s.network.available,
      reason: s.network.reason,
      requests: s.network.available ? counts?.requests ?? null : null,
      apiRequests: s.network.available ? counts?.apiRequests ?? null : null,
      failedApiRequests: s.network.available ? counts?.failedApiRequests ?? null : null,
    },
    console: {
      available: s.browser.available,
      reason: s.browser.reason,
      consoleErrors: s.browser.available ? counts?.consoleErrors ?? 0 : null,
      pageErrors: s.browser.available ? counts?.pageErrors ?? 0 : null,
    },
    httpFailures: s.network.available ? (ev.network.failedRequests || []).slice(-HTTP_FAILURES_PER_TEST).map(httpFailureOf) : [],
    consoleErrors: s.browser.available ? (ev.trace?.consoleErrors || []).map((e) => e.text) : [],
    pageErrors: s.browser.available ? (ev.trace?.pageErrors || []).map((e) => e.message) : [],
    expectedRequests: (ev.network.expectedRequests || []).map((x) => ({ method: x.method, pattern: x.pattern, seen: x.seen })),
    missing,
  };
}

function tally(values) {
  const m = new Map();
  for (const v of values) m.set(v.key, { ...(m.get(v.key) || v.item), tests: (m.get(v.key)?.tests || 0) + 1 });
  return [...m.values()].sort((a, b) => b.tests - a.tests).slice(0, GROUP_ITEMS);
}

/**
 * Evidence coverage of a failure group, from every member's testDiagnostics(): how many tests have a
 * trace, network and console evidence, and which HTTP failures, console errors and missing evidence
 * they share. Counts are per test: a request failing three times in one test counts once.
 */
function groupCoverage(rows) {
  const uniq = (list) => [...new Map(list.map((x) => [x.key, x])).values()];
  const http = rows.flatMap((r) => uniq(r.httpFailures.map((h) => ({ key: `${h.method} ${h.host || ''}${h.path} ${h.status ?? h.failure}`, item: { method: h.method, host: h.host, path: h.path, status: h.status, failure: h.failure, errorMessage: h.errorMessage } }))));
  const consoleErrors = rows.flatMap((r) => uniq([...r.consoleErrors, ...r.pageErrors].map((t) => ({ key: t, item: { text: t } }))));
  const missing = rows.flatMap((r) => uniq(r.missing.map((m) => ({ key: `${m.evidence}: ${m.reason}`, item: { evidence: m.evidence, reason: m.reason } }))));
  const expected = new Map();
  for (const r of rows) {
    for (const x of r.expectedRequests) {
      const key = `${x.method || ''} ${x.pattern || ''}`;
      const e = expected.get(key) || { method: x.method, pattern: x.pattern, sent: 0, notSent: 0, unknown: 0 };
      if (x.seen === true) e.sent += 1;
      else if (x.seen === false) e.notSent += 1;
      else e.unknown += 1;
      expected.set(key, e);
    }
  }
  return {
    tests: rows.length,
    withTrace: rows.filter((r) => r.trace.recorded).length,
    withNetwork: rows.filter((r) => r.network.available).length,
    withConsole: rows.filter((r) => r.console.available).length,
    traceAttempts: [...new Set(rows.filter((r) => r.trace.attempt != null).map((r) => r.trace.attempt))].sort(),
    httpFailures: tally(http),
    consoleErrors: tally(consoleErrors),
    expectedRequests: [...expected.values()],
    missing: tally(missing),
  };
}

module.exports = { traceEvidence, testDiagnostics, groupCoverage, noTraceReason };
