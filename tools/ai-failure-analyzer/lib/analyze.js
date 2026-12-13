'use strict';

const fs = require('fs');
const path = require('path');
const { parseJunitFile } = require('./parse-junit');
const { collectArtifacts } = require('./artifacts');
const { evaluateRules } = require('./rules');
const { groupFailures } = require('./cluster');
const { buildEvidence } = require('./evidence');
const { redact, redactDeep } = require('./redact');
const { enforce, classifyFromSignals } = require('./guardrails');
const { CATEGORIES: C, LABELS } = require('./categories');
const { createProvider } = require('../providers');
const { validateResult } = require('../providers/provider');

// 2: adds `mode` ('tests' or 'execution-only') and `execution` (lib/execution.js) when run through run-local.js.
const SCHEMA_VERSION = 2;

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
 */
async function analyze(options) {
  const resultsFile = path.resolve(options.resultsFile);
  const artifactsRoot = path.resolve(options.artifactsRoot || path.dirname(resultsFile));
  const sourceRoot = path.resolve(options.sourceRoot || process.cwd());
  const testDir = options.testDir || 'tests';
  const maxGroups = options.maxGroups ?? 25;
  const redactOptions = options.redactOptions;
  const provider = createProvider(options.provider, options.providerOptions);
  const info = provider.info;

  const { summary, failures, flaky } = parseJunitFile(resultsFile);

  // 1. Local, per failure: artifacts and rule signals (raw text never leaves this step).
  for (const f of failures) {
    f.artifacts = collectArtifacts(f, artifactsRoot);
    f.signals = evaluateRules(f, { snapshotText: readSnapshot(f.artifacts, artifactsRoot) });
  }

  // 2. Groups; the same error across many spec files is a sign of a shared (environment) cause.
  const groups = groupFailures(failures);
  for (const g of groups) {
    if (!g.widespread) continue;
    for (const f of g.members) {
      f.signals.push({ category: C.ENVIRONMENT, rule: 'same-error-in-many-files', weight: 0.35, detail: `${g.members.length} tests in ${g.files.length} spec files failed the same way` });
    }
  }

  // 3. One provider call per group, on redacted evidence for a representative test.
  const groupResults = [];
  for (const [index, g] of groups.entries()) {
    const rep = g.members[0];
    const { evidence, redactions } = buildEvidence(rep, rep.artifacts, { artifactsRoot, sourceRoot, testDir, ruleSignals: rep.signals, redactOptions });
    const request = {
      groupId: g.id,
      signature: redact(g.signature, redactOptions).text,
      memberCount: g.members.length,
      widespread: g.widespread,
      members: g.members.map((m) => ({ title: redact(m.title, redactOptions).text, file: `${testDir}/${m.file}`, line: m.line })),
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

  return buildResult({ resultsFile, artifactsRoot, summary, flaky, groupResults, info, maxGroups, redactOptions, testDir });
}

function buildResult({ resultsFile, artifactsRoot, summary, flaky, groupResults, info, maxGroups, redactOptions, testDir }) {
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
        isGroupRepresentative: m === group.members[0],
        error: redact(m.error.split('\n').slice(0, 12).join('\n'), redactOptions).text,
        retryHistory: m.attempts.map((a) => ({ attempt: a.attempt, error: redact(a.message.split('\n')[0], redactOptions).text })),
        artifacts: {
          screenshot: m.artifacts.screenshot?.path || null,
          pageSnapshot: m.artifacts.pageSnapshot?.path || null,
          trace: m.artifacts.trace?.path || null,
          video: m.artifacts.video?.path || null,
          missing: m.artifacts.missing,
        },
        ruleSignals: redactDeep(m.signals, redactOptions).value,
        classification,
        evidenceSent: m === group.members[0] ? { media: evidence.media, truncation: evidence.truncation, pageSnapshotSelection: evidence.pageSnapshot?.selection || null, sourceSnippets: evidence.source.map((s) => `${s.file}:${s.line}`), redactions } : null,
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
    groups: groupResults.map(({ group, classification }) => ({
      id: group.id,
      signature: redact(group.signature, redactOptions).text,
      size: group.members.length,
      files: group.files.map((f) => `${testDir}/${f}`),
      widespread: group.widespread,
      category: classification.category,
      confidence: classification.confidence,
      source: classification.source,
    })),
    failures,
    flaky: flaky.map((f) => ({ id: f.id, title: redact(f.title, redactOptions).text, file: `${testDir}/${f.file}` })),
    limitations: [
      'Rule signals are pattern matches on error text and the page snapshot; they do not understand the application.',
      'A failure is only called an application defect when the application itself shows an error or returns HTTP 500 and confidence is at least 0.75; otherwise it is UNKNOWN.',
      'Redaction is pattern-based. It removes credentials, emails, phone numbers and similar, but not names or case numbers with no fixed format.',
      'Videos and traces are never sent to a provider. Screenshots are flagged when useful but not sent in this phase.',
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
