'use strict';

const fs = require('fs');
const crypto = require('crypto');
const path = require('path');
const { parseJunitFile } = require('./parse-junit');
const { collectArtifacts } = require('./artifacts');
const { evaluateRules } = require('./rules');
const { groupFailures } = require('./cluster');
const { buildEvidence } = require('./evidence');
const { collectSourceEvidence, describeCallPath } = require('./source');
const { groupContext } = require('./group-context');
const { traceEvidence, testDiagnostics, groupCoverage } = require('./trace-evidence');
const { summaryPathFor, traceSummary } = require('./trace');
const { redact, redactDeep } = require('./redact');
const { enforce, classifyFromSignals } = require('./guardrails');
const { CATEGORIES: C, LABELS } = require('./categories');
const { createProvider } = require('../providers');
const { validateResult } = require('../providers/provider');

// 2: adds `mode` ('tests' or 'execution-only') and `execution` (lib/execution.js) when run through run-local.js.
// 3: adds per-group `context`, `diagnosis` and `evidence` (source, network, browser), and per-failure `code`.
// 4: adds per-failure `diagnostics` (trace, network, console availability, HTTP failures, missing evidence),
//    per-group `evidenceCoverage`, top-level `evidenceAvailability` and `traceSummaries`. The trace is read
//    from the first failed attempt that has one, and the group representative is a member with a trace.
const SCHEMA_VERSION = 4;

/**
 * Refuses to hand a provider anything that redaction would still change. buildEvidence()
 * already redacts; this is the second lock on the door, in case evidence is assembled wrongly.
 */
function assertRedacted(request, redactOptions) {
  const { counts } = redactDeep(request, redactOptions);
  const leaked = Object.entries(counts).filter(([, n]) => n > 0);
  if (leaked.length) {
    throw new Error(`refusing to send unredacted evidence to the provider (${leaked.map(([k, n]) => `${k}: ${n}`).join(', ')})`);
  }
}

function readSnapshot(artifacts, root) {
  if (!artifacts.pageSnapshot) return '';
  try {
    return fs.readFileSync(path.join(root, ...artifacts.pageSnapshot.path.split('/')), 'utf8');
  } catch {
    return '';
  }
}

function ciContext(env = process.env) {
  if (!env.BUILD_BUILDID) return null;
  return {
    system: 'azure-devops',
    buildId: env.BUILD_BUILDID,
    buildNumber: env.BUILD_BUILDNUMBER || null,
    pipeline: env.BUILD_DEFINITIONNAME || null,
    branch: env.BUILD_SOURCEBRANCH || null,
    commit: env.BUILD_SOURCEVERSION || null,
  };
}

function sha1Of(file) {
  return crypto.createHash('sha1').update(fs.readFileSync(file)).digest('hex');
}

/**
 * Saves the redacted summary of a trace next to it (trace.summary.json), so the evidence survives when
 * run-local.js removes the raw trace (KEEP_TRACES=0). Returns the entry for result.traceSummaries.
 */
function writeTraceSummary(f, artifactsRoot, redactOptions) {
  const traceRel = f.artifacts.traceEvidence.trace.path;
  const traceAbs = path.join(artifactsRoot, ...traceRel.split('/'));
  const summaryRel = summaryPathFor(traceRel);
  try {
    const sha1 = sha1Of(traceAbs);
    const summary = traceSummary(f.traceEv.raw, f.traceEv.network.expectedRequests, {
      traceFile: path.basename(traceRel),
      sha1,
      bytes: fs.statSync(traceAbs).size,
      redactDeep: (v) => redactDeep(v, redactOptions),
    });
    fs.writeFileSync(path.join(artifactsRoot, ...summaryRel.split('/')), `${JSON.stringify(summary, null, 2)}\n`, 'utf8');
    return { trace: traceRel, summary: summaryRel, traceSha1: sha1, written: true };
  } catch (err) {
    return { trace: traceRel, summary: summaryRel, traceSha1: null, written: false, error: err.code || err.message };
  }
}

/**
 * Runs the whole analysis.
 * @param {object} options
 *   resultsFile    path to results.xml (required)
 *   artifactsRoot  folder holding test-results/ (default: the results.xml folder)
 *   sourceRoot     repository root, for source snippets (default: cwd)
 *   testDir        Playwright testDir relative to sourceRoot (default: "tests")
 *   provider       provider name or instance (default: AI_PROVIDER or "mock")
 *   providerOptions
 *   maxGroups      most groups sent to the provider (default 25)
 *   redactOptions  passed to redact()
 *   envName        ENV the tests ran with (default: ENV), used in suggested re-run commands
 *   writeTraceSummaries  save a redacted trace.summary.json next to every trace that was read (default false)
 */
