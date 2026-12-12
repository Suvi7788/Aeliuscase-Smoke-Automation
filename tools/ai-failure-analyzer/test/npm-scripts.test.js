'use strict';

// Runs the repository's real npm test scripts (npm test, test:qa, test:uat, test:reg, test:local), copied
// verbatim from package.json, through npm itself, against the isolated fixture project in
// fixtures/local-run. This checks what the user types: npm's argument quoting, cross-env's ENV, the
// runner, Playwright and the analysis. No AeliusCase test, application or credential is involved.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { tempDir } = require('./helpers');

const REPO = path.join(__dirname, '..', '..', '..');
const FIXTURE_PROJECT = path.join(__dirname, 'fixtures', 'local-run');
const SCRIPTS = ['test', 'test:qa', 'test:uat', 'test:reg', 'test:local'];

function npmCli() {
  const candidates = [
    process.env.npm_execpath,
    path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    path.join(path.dirname(process.execPath), '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  ];
  const found = candidates.find((p) => p && /npm-cli\.js$/.test(p) && fs.existsSync(p));
  if (!found) throw new Error('npm-cli.js not found');
  return found;
}

const LINKS = ['node_modules', 'tools'];
const projects = [];

/** A temporary project: the fixture tests, the real npm scripts, and links to the real tools and node_modules. */
function project() {
  const dir = tempDir('npm-scripts-');
  fs.cpSync(FIXTURE_PROJECT, dir, { recursive: true });
  const real = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8')).scripts;
  const scripts = Object.fromEntries(SCRIPTS.map((name) => [name, real[name]]));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'fixture', private: true, scripts }, null, 2));
  for (const name of LINKS) fs.symlinkSync(path.join(REPO, name), path.join(dir, name), 'junction');
  projects.push(dir);
  return dir;
}

