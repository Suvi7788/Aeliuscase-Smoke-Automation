#!/usr/bin/env node
'use strict';

// Runs Playwright, then the failure analysis. Used by the npm test scripts:
//   npm test | npm run test:qa | test:uat | test:reg | test:local  [-- <playwright test arguments>]
// test:qa, test:uat and test:reg set ENV with cross-env first, exactly as before; this script passes ENV
// and every other variable on to Playwright untouched.
//
// 1. Runs `playwright test` exactly as `npx playwright test` would, with every argument passed through
//    and the console output unchanged.
// 2. When it ends, pass or fail, diagnoses the run as a whole (lib/execution.js): did it fail in global
//    setup, configuration, test loading or test selection, did it crash, did tests run? Playwright prints
//    those errors only to the console, so its output is passed through unchanged and also read here.
// 3. Checks that this run wrote a new, readable results.xml. An old, missing or broken one is never analysed.
// 4. Runs the analyzer: per-test classification when tests ran, otherwise an execution-level report.
//    Either way ai-analysis/analysis.json and analysis.md describe this run.
// 5. Exits with Playwright's own exit code. The analysis never changes it: a failed analysis is reported
//    but doesn't fail a green run, and a successful analysis can't hide failed tests.
//
// Optional environment variables:
//   SKIP_FAILURE_ANALYSIS=1  run Playwright only: no analysis, reports and last-run.json left as they are
//   TEST_LOCAL_RESULTS       results file Playwright writes      (default: results.xml in the current folder)
//   TEST_LOCAL_OUT           report folder                       (default: ai-analysis in the current folder)
//   KEEP_TRACES=0            after a successful analysis, remove each raw trace.zip (and its copy in the
//                            HTML report) once its redacted trace.summary.json is saved. Default: keep.
//                            Traces are always kept when the analysis fails or is skipped.

const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { parseJunitFile } = require('./lib/parse-junit');
const { diagnoseExecution } = require('./lib/execution');
const { traceRetentionMode, removeAnalysedTraces } = require('./lib/trace-retention');

const ANALYZER_CLI = path.join(__dirname, 'cli.js');
const REPORT_FILES = ['analysis.json', 'analysis.md'];
const STATUS_FILE = 'last-run.json';
const EXECUTION_INPUT = '.execution-input.json';
// File-system timestamps can trail the wall clock slightly; a results file older than this is not ours.
const CLOCK_TOLERANCE_MS = 2000;
// Console output kept in memory for the diagnosis: the start (global setup, config errors) and the end
// (teardown errors, summary). Never written to disk as a whole.
const OUTPUT_HEAD_BYTES = 256 * 1024;
const OUTPUT_TAIL_BYTES = 768 * 1024;

function playwrightCli(cwd) {
  for (const paths of [[cwd], [__dirname]]) {
    try {
      return require.resolve('@playwright/test/cli', { paths });
    } catch {
      // try the next location
    }
  }
  throw new Error('@playwright/test is not installed; run "npm ci" first');
}

function analysisDisabled(env) {
  const value = String(env.SKIP_FAILURE_ANALYSIS || '').trim().toLowerCase();
  return value !== '' && !['0', 'false', 'no'].includes(value);
}

function statOrNull(file) {
  try {
    return fs.statSync(file);
  } catch {
    return null;
  }
}

/**
 * Decides whether resultsFile was written by the run that started at startedAt.
 * before is the file's fs.Stats from just before the run, or null if it didn't exist.
 * Returns { ok, status: ok|missing|stale|empty|invalid, reason, summary }.
 */
function checkResults(resultsFile, { startedAt, before }) {
  const name = path.basename(resultsFile);
  const after = statOrNull(resultsFile);
  if (!after) return { ok: false, status: 'missing', reason: `${name} was not created by this run` };
  const unchanged = before && after.mtimeMs === before.mtimeMs && after.size === before.size;
  if (unchanged || after.mtimeMs < startedAt - CLOCK_TOLERANCE_MS) {
    return { ok: false, status: 'stale', reason: `${name} is from an earlier run (last written ${after.mtime.toISOString()}); it was not used` };
  }
  if (after.size === 0) return { ok: false, status: 'empty', reason: `${name} is empty` };
  try {
    const { summary } = parseJunitFile(resultsFile);
    return { ok: true, status: 'ok', reason: null, summary };
  } catch (err) {
    return { ok: false, status: 'invalid', reason: `${name} is not a readable JUnit report (${err.message})` };
  }
}

/** Playwright's exit code; a run ended by a signal counts as failed (128 + signal number where known). */
function exitCodeOf(result) {
  if (result.error) return 1;
  if (typeof result.status === 'number') return result.status;
  const signals = { SIGINT: 2, SIGTERM: 15, SIGKILL: 9 };
  return result.signal in signals ? 128 + signals[result.signal] : 1;
}

/** Keeps the first and last part of a long output. */
class OutputCapture {
  constructor() {
    this.head = [];
    this.headBytes = 0;
    this.tail = [];
    this.tailBytes = 0;
    this.dropped = false;
  }