async function analyze(options) {
  const resultsFile = path.resolve(options.resultsFile);
  const artifactsRoot = path.resolve(options.artifactsRoot || path.dirname(resultsFile));
  const sourceRoot = path.resolve(options.sourceRoot || process.cwd());
  const testDir = options.testDir || 'tests';
  const maxGroups = options.maxGroups ?? 25;
  const redactOptions = options.redactOptions;
  const envName = /^[a-z][a-z0-9-]{0,15}$/i.test(options.envName ?? process.env.ENV ?? '') ? (options.envName ?? process.env.ENV) : null;
  const provider = createProvider(options.provider, options.providerOptions);
  const info = provider.info;

  const { summary, failures, flaky } = parseJunitFile(resultsFile);

  // 1. Local, per failure: artifacts and rule signals (raw text never leaves this step).
  for (const f of failures) {
    f.artifacts = collectArtifacts(f, artifactsRoot);
    f.signals = evaluateRules(f, { snapshotText: readSnapshot(f.artifacts, artifactsRoot) });
    f.source = collectSourceEvidence(f, { sourceRoot, testDir });
    // Network and console evidence from the first failed attempt's trace, for every failed test.
    f.traceEv = traceEvidence(f, f.artifacts, artifactsRoot, f.source.expectedRequests);
    f.diagnostics = redactDeep(testDiagnostics(f, f.traceEv), redactOptions).value;
  }
  const traceSummaries = options.writeTraceSummaries
    ? failures.filter((f) => f.traceEv.raw && f.artifacts.traceEvidence?.trace).map((f) => writeTraceSummary(f, artifactsRoot, redactOptions))
    : [];

  // 2. Groups; the same error across many spec files is a sign of a shared (environment) cause.
  const groups = groupFailures(failures);
  for (const g of groups) {
    if (!g.widespread) continue;
    for (const f of g.members) {
      f.signals.push({ category: C.ENVIRONMENT, rule: 'same-error-in-many-files', weight: 0.35, detail: `${g.members.length} tests in ${g.files.length} spec files failed the same way` });
    }
  }

  // 3. One provider call per group, on redacted evidence for a representative test: the first member
  //    with trace evidence, so the group's network and console evidence is used when any member has it.
  const groupResults = [];
  for (const [index, g] of groups.entries()) {
    const rep = g.members.find((m) => m.traceEv.status.source) || g.members[0];
    g.representative = rep;
    const { evidence, redactions } = buildEvidence(rep, rep.artifacts, { artifactsRoot, sourceRoot, testDir, ruleSignals: rep.signals, redactOptions, envName, source: rep.source, traceEvidence: rep.traceEv });
    const coverage = redactDeep(groupCoverage(g.members.map((m) => m.diagnostics)), redactOptions).value;
    const sourceByMember = new Map(g.members.map((m) => [m, m.source]));
    const context = redactDeep(groupContext(g, sourceByMember, { testDir, redactText: (t) => redact(t, redactOptions).text }), redactOptions).value;
    const request = {
      groupId: g.id,
      signature: redact(g.signature, redactOptions).text,
      memberCount: g.members.length,
      widespread: g.widespread,
      members: g.members.map((m) => ({ title: redact(m.title, redactOptions).text, file: `${testDir}/${m.file}`, line: m.line })),
      groupContext: context,
      evidenceCoverage: coverage,
      evidence,
    };

    let proposal;
    let providerError = null;
    if (index >= maxGroups) {
      proposal = { category: C.UNKNOWN, confidence: 0, summary: `Not analysed: more than ${maxGroups} failure groups in this run.`, rootCause: 'Skipped by the --max-groups limit.', evidence: [], recommendedAction: 'Review manually, or re-run with a higher --max-groups.' };
      providerError = 'skipped: over the max-groups limit';
    } else {
      try {
        assertRedacted(request, redactOptions);
        proposal = validateResult(await provider.analyze(request));
      } catch (err) {
        providerError = err.message;
        proposal = { category: C.UNKNOWN, confidence: 0, summary: 'Analysis failed for this group.', rootCause: `The provider did not return a usable answer: ${err.message}`, evidence: [], recommendedAction: 'Review manually.' };
      }
    }

    const verdict = enforce(proposal, rep.signals);
    // The rules-only view, kept beside the provider's answer so the two can be compared and an
    // UNKNOWN always comes with a reason.
    const ruleView = classifyFromSignals(rep.signals);
    if (verdict.category === C.UNKNOWN && !verdict.guardrail) {
      verdict.guardrail = ruleView.guardrail || 'the provider could not decide from the evidence';
      if (!verdict.candidates.length) verdict.candidates = ruleView.candidates;
    }
    const { value: safeProposal } = redactDeep(proposal, redactOptions);
    groupResults.push({
      group: g,
      context,
      coverage,
      evidence,
      redactions,
      classification: {
        category: verdict.category,
        label: LABELS[verdict.category],
        confidence: Math.round(verdict.confidence * 100) / 100,
        proposedCategory: proposal.category,
        ruleClassification: { category: ruleView.category, score: ruleView.scores ? Math.max(0, ...Object.values(ruleView.scores)) : 0, scores: ruleView.scores },
        guardrail: verdict.guardrail,
        candidates: verdict.candidates,
        source: providerError && index >= maxGroups ? 'skipped' : providerError ? 'error' : info.kind, // 'mock' | 'ai' | 'error' | 'skipped'
        provider: info.name,
        model: info.model,
        summary: safeProposal.summary,
        rootCause: safeProposal.rootCause,
        evidence: safeProposal.evidence,
        recommendedAction: safeProposal.recommendedAction,
        providerError,
      },
    });
  }

  return buildResult({ resultsFile, artifactsRoot, summary, flaky, groupResults, info, maxGroups, redactOptions, testDir, traceSummaries });
}

