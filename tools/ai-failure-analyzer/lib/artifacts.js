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
 * Collects a failure's artifacts: the listed attachments plus anything in the sibling
 * "-retryN" folders (traces are recorded on retries, and older reports may not list them).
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
    for (let retry = 1; retry <= 5; retry += 1) {
      for (const file of listDir(`${baseDir}-retry${retry}`)) add(file, false);
    }
  }
  items.sort((a, b) => a.attempt - b.attempt || a.kind.localeCompare(b.kind));

  const pick = (kind) => items.filter((i) => i.kind === kind && i.exists);
  const latest = (kind) => pick(kind).slice(-1)[0] || null;
  return {
    items,
    screenshot: latest('screenshot'),
    pageSnapshot: latest('pageSnapshot'),
    trace: latest('trace'),
    video: latest('video'),
    missing: items.filter((i) => !i.exists).map((i) => i.path),
  };
}

module.exports = { collectArtifacts, resolveAttachment, kindOf, attemptOf, toPosix };