  add(chunk) {
    if (this.headBytes < OUTPUT_HEAD_BYTES) {
      this.head.push(chunk);
      this.headBytes += chunk.length;
      return;
    }
    this.tail.push(chunk);
    this.tailBytes += chunk.length;
    while (this.tailBytes > OUTPUT_TAIL_BYTES && this.tail.length > 1) {
      this.tailBytes -= this.tail.shift().length;
      this.dropped = true;
    }
  }

  text() {
    const head = Buffer.concat(this.head).toString('utf8');
    const tail = Buffer.concat(this.tail).toString('utf8');
    return this.dropped ? `${head}\n[...]\n${tail}` : head + tail;
  }
}

/**
 * Runs `playwright test`, showing its output as it comes and keeping a copy. When this terminal is
 * interactive, Playwright is told so (it can't detect a terminal through a pipe), so its colours and
 * progress lines look exactly as with `npx playwright test`.
 */
function runPlaywright(argv, { cwd, env }) {
  const childEnv = { ...env };
  if (process.stdout.isTTY) {
    if (childEnv.FORCE_COLOR === undefined && childEnv.DEBUG_COLORS === undefined) childEnv.FORCE_COLOR = '1';
    if (childEnv.PLAYWRIGHT_FORCE_TTY === undefined) {
      childEnv.PLAYWRIGHT_FORCE_TTY = process.stdout.columns ? `${process.stdout.columns}x${process.stdout.rows || 40}` : '1';
    }
  }
  return new Promise((resolve) => {
    const capture = new OutputCapture();
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      resolve({ ...result, output: capture.text() });
    };
    let child;
    try {
      child = spawn(process.execPath, [playwrightCli(cwd), 'test', ...argv], { cwd, env: childEnv, stdio: ['inherit', 'pipe', 'pipe'] });
    } catch (error) {
      finish({ error, status: null, signal: null });
      return;
    }
    child.stdout.on('data', (chunk) => {
      process.stdout.write(chunk);
      capture.add(chunk);
    });
    child.stderr.on('data', (chunk) => {
      process.stderr.write(chunk);
      capture.add(chunk);
    });
    child.on('error', (error) => finish({ error, status: null, signal: null }));
    child.on('close', (status, signal) => finish({ status, signal }));
  });
}

function countsOf(summary) {
  const parts = [`${summary.tests} test(s)`, `${summary.passed} passed`, `${summary.failed} failed`];
  if (summary.flaky) parts.push(`${summary.flaky} flaky`);
  parts.push(`${summary.skipped} skipped or not run`);
  return parts.join(', ');
}

function writeStatus(outDir, status) {
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, STATUS_FILE), JSON.stringify(status, null, 2) + '\n');
}

/** Removes the previous run's reports so they can't be mistaken for this run's. */
function removeStaleReports(outDir) {
  for (const name of REPORT_FILES) fs.rmSync(path.join(outDir, name), { force: true });
}

function banner(stream, lines) {
  const rule = '='.repeat(72);
  stream.write(`\n${rule}\n${lines.join('\n')}\n${rule}\n`);
}

async function main(argv = process.argv.slice(2), env = process.env) {
  const cwd = process.cwd();
  const resultsFile = path.resolve(cwd, env.TEST_LOCAL_RESULTS || 'results.xml');
  const outDir = path.resolve(cwd, env.TEST_LOCAL_OUT || 'ai-analysis');

  const before = statOrNull(resultsFile);
  const startedAt = Date.now();

  // Ctrl+C reaches Playwright too; it stops the run and writes its reports. Keep this process alive
  // meanwhile so that the analysis can still run and Playwright's exit code is still returned.
  const ignoreInterrupt = () => {};
  process.on('SIGINT', ignoreInterrupt);
  const run = await runPlaywright(argv, { cwd, env });
  process.removeListener('SIGINT', ignoreInterrupt);

  const playwrightExitCode = exitCodeOf(run);
  if (run.error) console.error(`Could not start Playwright: ${run.error.message}`);
  if (analysisDisabled(env)) {
    console.log(`\nFailure analysis not run (SKIP_FAILURE_ANALYSIS is set). Playwright exit code: ${playwrightExitCode}`);
    return playwrightExitCode;
  }
  const status = {
    playwrightExitCode,
    playwrightArgs: argv,
    env: env.ENV || 'qa (default)',
    startedAt: new Date(startedAt).toISOString(),
    finishedAt: new Date().toISOString(),
    resultsFile: path.relative(cwd, resultsFile) || resultsFile,
  };

  try {
    analyseRun({ cwd, env, argv, run, resultsFile, outDir, startedAt, before, status });
  } catch (err) {
    banner(process.stderr, [
      `Failure analysis FAILED: ${err.message}`,
      `  The test results are unaffected. Playwright exit code: ${playwrightExitCode}`,
    ]);
  }
  return playwrightExitCode;
}