function buildResult({ resultsFile, artifactsRoot, summary, flaky, groupResults, info, maxGroups, redactOptions, testDir, traceSummaries = [] }) {
  const byCategory = Object.fromEntries(Object.values(C).map((c) => [c, 0]));
  const failures = [];
  for (const { group, classification, evidence, redactions } of groupResults) {
    for (const m of group.members) {
      byCategory[classification.category] += 1;
      failures.push({
        id: m.id,
        title: redact(m.title, redactOptions).text,
        file: `${testDir}/${m.file}`,
        line: m.line,
        tags: m.tags,
        durationSec: m.durationSec,
        retries: m.retries,
        groupId: group.id,
        isGroupRepresentative: m === group.representative,
        error: redact(m.error.split('\n').slice(0, 12).join('\n'), redactOptions).text,
        retryHistory: m.attempts.map((a) => ({ attempt: a.attempt, error: redact(a.message.split('\n')[0], redactOptions).text })),
        artifacts: {
          screenshot: m.artifacts.screenshot?.path || null,
          pageSnapshot: m.artifacts.pageSnapshot?.path || null,
          trace: m.artifacts.trace?.path || null,
          traceSummary: m.artifacts.traceEvidence?.summary?.path || null,
          video: m.artifacts.video?.path || null,
          missing: m.artifacts.missing,
        },
        code: redactDeep({
          failingTestLine: m.source.failingTestLine?.line ?? null,
          failingLocation: m.source.failingLocation,
          callPath: describeCallPath(m.source.callPath) || null,
          expectedRequests: m.source.expectedRequests,
        }, redactOptions).value,
        diagnostics: m.diagnostics,
        ruleSignals: redactDeep(m.signals, redactOptions).value,
        classification,
        evidenceSent: m === group.representative ? { media: evidence.media, truncation: evidence.truncation, pageSnapshotSelection: evidence.pageSnapshot?.selection || null, sourceSnippets: evidence.source.map((s) => `${s.file}:${s.line}`), redactions } : null,
      });
    }
  }

  const isMock = info.kind === 'mock';
  return {
    schemaVersion: SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    notice: isMock
      ? 'MOCK ANALYSIS: classifications come from local rules through the mock provider. No AI model was used.'
      : 'AI-GENERATED ANALYSIS: classifications were proposed by an AI model and checked by local guardrails. Verify before acting.',
    isMock,
    provider: info,
    input: {
      resultsFile: path.basename(resultsFile),
      artifactsRoot: path.basename(artifactsRoot) || artifactsRoot,
      ci: ciContext(),
    },
    run: summary,
    totals: { failures: failures.length, groups: groupResults.length, analysedGroups: Math.min(groupResults.length, maxGroups), byCategory },
    evidenceAvailability: {
      failures: failures.length,
      withTrace: failures.filter((f) => f.diagnostics.trace.recorded).length,
      withNetwork: failures.filter((f) => f.diagnostics.network.available).length,
      withConsole: failures.filter((f) => f.diagnostics.console.available).length,
      fromSavedSummary: failures.filter((f) => f.diagnostics.trace.source === 'trace-summary').length,
    },
    // Redacted trace summaries written in this analysis (only with writeTraceSummaries): run-local.js
    // removes a raw trace only when its summary is listed here and the trace is unchanged (same SHA-1).
    traceSummaries,
    groups: groupResults.map(({ group, classification, context, coverage, evidence }) => ({
      id: group.id,
      signature: redact(group.signature, redactOptions).text,
      size: group.members.length,
      files: group.files.map((f) => `${testDir}/${f}`),
      widespread: group.widespread,
      category: classification.category,
      confidence: classification.confidence,
      source: classification.source,
      representativeTest: redact(group.representative.title, redactOptions).text,
      context,
      evidenceCoverage: coverage,
      diagnosis: evidence.diagnosis,
      evidence: { code: evidence.code, source: evidence.source, network: evidence.network, browser: evidence.browser, pageSnapshot: evidence.pageSnapshot },
    })),
    failures,
    flaky: flaky.map((f) => ({ id: f.id, title: redact(f.title, redactOptions).text, file: `${testDir}/${f.file}` })),
    limitations: [
      'Rule signals are pattern matches on error text and the page snapshot; they do not understand the application.',
      'A failure is only called an application defect when the application itself shows an error or returns HTTP 500 and confidence is at least 0.75; otherwise it is UNKNOWN.',
      'Redaction is pattern-based. It removes credentials, emails, phone numbers and similar, but not names or case numbers with no fixed format.',
      'Videos and traces are never sent to a provider. A trace, when one exists, is read locally for request methods, paths, statuses, short error messages, console errors and page errors only: no headers, cookies or request bodies, and response bodies only for the error fields of failed API calls.',
      'The raw trace.zip itself is a full Playwright recording (request and response bodies, headers including cookies, DOM snapshots). It stays in test-results/ and in the HTML report\'s data folder, which git ignores, unless removed with KEEP_TRACES=0; CI uploads test-results/ as a pipeline artifact.',
      'Network and console evidence comes from the trace of each test\'s first failed attempt. The project records every first attempt and keeps it on failure (trace: retain-on-first-failure); runs made with another setting, or tests whose trace was removed without a saved summary, have none.',
      'Source evidence is read from the current checkout, which may differ from the code that ran (for example on another branch or after edits).',
      'Evidence availability, HTTP failures and console errors are collected for every failed test; the full evidence (snapshot, code, diagnosis) is built for one representative test per group.',
      'Possible explanations are hypotheses consistent with the evidence; none is confirmed by this analysis.',
    ],
  };
}

