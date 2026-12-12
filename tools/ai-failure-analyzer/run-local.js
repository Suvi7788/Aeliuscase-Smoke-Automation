#!/usr/bin/env node
'use strict';

// Runs Playwright, then the failure analysis. Used by the npm test scripts:
//   npm test | npm run test:qa | test:uat | test:reg | test:local  [-- <playwright test arguments>]
// test:qa, test:uat and test:reg set ENV with cross-env first, exactly as before; this script passes ENV
// and every other variable on to Playwright untouched.
//
// 1. Runs `playwright test` exactly as `npx playwright test` would, with every argument passed through
//    and the console output unchanged.
// 2. When it ends, pass or fail, checks that this run wrote a new, readable results.xml.
// 3. If it did, runs the failure analyzer (ai-analysis/analysis.json and analysis.md).
// 4. Exits with Playwright's own exit code. The analysis never changes it: a failed analysis is reported
//    but doesn't fail a green run, and a successful analysis can't hide failed tests.
//
// Optional environment variables:
//   SKIP_FAILURE_ANALYSIS=1  run Playwright only: no analysis, reports and last-run.json left as they are
//   TEST_LOCAL_RESULTS       results file Playwright writes      (default: results.xml in the current folder)
//   TEST_LOCAL_OUT           report folder                       (default: ai-analysis in the current folder)

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { parseJunitFile } = require('./lib/parse-junit');

const ANALYZER_CLI = path.join(__dirname, 'cli.js');
const REPORT_FILES = ['analysis.json', 'analysis.md'];
const STATUS_FILE = 'last-run.json';
// File-system timestamps can trail the wall clock slightly; a results file older than this is not ours.
const CLOCK_TOLERANCE_MS = 2000;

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
 * Returns { ok: true, summary } or { ok: false, reason }.
 */
function checkResults(resultsFile, { startedAt, before }) {
  const after = statOrNull(resultsFile);
  if (!after) return { ok: false, reason: `${resultsFile} was not created by this run` };
  const unchanged = before && after.mtimeMs === before.mtimeMs && after.size === before.size;
  if (unchanged || after.mtimeMs < startedAt - CLOCK_TOLERANCE_MS) {
    return { ok: false, reason: `${resultsFile} is from an earlier run (last written ${after.mtime.toISOString()})` };
  }
  if (after.size === 0) return { ok: false, reason: `${resultsFile} is empty` };
  try {
    const { summary } = parseJunitFile(resultsFile);
    return { ok: true, summary };
  } catch (err) {
    return { ok: false, reason: `${resultsFile} is not a readable JUnit report (${err.message})` };
  }
}

/** Playwright's exit code; a run ended by a signal counts as failed (128 + signal number where known). */
function exitCodeOf(result) {
  if (result.error) return 1;
  if (typeof result.status === 'number') return result.status;
  const signals = { SIGINT: 2, SIGTERM: 15, SIGKILL: 9 };
  return result.signal in signals ? 128 + signals[result.signal] : 1;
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

function main(argv = process.argv.slice(2), env = process.env) {
  const cwd = process.cwd();
  const resultsFile = path.resolve(cwd, env.TEST_LOCAL_RESULTS || 'results.xml');
  const outDir = path.resolve(cwd, env.TEST_LOCAL_OUT || 'ai-analysis');

  const before = statOrNull(resultsFile);
  const startedAt = Date.now();

  // Ctrl+C reaches Playwright too; it stops the run and writes its reports. Keep this process alive
  // meanwhile so that the analysis can still run and Playwright's exit code is still returned.
  const ignoreInterrupt = () => {};
  process.on('SIGINT', ignoreInterrupt);
  const run = spawnSync(process.execPath, [playwrightCli(cwd), 'test', ...argv], { cwd, env, stdio: 'inherit' });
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
    analyseRun({ cwd, env, resultsFile, outDir, startedAt, before, status });
  } catch (err) {
    banner(process.stderr, [
      `Failure analysis FAILED: ${err.message}`,
      `  The test results are unaffected. Playwright exit code: ${playwrightExitCode}`,
    ]);
  }
  return playwrightExitCode;
}

/** Everything after Playwright ends. Never decides the exit code. */
function analyseRun({ cwd, env, resultsFile, outDir, startedAt, before, status }) {
  const { playwrightExitCode } = status;
  const check = checkResults(resultsFile, { startedAt, before });
  if (!check.ok) {
    removeStaleReports(outDir);
    writeStatus(outDir, { ...status, analysis: 'skipped', reason: check.reason });
    banner(process.stderr, [
      'Failure analysis SKIPPED',
      `  ${check.reason}.`,
      '  Previous reports were removed so they are not mistaken for this run.',
      `  Playwright exit code: ${playwrightExitCode}`,
    ]);
    return;
  }

  console.log(`\nPlaywright finished with exit code ${playwrightExitCode}. Running failure analysis...`);
  const analysis = spawnSync(
    process.execPath,
    [ANALYZER_CLI, '--results', resultsFile, '--out', outDir, '--strict'],
    { cwd, env, stdio: 'inherit' },
  );
  const analyzerExitCode = exitCodeOf(analysis);

  if (analyzerExitCode !== 0) {
    removeStaleReports(outDir);
    writeStatus(outDir, { ...status, analysis: 'failed', analyzerExitCode });
    banner(process.stderr, [
      `Failure analysis FAILED (analyzer exit code ${analyzerExitCode}); see the message above.`,
      '  No reports were produced for this run. The test results themselves are unaffected:',
      `  results.xml and playwright-report/ are in place. Playwright exit code: ${playwrightExitCode}`,
    ]);
    return;
  }

  writeStatus(outDir, { ...status, analysis: 'completed', reports: REPORT_FILES });
  const outRel = path.relative(cwd, outDir) || '.';
  banner(process.stdout, [
    `Playwright exit code ${playwrightExitCode}${playwrightExitCode === 0 ? '' : ' (FAILED)'}: ${countsOf(check.summary)}`,
    `Failure analysis: ${path.join(outRel, 'analysis.md')} (and analysis.json)`,
  ]);
}

if (require.main === module) {
  let code;
  try {
    code = main();
  } catch (err) {
    console.error(`test:local could not run: ${err.message}`);
    code = 1;
  }
  process.exitCode = code;
}

module.exports = { analysisDisabled, checkResults, exitCodeOf, main };
