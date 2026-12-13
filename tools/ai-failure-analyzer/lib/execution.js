'use strict';

// Execution-level diagnosis: what happened to the Playwright run as a whole.
//
// Some failures happen outside any test: global setup (the login), global teardown, loading the config
// or a spec file, a --grep that matches nothing, a crash. Playwright prints these to the console only.
// The JUnit report has no place for them: after a global setup failure it holds zero tests and no error.
// This module reads the run's console output, exit code and JUnit status and says which stage failed.
// It never classifies tests that didn't run.

const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');
const { redact, secretValuesFromEnv } = require('./redact');
const { stripAnsi } = require('./parse-junit');

const EXECUTION = Object.freeze({
  PASSED: 'PASSED', // exit code 0
  TESTS_FAILED: 'TESTS_FAILED', // tests ran and some failed; the per-test analysis covers them
  SETUP_FAILURE: 'SETUP_FAILURE', // global setup threw (for example the login), so no test ran
  TEARDOWN_FAILURE: 'TEARDOWN_FAILURE', // global teardown threw after the tests
  CONFIGURATION_ERROR: 'CONFIGURATION_ERROR', // playwright.config could not be loaded
  TEST_LOADING_ERROR: 'TEST_LOADING_ERROR', // a spec file could not be loaded
  NO_TESTS_RUN: 'NO_TESTS_RUN', // no test matched the filters
  EXECUTION_ERROR: 'EXECUTION_ERROR', // an error outside any test, stage not recognised
  INTERRUPTED: 'INTERRUPTED', // stopped by Ctrl+C or a signal
  EXECUTION_CRASH: 'EXECUTION_CRASH', // Playwright stopped with a failure code and no readable error
});

const LABELS = Object.freeze({
  PASSED: 'Run passed',
  TESTS_FAILED: 'Tests failed',
  SETUP_FAILURE: 'Global setup failure',
  TEARDOWN_FAILURE: 'Global teardown failure',
  CONFIGURATION_ERROR: 'Configuration error',
  TEST_LOADING_ERROR: 'Test file could not be loaded',
  NO_TESTS_RUN: 'No tests ran',
  EXECUTION_ERROR: 'Error outside any test',
  INTERRUPTED: 'Run interrupted',
  EXECUTION_CRASH: 'Playwright stopped unexpectedly',
});

const STAGE_LABELS = Object.freeze({
  'global-setup': 'Global setup',
  'global-teardown': 'Global teardown',
  configuration: 'Loading the Playwright configuration',
  'test-loading': 'Loading test files',
  'test-discovery': 'Selecting tests',
  tests: 'Running tests',
  unknown: 'Unknown',
});

const MAX_ERRORS = 5;
const MAX_ERROR_LINES = 60;
const MAX_TAIL_LINES = 40;

