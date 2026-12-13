'use strict';

const fs = require('fs');
const path = require('path');
const { redactDeep } = require('./redact');
const { collectSourceEvidence } = require('./source');
const { traceEvidence } = require('./trace-evidence');
const { buildDiagnosis } = require('./diagnosis');

// Builds the text evidence a provider sees for one failure. Text first: error, call log, page
// snapshot excerpt, source code along the call path (source.js), network and browser activity
// from the trace of the first failed attempt when there is one (trace-evidence.js), a structured diagnosis (diagnosis.js), retry history. Screenshots are only
// flagged (available / recommended), and videos and traces are only listed as present. No
// image, video or trace content is ever placed in the evidence.
//
// Everything goes through redactDeep() before it is returned: a provider only ever receives the
// output of buildEvidence().

const LIMITS = Object.freeze({
  errorChars: 6000,
  callLogChars: 4000,
  stdoutChars: 2000,
  snapshotChars: 12000,
});

const ALERT_WORDS = /\b(alert|alertdialog|dialog|toast|snackbar|error|errors|failed|failure|invalid|required|denied|forbidden|unauthori[sz]ed|not found|something went wrong|exception|unavailable|timed? ?out|warning|500|502|503|504)\b/i;

function cap(text, max) {
  const s = String(text ?? '');
  if (s.length <= max) return { text: s, truncated: false, originalChars: s.length };
  return { text: `${s.slice(0, max)}\n[... truncated: ${s.length - max} more characters not included]`, truncated: true, originalChars: s.length };
}