test.after(() => {
  for (const dir of projects) {
    // Remove the links themselves first (never what they point to), then the temporary folder.
    for (const name of LINKS) {
      const link = path.join(dir, name);
      if (fs.lstatSync(link, { throwIfNoEntry: false })?.isSymbolicLink()) fs.unlinkSync(link);
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

/** npm run <script> -- <args>, the way it's typed in a terminal. */
function npmRun(dir, script, args, extraEnv = {}) {
  const env = { ...process.env, ...extraEnv };
  for (const name of ['CI', 'ENV', 'AI_PROVIDER', 'SKIP_FAILURE_ANALYSIS', 'TEST_LOCAL_RESULTS', 'TEST_LOCAL_OUT', 'TEST_USERNAME', 'TEST_PASSWORD', 'DEBUG', 'FIXTURE_REPORT', 'FIXTURE_GLOBAL_SETUP', 'FIXTURE_GLOBAL_TEARDOWN', 'FIXTURE_CONFIG_ERROR', 'NODE_PATH']) {
    if (!(name in extraEnv)) delete env[name];
  }
  const run = spawnSync(process.execPath, [npmCli(), 'run', script, '--', ...args], {
    cwd: dir, env, encoding: 'utf8', timeout: 180000,
  });
  return { code: run.status, out: `${run.stdout}\n${run.stderr}` };
}

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const statusOf = (dir) => readJson(path.join(dir, 'ai-analysis', 'last-run.json'));
const analysisOf = (dir) => readJson(path.join(dir, 'ai-analysis', 'analysis.json'));
const envSeenByPlaywright = (dir) => (fs.readFileSync(path.join(dir, 'results.xml'), 'utf8').match(/FIXTURE_ENV=(\S+)/) || [])[1];
const analysisRuns = (out) => (out.match(/Running failure analysis/g) || []).length;

test('package.json: the existing test scripts keep their ENV and run Playwright through the runner, with no npm recursion', () => {
  const { scripts } = readJson(path.join(REPO, 'package.json'));
  const runner = 'node tools/ai-failure-analyzer/run-local.js';
  assert.equal(scripts.test, runner);
  assert.equal(scripts['test:local'], runner);
  assert.equal(scripts['test:qa'], `cross-env ENV=qa ${runner}`);
  assert.equal(scripts['test:uat'], `cross-env ENV=uat ${runner}`);
  assert.equal(scripts['test:reg'], `cross-env ENV=reg ${runner}`);
  for (const name of SCRIPTS) assert.doesNotMatch(scripts[name], /\bnpm\b/, `${name} must not call npm`);
});

test('test:uat -- --workers=1 --headed --grep: ENV=uat, arguments unchanged, analysis after a pass, exit 0', () => {
  const dir = project();
  const args = ['--workers=1', '--headed', '--grep', '@fixture-env'];
  const { code, out } = npmRun(dir, 'test:uat', args);
  assert.equal(code, 0, out);
  assert.equal(envSeenByPlaywright(dir), 'uat');
  assert.deepEqual(statusOf(dir).playwrightArgs, args);
  assert.equal(statusOf(dir).env, 'uat');
  assert.equal(statusOf(dir).analysis, 'completed');
  assert.equal(analysisOf(dir).run.tests, 1);
  assert.equal(analysisRuns(out), 1);
});

test('test:qa: ENV=qa, analysis after a failure, exit 1', () => {
  const dir = project();
  const { code, out } = npmRun(dir, 'test:qa', ['--grep', '@fixture-env|@fixture-fail']);
  assert.equal(code, 1, out);
  assert.equal(envSeenByPlaywright(dir), 'qa');
  assert.equal(statusOf(dir).analysis, 'completed');
  assert.equal(analysisOf(dir).totals.failures, 1);
  assert.equal(analysisOf(dir).run.tests, 2, 'the | in --grep reached Playwright as part of the pattern');
});

test('test:reg: ENV=reg, passing and failing runs keep their exit codes', () => {
  const dir = project();
  const pass = npmRun(dir, 'test:reg', ['--grep', '@fixture-env']);
  assert.equal(pass.code, 0, pass.out);
  assert.equal(envSeenByPlaywright(dir), 'reg');
  const fail = npmRun(dir, 'test:reg', ['--grep', '@fixture-fail']);
  assert.equal(fail.code, 1, fail.out);
  assert.equal(statusOf(dir).env, 'reg');
  assert.equal(analysisOf(dir).totals.failures, 1, 'reports regenerated for the second run');
});

test('npm test: ENV left unset as before (playwright.config.js defaults to qa), analysis runs', () => {
  const dir = project();
  const { code, out } = npmRun(dir, 'test', ['--grep', '@fixture-env']);
  assert.equal(code, 0, out);
  assert.equal(envSeenByPlaywright(dir), '(unset)');
  assert.equal(statusOf(dir).env, 'qa (default)');
  assert.equal(statusOf(dir).analysis, 'completed');
});

test('test:local still works', () => {
  const dir = project();
  const { code, out } = npmRun(dir, 'test:local', ['--grep', '@fixture-fail']);
  assert.equal(code, 1, out);
  assert.equal(statusOf(dir).analysis, 'completed');
});

test('a --grep pattern with spaces is passed as one argument', () => {
  const dir = project();
  const { code, out } = npmRun(dir, 'test:uat', ['--grep', 'shows the expected case status']);
  assert.equal(code, 1, out);
  assert.deepEqual(statusOf(dir).playwrightArgs, ['--grep', 'shows the expected case status']);
  assert.equal(analysisOf(dir).run.tests, 1);
});

test('SKIP_FAILURE_ANALYSIS=1 runs Playwright only and keeps its exit code', () => {
  const dir = project();
  const { code, out } = npmRun(dir, 'test:uat', ['--grep', '@fixture-fail'], { SKIP_FAILURE_ANALYSIS: '1' });
  assert.equal(code, 1, out);
  assert.match(out, /Failure analysis not run \(SKIP_FAILURE_ANALYSIS is set\)/);
  assert.equal(analysisRuns(out), 0);
  assert.equal(fs.existsSync(path.join(dir, 'ai-analysis')), false);
  assert.equal(fs.existsSync(path.join(dir, 'results.xml')), true, 'Playwright still wrote its results');
});

test('npm run test:uat -- --workers=10 --headed --grep "TeamChat" with a failing global setup: SETUP_FAILURE report, exit 1', () => {
  const dir = project();
  const args = ['--workers=10', '--headed', '--grep', 'TeamChat'];
  const { code, out } = npmRun(dir, 'test:uat', args, { FIXTURE_GLOBAL_SETUP: 'missing-credentials' });
  assert.equal(code, 1, out);
  const analysis = analysisOf(dir);
  assert.equal(analysis.mode, 'execution-only');
  assert.equal(analysis.execution.category, 'SETUP_FAILURE');
  assert.equal(analysis.execution.environment.ENV, 'uat');
  assert.deepEqual(analysis.execution.playwrightArgs, args);
  assert.equal(analysis.execution.testsExecuted, false);
  assert.match(out, /Global setup failure during global setup/);
});
