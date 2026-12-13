'use strict';

const fs = require('fs');
const path = require('path');

// Attachment paths in results.xml are relative to the report and use the separator of the
// machine that ran the tests: "test-results\\x\\test-failed-1.png" from a Windows run,
// "test-results/x/test-failed-1.png" (or an absolute /home/vsts/... path) from a Linux agent.
// Everything is normalised to forward slashes and re-rooted on the folder the artifacts are in now.

function toPosix(p) {
  return String(p).replace(/\\/g, '/');
}

/**
 * Where an attachment lives on this machine.
 * @param {string} rawPath  path as written in results.xml
 * @param {string} root     folder that holds test-results/ (by default, the results.xml folder)
 */
function resolveAttachment(rawPath, root) {
  const p = toPosix(rawPath).trim();
  const marker = p.lastIndexOf('test-results/');
  // Re-root anything under test-results/, so absolute paths from another machine still resolve.
  const relative = marker >= 0 ? p.slice(marker) : p.replace(/^[A-Za-z]:\//, '').replace(/^\/+/, '');
  return path.join(root, ...relative.split('/'));
}

function kindOf(filePath) {
  const name = toPosix(filePath).split('/').pop();
  if (/^test-failed-\d+\.png$/.test(name) || /\.(png|jpe?g)$/i.test(name)) return 'screenshot';
  if (/\.webm$/i.test(name)) return 'video';
  if (name === 'error-context.md') return 'pageSnapshot';
  if (/^trace.*\.zip$/i.test(name)) return 'trace';
  if (/^trace.*\.summary\.json$/i.test(name)) return 'traceSummary';
  return 'other';
}

/** Retry number from a Playwright output folder name ("...-chromium-retry2" -> 2). */
function attemptOf(filePath) {
  const m = /-retry(\d+)\//.exec(toPosix(filePath) + '/');
  return m ? Number(m[1]) : 0;
}

function listDir(dir) {
  try {
    return fs.readdirSync(dir).map((n) => path.join(dir, n));
  } catch {
    return [];
  }
}

/**
 * The trace evidence of a failure: the earliest attempt that has a trace or a saved trace summary.
 * With trace 'retain-on-first-failure' that is the first attempt (retries are not recorded); with the
 * older 'on-first-retry' it is retry 1; with 'on' or 'retain-on-failure' every attempt has one and
 * the first failure is used, the others are only listed (otherAttempts), so evidence never mixes attempts.
 */
function traceEvidenceOf(items) {
  const usable = items.filter((i) => i.exists && (i.kind === 'trace' || i.kind === 'traceSummary'));
  const attempts = [...new Set(usable.map((i) => i.attempt))].sort((a, b) => a - b);
  if (!attempts.length) return null;
  const at = attempts[0];
  return {
    attempt: at,
    trace: usable.find((i) => i.attempt === at && i.kind === 'trace') || null,
    summary: usable.find((i) => i.attempt === at && i.kind === 'traceSummary') || null,
    otherAttempts: attempts.slice(1),
  };
}

/**
 * Collects a failure's artifacts: the listed attachments, anything else in their folders (a saved
 * trace summary is never listed in results.xml) and in the sibling "-retryN" folders (older reports
 * may not list everything).
 * Only file locations and sizes are collected here, never file contents.
 */
function collectArtifacts(failure, root) {
  const seen = new Set();
  const items = [];
  const add = (absPath, listed) => {
    const key = path.resolve(absPath).toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    let size = null;
    let exists = false;
    try {
      const st = fs.statSync(absPath);
      exists = st.isFile();
      size = exists ? st.size : null;
    } catch {
      /* missing */
    }
    items.push({
      kind: kindOf(absPath),
      attempt: attemptOf(absPath),
      path: toPosix(path.relative(root, absPath)),
      exists,
      size,
      listedInReport: listed,
    });
  };

  const dirs = new Set();
  for (const raw of failure.attachments || []) {
    const abs = resolveAttachment(raw, root);
    add(abs, true);
    dirs.add(path.dirname(abs).replace(/-retry\d+$/, ''));
  }
  for (const baseDir of dirs) {
    for (const file of listDir(baseDir)) add(file, false);
    for (let retry = 1; retry <= 5; retry += 1) {
      for (const file of listDir(`${baseDir}-retry${retry}`)) add(file, false);
    }
  }
  items.sort((a, b) => a.attempt - b.attempt || a.kind.localeCompare(b.kind));

  const pick = (kind) => items.filter((i) => i.kind === kind && i.exists);
  const latest = (kind) => pick(kind).slice(-1)[0] || null;
  const traceEvidence = traceEvidenceOf(items);
  return {
    items,
    screenshot: latest('screenshot'),
    pageSnapshot: latest('pageSnapshot'),
    // The trace of the attempt the network and console evidence comes from (see traceEvidenceOf).
    trace: traceEvidence?.trace || null,
    traceEvidence,
    video: latest('video'),
    missing: items.filter((i) => !i.exists).map((i) => i.path),
  };
}

module.exports = { collectArtifacts, traceEvidenceOf, resolveAttachment, kindOf, attemptOf, toPosix };
