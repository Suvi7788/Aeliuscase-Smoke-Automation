'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { readTraceSummary } = require('./trace');

// KEEP_TRACES: what happens to raw Playwright traces (trace.zip) after a local run (run-local.js).
//   unset, empty, 1, true, yes  keep them (default)
//   0, false, no                remove each trace after a successful analysis, once its redacted summary
//                               (trace.summary.json) is saved and verified; the copy Playwright's HTML
//                               report keeps in playwright-report/data is removed with it
// A trace is never removed before the analysis has succeeded, never when its summary is missing or
// unreadable, and never when the file changed after it was summarised (SHA-1 check). CI runs Playwright
// directly, not through run-local.js, so this setting does not apply there.

function traceRetentionMode(env = process.env) {
  const raw = env.KEEP_TRACES;
  const value = String(raw ?? '').trim().toLowerCase();
  if (value === '' || ['1', 'true', 'yes'].includes(value)) return { mode: 'keep', note: raw == null || value === '' ? 'KEEP_TRACES not set: traces kept' : 'KEEP_TRACES set: traces kept' };
  if (['0', 'false', 'no'].includes(value)) return { mode: 'remove-after-analysis', note: 'KEEP_TRACES=0: traces removed after a successful analysis, redacted summaries kept' };
  return { mode: 'keep', note: 'KEEP_TRACES has an unrecognised value (use 1 or 0): traces kept' };
}

function sha1Of(file) {
  return crypto.createHash('sha1').update(fs.readFileSync(file)).digest('hex');
}

function inside(child, parent) {
  const rel = path.relative(parent, child);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

/**
 * Removes the raw traces listed in analysis.json's traceSummaries, each only after checking that
 * its summary is saved and readable, that it describes this exact file, and that the file lies in
 * test-results/.
 * @returns {{ removed: string[], kept: {trace: string, reason: string}[], reportCopiesRemoved: number }}
 */
function removeAnalysedTraces({ analysisFile, artifactsRoot, reportDir }) {
  const out = { removed: [], kept: [], reportCopiesRemoved: 0 };
  let entries;
  try {
    entries = JSON.parse(fs.readFileSync(analysisFile, 'utf8')).traceSummaries || [];
  } catch (err) {
    out.kept.push({ trace: '(all)', reason: `analysis.json could not be read (${err.code || err.message})` });
    return out;
  }
  const resultsDir = path.resolve(artifactsRoot, 'test-results');
  for (const e of entries) {
    const keep = (reason) => out.kept.push({ trace: e.trace, reason });
    if (!e.written || !e.traceSha1) {
      keep(`its summary was not saved${e.error ? ` (${e.error})` : ''}`);
      continue;
    }
    const traceAbs = path.resolve(artifactsRoot, ...String(e.trace).split('/'));
    const summaryAbs = path.resolve(artifactsRoot, ...String(e.summary).split('/'));
    if (!/\.zip$/i.test(traceAbs) || !inside(traceAbs, resultsDir) || !inside(summaryAbs, resultsDir)) {
      keep('it is not a trace.zip inside test-results/');
      continue;
    }
    const summary = readTraceSummary(summaryAbs);
    if (!summary.available) {
      keep(summary.reason);
      continue;
    }
    let current;
    try {
      current = sha1Of(traceAbs);
    } catch (err) {
      keep(`it could not be read (${err.code || err.message})`);
      continue;
    }
    if (current !== e.traceSha1 || summary.traceSha1 !== e.traceSha1) {
      keep('it changed after its summary was written');
      continue;
    }
    try {
      fs.rmSync(traceAbs);
      out.removed.push(e.trace);
    } catch (err) {
      keep(`it could not be removed (${err.code || err.message})`);
      continue;
    }
    // Playwright's HTML report keeps its own copy, named by the SHA-1 of the content.
    if (reportDir) {
      const copy = path.join(reportDir, 'data', `${current}.zip`);
      try {
        if (fs.statSync(copy).isFile()) {
          fs.rmSync(copy);
          out.reportCopiesRemoved += 1;
        }
      } catch {
        // no copy (no HTML report, or another location)
      }
    }
  }
  return out;
}

module.exports = { traceRetentionMode, removeAnalysedTraces };