function readText(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

/** Quoted strings and placeholders from a Playwright locator, used to find the relevant part of the page. */
function locatorTerms(errorText) {
  const terms = new Set();
  const locatorLines = String(errorText).split('\n').filter((l) => /Locator:|waiting for|locator\(|getBy/.test(l));
  for (const line of locatorLines) {
    for (const m of line.matchAll(/["'`]([^"'`]{3,60})["'`]/g)) terms.add(m[1]);
    for (const m of line.matchAll(/\/([^/]{3,40})\//g)) terms.add(m[1]);
  }
  return [...terms].filter((t) => !/^(button|link|tabpanel|textbox|dialog|row|cell|input|div|span)$/i.test(t));
}

/**
 * The parts of a Playwright page snapshot (error-context.md) that matter for this failure:
 * alert/error/dialog lines and the region around the elements the failing locator targets.
 */
function snapshotExcerpt(markdown, errorText, maxChars) {
  const body = markdown.replace(/\s*\[(?:ref|cursor)=[^\]]*\]/g, '');
  const lines = body.split(/\r?\n/);
  const keep = new Set();
  const addRange = (i, before, after) => {
    for (let k = Math.max(0, i - before); k <= Math.min(lines.length - 1, i + after); k += 1) keep.add(k);
  };
  lines.forEach((l, i) => {
    if (ALERT_WORDS.test(l)) addRange(i, 2, 4);
  });
  const terms = locatorTerms(errorText).map((t) => t.toLowerCase());
  lines.forEach((l, i) => {
    const low = l.toLowerCase();
    if (terms.some((t) => low.includes(t))) addRange(i, 15, 25);
  });

  let excerpt;
  let strategy;
  if (keep.size === 0) {
    excerpt = body;
    strategy = 'whole snapshot (no alert or locator match found)';
  } else {
    const out = [];
    let prev = -2;
    for (const i of [...keep].sort((a, b) => a - b)) {
      if (i !== prev + 1) out.push('  ...');
      out.push(lines[i]);
      prev = i;
    }
    excerpt = out.join('\n');
    strategy = `${keep.size} of ${lines.length} lines: alert/error lines and the area around ${terms.length} locator term(s)`;
  }
  const c = cap(excerpt, maxChars);
  const elementCount = lines.filter((l) => /^\s*- /.test(l)).length;
  return { text: c.text, truncated: c.truncated, strategy, snapshotChars: markdown.length, elementCount };
}

/** Messages a person would read on the page: alerts, dialogs, toasts and validation text. */
function pageMessages(markdown, max = 10) {
  const out = [];
  for (const raw of String(markdown || '').split(/\r?\n/)) {
    const line = raw.replace(/\s*\[(?:ref|cursor|active|level|checked|expanded|selected|disabled)(?:=[^\]]*)?\]/g, '');
    let text = null;
    let m;
    if ((m = /^\s*- (alert|alertdialog|status)\b[^:]*:\s*(.+)$/.exec(line))) text = m[2];
    else if ((m = /^\s*- (alert|alertdialog|status) "([^"]+)"/.exec(line))) text = m[2];
    else if ((m = /^\s*- [\w-]+(?: "[^"]*")?:\s*"?(.*?(?:is required|are required|must be|is invalid|not valid|please (?:enter|select|provide)|cannot be|could not|failed to|went wrong|not allowed|already exists|is missing|error occurred)[^"]*)"?\s*$/i.exec(line))) text = m[1];
    if (!text) continue;
    text = text.replace(/^"|"$/g, '').replace(/\s+/g, ' ').trim();
    if (text.length < 3 || /^\/url:/.test(text)) continue;
    out.push(text.length > 200 ? `${text.slice(0, 200)} …` : text);
  }
  return [...new Set(out)].slice(0, max);
}

function screenshotDecision(failure, artifacts, snapshot) {
  if (!artifacts.screenshot) return { available: false, recommended: false, reason: 'no screenshot was saved' };
  if (/toHaveScreenshot|toMatchSnapshot|visual|screenshot/i.test(failure.error)) return { available: true, recommended: true, reason: 'the assertion is visual' };
  if (!snapshot) return { available: true, recommended: true, reason: 'no page snapshot to read instead' };
  if (snapshot.elementCount < 3) return { available: true, recommended: true, reason: 'the page snapshot is nearly empty' };
  return { available: true, recommended: false, reason: 'the page snapshot already shows the page as text' };
}

/**
 * @param {object} failure    from parseJunit
 * @param {object} artifacts  from collectArtifacts
 * @param {object} options    { artifactsRoot, sourceRoot, testDir, ruleSignals, redactOptions, envName,
 *                              source, traceEvidence }  (source and traceEvidence: already collected, to avoid reading twice)
 * @returns {{ evidence: object, redactions: Record<string, number> }}
 */
function buildEvidence(failure, artifacts, options = {}) {
  const sourceRoot = options.sourceRoot || process.cwd();
  const testDir = options.testDir || 'tests';
  const artifactsRoot = options.artifactsRoot || process.cwd();

  let snapshot = null;
  let messages = [];
  if (artifacts.pageSnapshot) {
    const md = readText(path.join(artifactsRoot, ...artifacts.pageSnapshot.path.split('/')));
    if (md) {
      snapshot = snapshotExcerpt(md, `${failure.error}\n${failure.callLog}`, LIMITS.snapshotChars);
      messages = pageMessages(md);
    }
  }

  const sourceEvidence = options.source || collectSourceEvidence(failure, { sourceRoot, testDir });
  const { network, trace } = options.traceEvidence || traceEvidence(failure, artifacts, artifactsRoot, sourceEvidence.expectedRequests);
  const specFile = `${testDir}/${failure.file}`;
  const diagnosis = buildDiagnosis({
    failure,
    source: sourceEvidence,
    network: { available: network.available, reason: network.reason, expected: network.expectedRequests, trace },
    pageMessages: messages,
    artifacts,
    specFile,
    envName: options.envName,
  });

  const error = cap(failure.error, LIMITS.errorChars);
  const callLog = cap(failure.callLog, LIMITS.callLogChars);
  const stdout = cap(failure.stdout, LIMITS.stdoutChars);
  const raw = {
    test: {
      id: failure.id,
      title: failure.title,
      file: specFile,
      line: failure.line,
      failingLine: sourceEvidence.failingTestLine?.line ?? null,
      tags: failure.tags,
      durationSec: failure.durationSec,
    },
    error: error.text,
    callLog: callLog.text,
    stdout: stdout.text,
    retryHistory: (failure.attempts || []).map((a) => ({ attempt: a.attempt, error: a.message.split('\n').slice(0, 3).join('\n') })),
    // fromAttempt matters when retries happened: the latest snapshot may be from an earlier attempt.
    pageSnapshot: snapshot ? { excerpt: snapshot.text, selection: snapshot.strategy, truncated: snapshot.truncated, fromAttempt: artifacts.pageSnapshot.attempt } : null,
    // Code snippets (spec line, page-object methods, helpers), innermost first.
    source: sourceEvidence.snippets,
    code: {
      failingLocation: sourceEvidence.failingLocation,
      failingTestLine: sourceEvidence.failingTestLine,
      testDeclaration: sourceEvidence.testDeclaration,
      callPath: sourceEvidence.callPath,
      expectedRequests: sourceEvidence.expectedRequests,
      unavailable: sourceEvidence.unavailable,
    },
    network,
    browser: {
      available: Boolean(trace),
      reason: trace ? null : (network.reason || 'the trace has no browser event log'),
      consoleErrors: trace ? trace.consoleErrors : [],
      pageErrors: trace ? trace.pageErrors : [],
      failedResources: trace ? trace.failedResources : [],
      pageMessages: messages,
    },
    diagnosis,
    ruleSignals: (options.ruleSignals || []).map((s) => ({ category: s.category, rule: s.rule, weight: s.weight, detail: s.detail })),
    media: {
      screenshot: screenshotDecision(failure, artifacts, snapshot),
      video: { available: Boolean(artifacts.video), sent: false },
      trace: { available: Boolean(artifacts.trace), sent: false, readForNetworkEvidence: Boolean(network.available || trace), fromAttempt: artifacts.traceEvidence ? artifacts.traceEvidence.attempt : null, source: network.source || null },
    },
    truncation: {
      error: error.truncated,
      callLog: callLog.truncated,
      stdout: stdout.truncated,
      pageSnapshot: snapshot ? snapshot.truncated : false,
    },
  };
  const { value, counts } = redactDeep(raw, options.redactOptions);
  return { evidence: value, redactions: counts };
}

module.exports = { buildEvidence, snapshotExcerpt, locatorTerms, pageMessages, LIMITS };