// Errors outside tests start at column 0 ("Error: ...", "TimeoutError: ..."); errors inside tests are
// indented under the test's title.
const ERROR_START = /^(?:[A-Z][A-Za-z]*Error|Error)(?: \[[^\]]+\])?: /;
const BLOCK_END = /^\s+\d+ (?:passed|failed|flaky|skipped|did not run|interrupted)\b|^\s+\d+ errors? (?:was|were) not a part of any test|^Running \d+ tests? using|^\s+\d+\) /;
const LOCATION_LINE = /^\s+at ([^\s(][^():]*?):(\d+)\s*$/;
const STACK_FRAME = /^\s+at (?:(.+?) \()?((?:[A-Za-z]:)?[^():]+):(\d+):(\d+)\)?\s*$/;

/** Plain text: no colours or cursor movement, Windows line endings normalised. */
function plainText(output) {
  return stripAnsi(output).replace(/\r\n?/g, '\n');
}

/** Blocks of Playwright console output that describe errors outside any test. */
function extractGlobalErrors(output) {
  const lines = plainText(output).split('\n');
  const blocks = [];
  for (let i = 0; i < lines.length && blocks.length < MAX_ERRORS; i += 1) {
    if (!ERROR_START.test(lines[i])) continue;
    const block = [lines[i]];
    let j = i + 1;
    for (; j < lines.length && block.length < MAX_ERROR_LINES; j += 1) {
      if (ERROR_START.test(lines[j]) || BLOCK_END.test(lines[j])) break;
      block.push(lines[j]);
    }
    blocks.push(block.join('\n').trimEnd());
    i = j - 1;
  }
  return blocks;
}

function posix(p) {
  return p.replace(/\\/g, '/');
}

/** Path relative to the project, with forward slashes; outside the project, the user's home is hidden. */
function displayPath(file, cwd) {
  const abs = path.isAbsolute(file) ? file : path.resolve(cwd, file);
  const rel = path.relative(cwd, abs);
  if (!rel.startsWith('..') && !path.isAbsolute(rel)) return posix(rel);
  return posix(abs).replace(/^([A-Za-z]:)?\/(?:Users|home)\/[^/]+/i, '~');
}

/** Removes absolute project and home paths from free text. */
function scrubPaths(text, cwd) {
  let out = String(text);
  for (const root of new Set([cwd, posix(cwd)])) out = out.split(root + path.sep).join('').split(root + '/').join('').split(root).join('.');
  return out.replace(/([A-Za-z]:)?[\\/](?:Users|home)[\\/][^\\/\s:]+/gi, '~');
}

/**
 * Where the error happened, preferring (1) a stack frame inside the project, (2) Playwright's own
 * location line, which it prints relative to testDir, (3) any other frame outside node_modules and Node.
 */
function locate(block, cwd, testDir) {
  const lines = block.split('\n');
  const frames = [];
  for (const line of lines) {
    const m = line.match(STACK_FRAME);
    if (!m || /node_modules|node:internal|^node:/.test(m[2])) continue;
    frames.push({ abs: path.resolve(cwd, m[2]), line: Number(m[3]), column: Number(m[4]), fn: m[1] || null });
  }
  const inProject = frames.find((f) => !path.relative(cwd, f.abs).startsWith('..'));
  if (inProject) return { file: displayPath(inProject.abs, cwd), line: inProject.line, column: inProject.column, fn: inProject.fn };
  for (const line of lines) {
    const m = line.match(LOCATION_LINE);
    if (!m) continue;
    const candidates = [path.resolve(cwd, testDir, m[1]), path.resolve(cwd, m[1])];
    const found = candidates.find((c) => fs.existsSync(c)) || candidates[0];
    return { file: displayPath(found, cwd), line: Number(m[2]), column: null, fn: frames[0]?.fn || null };
  }
  if (frames.length) return { file: displayPath(frames[0].abs, cwd), line: frames[0].line, column: frames[0].column, fn: frames[0].fn };
  const syntax = lines[0].match(/: ((?:[A-Za-z]:)?[^:]+\.[cm]?[jt]sx?): .*\((\d+):(\d+)\)\s*$/);
  if (syntax) return { file: displayPath(syntax[1], cwd), line: Number(syntax[2]), column: Number(syntax[3]), fn: null };
  return null;
}

/** globalSetup / globalTeardown paths from playwright.config.*, when written as plain strings. */
function readConfigHooks(cwd) {
  const config = ['playwright.config.js', 'playwright.config.ts', 'playwright.config.mjs', 'playwright.config.cjs']
    .map((name) => path.join(cwd, name)).find((p) => fs.existsSync(p));
  const hooks = { configFile: config ? path.basename(config) : null, testDir: 'tests', globalSetup: null, globalTeardown: null };
  if (!config) return hooks;
  const text = fs.readFileSync(config, 'utf8');
  const read = (key) => (text.match(new RegExp(`${key}\\s*:\\s*['"\`]([^'"\`]+)['"\`]`)) || [])[1] || null;
  hooks.testDir = (read('testDir') || 'tests').replace(/^\.\//, '');
  for (const key of ['globalSetup', 'globalTeardown']) {
    const value = read(key);
    if (value) hooks[key] = posix(path.relative(cwd, path.resolve(cwd, value)));
  }
  return hooks;
}

function stageOf(block, where, hooks) {
  const headline = block.split('\n')[0];
  if (/^Error: No tests found/.test(headline)) return 'test-discovery';
  const file = where?.file || '';
  const same = (hook) => hook && file.replace(/\.[cm]?[jt]s$/, '') === hook.replace(/\.[cm]?[jt]s$/, '');
  if (same(hooks.globalSetup) || where?.fn === 'globalSetup' || /global[-_.]?setup/i.test(file)) return 'global-setup';
  if (same(hooks.globalTeardown) || where?.fn === 'globalTeardown' || /global[-_.]?teardown|(^|\/)teardown\./i.test(file)) return 'global-teardown';
  if (/(^|\/)playwright\.config\.[cm]?[jt]s$/.test(file) || /playwright\.config\.[cm]?[jt]s/.test(block.split('\n').slice(0, 3).join('\n'))) return 'configuration';
  if (/\.(spec|test)\.[cm]?[jt]sx?$/.test(file)) return 'test-loading';
  return 'unknown';
}

/** What kind of global setup failure this looks like, from the error text and its code frame. */
function setupFailureKind(block) {
  if (/Missing (?:TEST_USERNAME|TEST_PASSWORD|BASE_URL)|Missing BASE_URL/.test(block)) return 'missing-configuration';
  if (/waitForURL|waitForNavigation/.test(block) && /Timeout/.test(block)) return 'login-did-not-reach-page';
  if (/net::ERR_|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|getaddrinfo/.test(block)) return 'site-unreachable';
  if (/login|sign.?in|password/i.test(block)) return 'login-failed';
  return 'other';
}

/** Facts read from the error text: timeout, expected URL pattern, missing variables. */
function errorDetails(block) {
  const details = {};
  const timeout = block.match(/Timeout (\d+)ms exceeded/);
  if (timeout) details.timeoutMs = Number(timeout[1]);
  const call = block.match(/\b((?:page|frame|locator)\.\w+)(?:: | \()/);
  if (call) details.call = call[1];
  const url = block.match(/^>?\s*\d+\s*\|.*waitForURL\(([^,)]+)/m);
  if (url) details.expectedUrl = url[1].trim();
  const missing = block.match(/Missing ([A-Z_]+(?: or [A-Z_]+)*)/);
  if (missing) details.missing = missing[1].split(' or ');
  return details;
}

/**
 * TEST_USERNAME and TEST_PASSWORD from .env.<ENV>: Playwright loads them, this process doesn't, and
 * they must be redacted from anything written. Read in memory only; never printed or stored.
 */
function envFileSecrets(cwd, envName) {
  try {
    const parsed = dotenv.parse(fs.readFileSync(path.join(cwd, `.env.${envName}`)));
    return secretValuesFromEnv({ TEST_USERNAME: parsed.TEST_USERNAME, TEST_PASSWORD: parsed.TEST_PASSWORD });
  } catch {
    return [];
  }
}

function recommendations(category, { stage, kind, details, envName, envFile, where, junit, hooks }) {
  const loc = where ? `\`${where.file}:${where.line}\`` : 'the location above';
  switch (category) {
    case EXECUTION.SETUP_FAILURE: {
      const steps = [];
      if (kind === 'missing-configuration') {
        steps.push(`Check that \`${envFile}\` exists in the folder you ran the command from and defines ${(details.missing || ['BASE_URL', 'TEST_USERNAME', 'TEST_PASSWORD']).map((v) => `\`${v}\``).join(', ')}. It is git-ignored, so a fresh checkout or another branch's folder doesn't have it.`);
      } else {
        steps.push(`Open \`BASE_URL\` from \`${envFile}\` in a browser and log in with the same test account. Check that you reach a page matching ${details.expectedUrl ? `\`${details.expectedUrl}\`` : 'the URL global setup waits for'}.`);
        steps.push(`If that login fails: the account's password may have been changed or expired, or the account locked. Update \`${envFile}\` locally (it is never committed).`);
        steps.push('If it works by hand: note what appears after login (an MFA prompt, a password-change or terms page, an error message). Global setup only waits for the dashboard URL.');
        steps.push(`Check that the ${envName.toUpperCase()} site is up and not under maintenance.`);
        steps.push('Check that the login page locators used by global setup still match the login form, in case the page changed.');
      }
      steps.push('To see each step global setup takes, run the same command with `DEBUG=pw:api` (PowerShell: `$env:DEBUG = "pw:api"`). Global setup launches its own browser, headless, so `--headed` does not show it.');
      steps.push(`Error location: ${loc}. Playwright records no screenshot, video or trace for global setup.`);
      return steps;
    }
    case EXECUTION.TEARDOWN_FAILURE:
      return [
        `The tests ran first (see the test results), then global teardown failed at ${loc}.`,
        'Teardown usually deletes or resets test data; check whether that clean-up still needs doing by hand before the next run.',
      ];
    case EXECUTION.CONFIGURATION_ERROR:
      return [
        `Playwright could not load \`${hooks.configFile || 'playwright.config.js'}\`: see the error at ${loc}.`,
        'If it is "Cannot find module", run `npm ci` and check the require/import path.',
      ];
    case EXECUTION.TEST_LOADING_ERROR:
      return [`A test file could not be loaded (syntax or import error) at ${loc}. Playwright runs no test when a file fails to load.`];
    case EXECUTION.NO_TESTS_RUN:
      return [
        'No test matched the file filter or --grep pattern. --grep matches test titles and tags exactly: "TeamChat" does not match "Team Chat".',
        'Add `--list` to the same command to see which tests it selects without running them.',
        'Check that the branch you are on contains those tests.',
      ];
    case EXECUTION.INTERRUPTED:
      return ['The run was stopped (Ctrl+C or a signal). Tests that had finished are in the report; the rest did not run.'];
    case EXECUTION.EXECUTION_CRASH:
      return [
        'Playwright ended with a failure code without printing an error it could attribute. The last lines of its output are below.',
        'Run the same command again; if it repeats, try fewer workers (`--workers=1`) and check memory and disk space.',
      ];
    case EXECUTION.EXECUTION_ERROR:
      return [`An error occurred outside any test at ${loc}; see the error below.`];
    case EXECUTION.TESTS_FAILED:
      return [junit.usable ? 'See the failure analysis of the individual tests below.' : 'Tests failed, but the JUnit report could not be used, so they could not be analysed one by one.'];
    default:
      return [];
  }
}

/**
 * @param {object} p
 *   exitCode, signal       Playwright's exit
 *   startError             message if Playwright could not be started
 *   output                 Playwright's console output (stdout and stderr)
 *   junit                  { status: ok|missing|stale|empty|invalid, reason, summary }
 *   cwd, env, args         where and how it ran
 */
function diagnoseExecution({ exitCode, signal = null, startError = null, output = '', junit, cwd = process.cwd(), env = process.env, args = [] }) {
  const envName = env.ENV || 'qa';
  const envFile = `.env.${envName}`;
  const hooks = readConfigHooks(cwd);
  const secretValues = [...secretValuesFromEnv(env), ...envFileSecrets(cwd, envName)];
  const clean = (text) => redact(scrubPaths(text, cwd), { secretValues }).text;

  const summary = junit.status === 'ok' ? junit.summary : null;
  const executed = summary ? summary.passed + summary.failed + summary.flaky : null;
  const errors = extractGlobalErrors(output).map((block) => {
    const where = locate(block, cwd, hooks.testDir);
    const stage = stageOf(block, where, hooks);
    return { stage, where, block };
  });
  const primary = errors.find((e) => e.stage !== 'unknown') || errors[0] || null;

  let category;
  if (startError) category = EXECUTION.EXECUTION_CRASH;
  else if (signal === 'SIGINT' || signal === 'SIGTERM' || exitCode === 130) category = EXECUTION.INTERRUPTED;
  else if (primary?.stage === 'global-setup') category = EXECUTION.SETUP_FAILURE;
  else if (primary?.stage === 'configuration') category = EXECUTION.CONFIGURATION_ERROR;
  else if (primary?.stage === 'test-loading') category = EXECUTION.TEST_LOADING_ERROR;
  else if (primary?.stage === 'test-discovery') category = EXECUTION.NO_TESTS_RUN;
  else if (primary?.stage === 'global-teardown') category = EXECUTION.TEARDOWN_FAILURE;
  else if (exitCode === 0) category = EXECUTION.PASSED;
  else if (summary && summary.failed > 0) category = EXECUTION.TESTS_FAILED;
  else if (primary) category = EXECUTION.EXECUTION_ERROR;
  else category = EXECUTION.EXECUTION_CRASH;

  const stage = primary?.stage
    || (category === EXECUTION.PASSED || category === EXECUTION.TESTS_FAILED ? 'tests' : 'unknown');
  const kind = category === EXECUTION.SETUP_FAILURE ? setupFailureKind(primary.block) : null;
  const details = primary ? errorDetails(clean(primary.block)) : {};

  const lines = plainText(output).split('\n').filter((l) => l.trim());
  const outputTail = category === EXECUTION.EXECUTION_CRASH && lines.length ? clean(lines.slice(-MAX_TAIL_LINES).join('\n')) : null;

  return {
    category,
    label: LABELS[category],
    failed: category !== EXECUTION.PASSED,
    playwrightExitCode: exitCode,
    signal,
    startError: startError ? clean(startError) : null,
    stage,
    stageLabel: STAGE_LABELS[stage],
    setupFailureKind: kind,
    likelyLoginFailure: kind ? kind !== 'other' && kind !== 'missing-configuration' : false,
    location: primary?.where ? { file: primary.where.file, line: primary.where.line, column: primary.where.column } : null,
    error: primary ? clean(primary.block.split('\n')[0]) : null,
    errorDetails: details,
    errorText: primary ? clean(primary.block) : null,
    otherErrors: errors.filter((e) => e !== primary).map((e) => ({ stage: e.stage, location: e.where ? `${e.where.file}:${e.where.line}` : null, error: clean(e.block.split('\n')[0]) })),
    junit: {
      usable: junit.status === 'ok',
      status: junit.status,
      reason: junit.reason ? clean(junit.reason) : null,
      tests: summary ? summary.tests : null,
    },
    testsExecuted: executed === null ? null : executed > 0,
    testCounts: summary ? { total: summary.tests, executed, passed: summary.passed, failed: summary.failed, flaky: summary.flaky, skippedOrNotRun: summary.skipped } : null,
    artifacts: stage === 'tests' || stage === 'global-teardown'
      ? 'Per test, in test-results/ (see each failure)'
      : 'None: Playwright records screenshots, videos and traces only inside tests',
    environment: { ENV: env.ENV || null, envFile, configFile: hooks.configFile, globalSetup: hooks.globalSetup },
    playwrightArgs: args.map((a) => clean(a)),
    outputTail,
    recommendedSteps: recommendations(category, { stage, kind, details, envName, envFile, where: primary?.where, junit: { usable: junit.status === 'ok' }, hooks }),
  };
}

module.exports = { EXECUTION, LABELS, STAGE_LABELS, diagnoseExecution, extractGlobalErrors, readConfigHooks, scrubPaths };
