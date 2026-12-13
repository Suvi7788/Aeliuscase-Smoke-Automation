'use strict';

const fs = require('fs');
const crypto = require('crypto');
const { XMLParser } = require('fast-xml-parser');

// Playwright's JUnit reporter (playwright/lib/reporters/junit.js) writes, per test:
//   <failure message="file.spec.js:LINE:COL title"> every attempt's error, attempts after the
//   first headed "Retry #N"; <system-out> stdout of every attempt plus one [[ATTACHMENT|path]]
//   line per attachment. A test that passed on retry ("flaky") has no <failure> but keeps the
//   attachments of its failed attempts.

const ANSI = /\u001b\[[0-9;]*[A-Za-z]/g;
const ATTACHMENT = /\[\[ATTACHMENT\|([^\]]+)\]\]/g;
const RETRY_HEADER = /^[\s─-]*Retry #(\d+)[\s─-]*$/m;

function stripAnsi(text) {
  return String(text ?? '').replace(ANSI, '');
}

function textOf(node) {
  if (node == null) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (typeof node === 'object' && '#text' in node) return String(node['#text']);
  return '';
}

function asArray(value) {
  if (value == null) return [];
  return Array.isArray(value) ? value : [value];
}

/** Splits Playwright's failure text into one block per attempt. */
function splitAttempts(failureText) {
  const text = stripAnsi(failureText);
  const parts = text.split(/^[\s─-]*Retry #\d+[\s─-]*$/m);
  const headers = [...text.matchAll(new RegExp(RETRY_HEADER.source, 'gm'))].map((m) => Number(m[1]));
  return parts
    .map((body, i) => ({ attempt: i === 0 ? 0 : headers[i - 1], text: body.trim() }))
    .filter((a) => a.text.length > 0);
}

/** First "Error: ..." block of an attempt, without the call log. */
function extractError(attemptText) {
  const lines = attemptText.split(/\r?\n/);
  const start = lines.findIndex((l) => /^\s*(\w*Error|Test timeout|TimeoutError|expect\()/.test(l));
  const body = start >= 0 ? lines.slice(start) : lines;
  const callLogAt = body.findIndex((l) => /^\s*Call log:\s*$/.test(l));
  const errorLines = callLogAt >= 0 ? body.slice(0, callLogAt) : body;
  const codeFrameAt = errorLines.findIndex((l) => /^\s*>?\s*\d+\s*\|/.test(l));
  const message = (codeFrameAt >= 0 ? errorLines.slice(0, codeFrameAt) : errorLines).join('\n').trim();

  let callLog = '';
  if (callLogAt >= 0) {
    const rest = body.slice(callLogAt + 1);
    const end = rest.findIndex((l) => /^\s*$/.test(l) || /^\s*>?\s*\d+\s*\|/.test(l));
    callLog = (end >= 0 ? rest.slice(0, end) : rest).join('\n').trim();
  }
  const stack = lines.filter((l) => /^\s*at\s/.test(l)).map((l) => l.trim());
  return { message, callLog, stack };
}

function parseLocation(failureMessage) {
  const m = /([^\s:]+\.(?:spec|test)\.[cm]?[jt]sx?):(\d+):(\d+)/.exec(failureMessage || '');
  return m ? { line: Number(m[2]), column: Number(m[3]) } : { line: null, column: null };
}

function testId(classname, name) {
  return crypto.createHash('sha1').update(`${classname}::${name}`).digest('hex').slice(0, 12);
}

/**
 * Reads a Playwright JUnit file.
 * @returns {{ summary: object, failures: object[], flaky: object[] }}
 */
function parseJunit(xmlText) {
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '',
    textNodeName: '#text',
    trimValues: false,
    parseAttributeValue: false,
    isArray: (name) => ['testsuite', 'testcase'].includes(name),
  });
  const doc = parser.parse(xmlText);
  const root = doc.testsuites || (doc.testsuite ? { testsuite: doc.testsuite } : null);
  if (!root) throw new Error('Not a JUnit report: no <testsuites> or <testsuite> element');

  const summary = { tests: 0, failed: 0, skipped: 0, passed: 0, flaky: 0, durationSec: Number(root.time) || null };
  const failures = [];
  const flaky = [];

  for (const suite of asArray(root.testsuite)) {
    for (const tc of asArray(suite.testcase)) {
      summary.tests += 1;
      const name = String(tc.name ?? '');
      const classname = String(tc.classname ?? suite.name ?? '');
      const file = classname.replace(/\\/g, '/');
      const stdoutRaw = stripAnsi(textOf(tc['system-out']));
      const stderr = stripAnsi(textOf(tc['system-err'])).trim();
      const attachments = [...stdoutRaw.matchAll(ATTACHMENT)].map((m) => m[1].trim());
      const stdout = stdoutRaw.replace(ATTACHMENT, '').replace(/\n{3,}/g, '\n\n').trim();
      const base = {
        id: testId(classname, name),
        title: name,
        file,
        tags: [...new Set(name.match(/@[\w-]+/g) || [])],
        durationSec: Number(tc.time) || 0,
        stdout,
        stderr,
        attachments,
      };

      if (tc.skipped !== undefined) {
        summary.skipped += 1;
        continue;
      }
      const failureNode = tc.failure ?? tc.error;
      if (failureNode === undefined) {
        // Passed. Failure attachments on a passed test mean it failed first and passed on retry.
        if (attachments.some((a) => /test-failed-\d+\.png$|error-context\.md$|-retry\d+[\\/]/.test(a))) {
          summary.flaky += 1;
          flaky.push(base);
        } else {
          summary.passed += 1;
        }
        continue;
      }

      summary.failed += 1;
      const failureMessage = typeof failureNode === 'object' ? String(failureNode.message ?? '') : '';
      const attempts = splitAttempts(textOf(failureNode)).map((a) => ({ attempt: a.attempt, ...extractError(a.text) }));
      const last = attempts[attempts.length - 1] || { message: '', callLog: '', stack: [] };
      failures.push({
        ...base,
        ...parseLocation(failureMessage),
        failureMessage,
        error: last.message,
        callLog: last.callLog,
        stack: last.stack,
        attempts,
        retries: Math.max(0, attempts.length - 1),
      });
    }
  }
  return { summary, failures, flaky };
}

function parseJunitFile(filePath) {
  return parseJunit(fs.readFileSync(filePath, 'utf8'));
}

module.exports = { parseJunit, parseJunitFile, splitAttempts, extractError, stripAnsi };
