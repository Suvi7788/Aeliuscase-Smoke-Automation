'use strict';

const fs = require('fs');
const path = require('path');
const { redactDeep } = require('./redact');

// Builds the text evidence a provider sees for one failure. Text first: error, call log, page
// snapshot excerpt, source code around the failing line, retry history. Screenshots are only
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
  sourceContextLines: 12,
  pageObjectSnippets: 2,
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

function snippet(file, line, context) {
  const text = readText(file);
  if (text == null || !line) return null;
  const lines = text.split(/\r?\n/);
  const from = Math.max(1, line - context);
  const to = Math.min(lines.length, line + context);
  const out = [];
  for (let n = from; n <= to; n += 1) out.push(`${n === line ? '>' : ' '} ${String(n).padStart(4)} | ${lines[n - 1]}`);
  return out.join('\n');
}

/** Page-object frames from the stack ("at ... (D:\\repo\\pages\\X.js:42:7)"). */
function pageObjectFrames(stack, sourceRoot) {
  const frames = [];
  for (const line of stack || []) {
    const m = /((?:[A-Za-z]:)?[^\s()]*?[\\/](pages|utils|helpers|fixtures|config)[\\/][^\s():]+\.[cm]?[jt]s):(\d+)(?::\d+)?/.exec(line);
    if (!m) continue;
    const rel = m[1].replace(/\\/g, '/').replace(/^.*?\/((?:pages|utils|helpers|fixtures|config)\/)/, '$1');
    frames.push({ file: rel, abs: path.join(sourceRoot, ...rel.split('/')), line: Number(m[3]) });
  }
  return frames;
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
 * @param {object} options    { artifactsRoot, sourceRoot, testDir, ruleSignals, redactOptions }
 * @returns {{ evidence: object, redactions: Record<string, number> }}
 */
function buildEvidence(failure, artifacts, options = {}) {
  const sourceRoot = options.sourceRoot || process.cwd();
  const testDir = options.testDir || 'tests';
  const artifactsRoot = options.artifactsRoot || process.cwd();

  let snapshot = null;
  if (artifacts.pageSnapshot) {
    const md = readText(path.join(artifactsRoot, ...artifacts.pageSnapshot.path.split('/')));
    if (md) snapshot = snapshotExcerpt(md, `${failure.error}\n${failure.callLog}`, LIMITS.snapshotChars);
  }

  const specPath = path.join(sourceRoot, testDir, ...failure.file.split('/'));
  const source = [];
  const specSnippet = snippet(specPath, failure.line, LIMITS.sourceContextLines);
  if (specSnippet) source.push({ file: `${testDir}/${failure.file}`, line: failure.line, code: specSnippet });
  for (const frame of pageObjectFrames(failure.stack, sourceRoot).slice(0, LIMITS.pageObjectSnippets)) {
    const code = snippet(frame.abs, frame.line, 8);
    if (code) source.push({ file: frame.file, line: frame.line, code });
  }

  const error = cap(failure.error, LIMITS.errorChars);
  const callLog = cap(failure.callLog, LIMITS.callLogChars);
  const stdout = cap(failure.stdout, LIMITS.stdoutChars);
  const raw = {
    test: {
      id: failure.id,
      title: failure.title,
      file: `${testDir}/${failure.file}`,
      line: failure.line,
      tags: failure.tags,
      durationSec: failure.durationSec,
    },
    error: error.text,
    callLog: callLog.text,
    stdout: stdout.text,
    retryHistory: (failure.attempts || []).map((a) => ({ attempt: a.attempt, error: a.message.split('\n').slice(0, 3).join('\n') })),
    // fromAttempt matters when retries happened: the latest snapshot may be from an earlier attempt.
    pageSnapshot: snapshot ? { excerpt: snapshot.text, selection: snapshot.strategy, truncated: snapshot.truncated, fromAttempt: artifacts.pageSnapshot.attempt } : null,
    source,
    ruleSignals: (options.ruleSignals || []).map((s) => ({ category: s.category, rule: s.rule, weight: s.weight, detail: s.detail })),
    media: {
      screenshot: screenshotDecision(failure, artifacts, snapshot),
      video: { available: Boolean(artifacts.video), sent: false },
      trace: { available: Boolean(artifacts.trace), sent: false },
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

module.exports = { buildEvidence, snapshotExcerpt, locatorTerms, pageObjectFrames, LIMITS };