/** Everything after Playwright ends. Never decides the exit code. */
function analyseRun({ cwd, env, argv, run, resultsFile, outDir, startedAt, before, status }) {
  const { playwrightExitCode } = status;
  const junit = checkResults(resultsFile, { startedAt, before });
  const execution = diagnoseExecution({
    exitCode: playwrightExitCode,
    signal: run.signal || null,
    startError: run.error ? run.error.message : null,
    output: run.output,
    junit,
    cwd,
    env,
    args: argv,
  });
  const testMode = junit.ok && junit.summary.tests > 0;
  const retention = traceRetentionMode(env);

  fs.mkdirSync(outDir, { recursive: true });
  const executionInput = path.join(outDir, EXECUTION_INPUT);
  fs.writeFileSync(executionInput, JSON.stringify(execution));

  console.log(`\nPlaywright finished with exit code ${playwrightExitCode}. Running failure analysis...`);
  const analyzerArgs = [ANALYZER_CLI, '--execution', executionInput, '--out', outDir, '--strict'];
  if (testMode) analyzerArgs.push('--results', resultsFile);
  else analyzerArgs.push('--execution-only');
  if (testMode && retention.mode === 'remove-after-analysis') analyzerArgs.push('--write-trace-summaries');
  let analysis;
  try {
    analysis = spawnSync(process.execPath, analyzerArgs, { cwd, env, stdio: 'inherit' });
  } finally {
    fs.rmSync(executionInput, { force: true });
  }
  const analyzerExitCode = exitCodeOf(analysis);
  const executionStatus = { category: execution.category, stage: execution.stage, location: execution.location, junit: execution.junit.status };

  if (analyzerExitCode !== 0) {
    removeStaleReports(outDir);
    writeStatus(outDir, { ...status, execution: executionStatus, analysis: 'failed', analyzerExitCode, traceRetention: { mode: retention.mode, removed: 0, note: 'the analysis failed: every trace was kept' } });
    banner(process.stderr, [
      `Failure analysis FAILED (analyzer exit code ${analyzerExitCode}); see the message above.`,
      '  No reports were produced for this run. The test results themselves are unaffected:',
      `  results.xml and playwright-report/ are in place. Playwright exit code: ${playwrightExitCode}`,
    ]);
    return;
  }

  const mode = testMode ? 'tests' : 'execution-only';
  // Only now, after a successful analysis, may raw traces be removed (KEEP_TRACES=0).
  let traceRetention = { mode: retention.mode, removed: 0, note: retention.note };
  if (retention.mode === 'remove-after-analysis' && testMode) {
    const reportDir = path.resolve(cwd, env.PLAYWRIGHT_HTML_OUTPUT_DIR || env.PLAYWRIGHT_HTML_REPORT || 'playwright-report');
    const r = removeAnalysedTraces({ analysisFile: path.join(outDir, 'analysis.json'), artifactsRoot: path.dirname(resultsFile), reportDir });
    traceRetention = { mode: retention.mode, removed: r.removed.length, removedTraces: r.removed, reportCopiesRemoved: r.reportCopiesRemoved, kept: r.kept, note: retention.note };
  }
  writeStatus(outDir, { ...status, execution: executionStatus, analysis: 'completed', mode, reports: REPORT_FILES, traceRetention });
  const outRel = path.relative(cwd, outDir) || '.';
  const headline = execution.category === 'PASSED' || execution.category === 'TESTS_FAILED'
    ? `Playwright exit code ${playwrightExitCode}${playwrightExitCode === 0 ? '' : ' (FAILED)'}: ${countsOf(junit.summary || { tests: 0, passed: 0, failed: 0, flaky: 0, skipped: 0 })}`
    : `Playwright exit code ${playwrightExitCode} (FAILED): ${execution.label}${execution.stage !== 'unknown' ? ` during ${execution.stageLabel.toLowerCase()}` : ''}`;
  const lines = [headline];
  if (execution.location) lines.push(`  at ${execution.location.file}:${execution.location.line}`);
  if (execution.error && !testMode) lines.push(`  ${execution.error}`);
  if (execution.testsExecuted === false && execution.failed) lines.push('  No test ran, so no test was classified.');
  if (!junit.ok) lines.push(`  JUnit report: ${junit.reason}.`);
  if (testMode && execution.category !== 'PASSED' && execution.category !== 'TESTS_FAILED') lines.push(`  Also: ${execution.label} (${countsOf(junit.summary)}).`);
  lines.push(`Failure analysis: ${path.join(outRel, 'analysis.md')} (and analysis.json)`);
  if (traceRetention.mode === 'remove-after-analysis' && testMode) {
    lines.push(`Traces (KEEP_TRACES=0): ${traceRetention.removed} removed after analysis, redacted summaries kept${traceRetention.kept.length ? `; ${traceRetention.kept.length} kept (see last-run.json)` : ''}`);
  }
  banner(process.stdout, lines);
}

if (require.main === module) {
  main().then(
    (code) => {
      process.exitCode = code;
    },
    (err) => {
      console.error(`test:local could not run: ${err.message}`);
      process.exitCode = 1;
    },
  );
}

module.exports = { analysisDisabled, checkResults, exitCodeOf, main };