/**
 * Report for a run with no test results to classify (global setup failed, no tests matched, Playwright
 * crashed, the JUnit report is missing or broken). It carries the execution diagnosis only: no provider
 * is called and no test is given a category.
 */
function executionOnlyResult(execution) {
  const counts = execution.testCounts;
  return {
    schemaVersion: SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    mode: 'execution-only',
    notice: 'EXECUTION DIAGNOSIS: no test results to classify. The run-level diagnosis comes from local rules; no AI model was used.',
    isMock: false,
    provider: { name: 'none', kind: 'rules', model: 'execution-rules-v1', sendsDataExternally: false },
    input: { resultsFile: 'results.xml', artifactsRoot: '.', ci: ciContext() },
    execution,
    run: counts
      ? { tests: counts.total, failed: counts.failed, skipped: counts.skippedOrNotRun, passed: counts.passed, flaky: counts.flaky, durationSec: null }
      : null,
    totals: { failures: 0, groups: 0, analysedGroups: 0, byCategory: Object.fromEntries(Object.values(C).map((c) => [c, 0])) },
    groups: [],
    failures: [],
    flaky: [],
    limitations: [
      'Execution-level diagnosis reads Playwright\'s console output, exit code and JUnit status with local rules. It does not see the application.',
      'No test was classified: test-level categories are only given to tests that actually ran.',
      'Error text is redacted (credentials from the environment and .env file, tokens, emails, phone numbers) and project paths are made relative.',
    ],
  };
}

module.exports = { analyze, assertRedacted, executionOnlyResult };
