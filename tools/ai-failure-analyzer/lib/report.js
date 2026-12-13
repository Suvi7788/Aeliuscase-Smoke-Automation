'use strict';

const fs = require('fs');
const path = require('path');
const { LABELS, ORDER, CATEGORIES: C } = require('./categories');

function esc(text) {
  return String(text ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function fence(text, lang = 'text') {
  const t = String(text ?? '').trimEnd();
  const ticks = t.includes('```') ? '````' : '```';
  return `${ticks}${lang}\n${t}\n${ticks}`;
}

function requestRow(n) {
  const status = n.status != null ? `${n.status}${n.statusText ? ` ${n.statusText}` : ''}` : (n.failure || 'no response');
  return `| ${esc(n.method)} | ${code(`${n.host || ''}${n.path}`)}${n.queryParams?.length ? ` ?${esc(n.queryParams.join(', '))}` : ''} | ${esc(status)} | ${n.secondsBeforeTraceEnd != null ? `${n.secondsBeforeTraceEnd}s` : ''} | ${esc(n.errorMessage || '')} |`;
}

function requestTable(rows) {
  return ['| Method | URL (ids masked) | Status | Before end of trace | Error message |', '|---|---|---|---|---|', ...rows.map(requestRow)];
}

// Outside tables, text only needs line breaks flattened; table escaping (\\|) would show literally.
function flat(text) {
  return String(text ?? '').replace(/\r?\n/g, ' ');
}

function inline(text) {
  const t = flat(text);
  return t.includes('`') ? t : `\`${t}\``;
}

function expectedText(x) {
  const what = `${x.method || '(any method)'} ${x.pattern || '(no URL pattern found)'}`;
  if (x.seen === true) return `${inline(what)}: **sent**, ${x.matches.map((n) => `HTTP ${n.status ?? n.failure ?? '?'}`).join(', ')}`;
  if (x.seen === false) return `${inline(what)}: **not in the network log** (${flat(x.note)})`;
  return `${inline(what)}: not checked (${flat(x.note)})`;
}

function httpText(h) {
  return `${h.method} ${h.host || ''}${h.path} → ${h.status ?? h.failure ?? 'no response'}`;
}

function traceCell(d) {
  if (!d.trace.recorded) return 'no';
  const from = d.trace.source === 'trace-summary' ? 'saved summary' : d.trace.source === 'trace' ? 'yes' : 'unreadable';
  return `${from}, attempt ${d.trace.attempt}${d.trace.otherAttempts.length ? ` (also on ${d.trace.otherAttempts.join(', ')}: not used)` : ''}`;
}

/** One row per failed test: which evidence exists, the HTTP failures, and what is missing and why. */
function evidenceTableLines(result) {
  const out = [];
  const a = result.evidenceAvailability;
  out.push('## Evidence availability by test');
  out.push('');
  out.push(`${a.withTrace} of ${a.failures} failed test(s) have a trace, ${a.withNetwork} have network evidence and ${a.withConsole} have console evidence${a.fromSavedSummary ? ` (${a.fromSavedSummary} from a saved summary of a removed trace)` : ''}. Evidence comes from each test's first failed attempt that has a trace.`);
  out.push('');
  out.push('| Test | Group | Trace | Network | Console | HTTP failures | Missing evidence (reason) |');
  out.push('|---|---|---|---|---|---|---|');
  for (const f of result.failures) {
    const d = f.diagnostics;
    if (!d) continue;
    const net = d.network.available ? `yes: ${d.network.requests} request(s), ${d.network.failedApiRequests} failed API` : 'no';
    const con = d.console.available ? `yes: ${d.console.consoleErrors} console, ${d.console.pageErrors} page error(s)` : 'no';
    const http = d.httpFailures.length ? d.httpFailures.map((h) => code(httpText(h))).join('<br>') : d.network.available ? 'none' : '';
    const missing = d.missing.map((m) => `${m.evidence}: ${esc(m.reason)}`).join('<br>') || 'none';
    out.push(`| ${esc(f.title)} | \`${f.groupId}\` | ${esc(traceCell(d))} | ${net} | ${con} | ${http} | ${missing} |`);
  }
  out.push('');
  return out;
}

/** Evidence coverage of a group, from every member: trace, network, console and shared failures. */
function coverageLines(cv) {
  const out = [];
  out.push(`- **Evidence:** trace ${cv.withTrace}/${cv.tests}, network ${cv.withNetwork}/${cv.tests}, console ${cv.withConsole}/${cv.tests}${cv.traceAttempts.length ? ` (from attempt ${cv.traceAttempts.join(', ')})` : ''}`);
  if (cv.httpFailures.length) out.push(`- **HTTP failures:** ${cv.httpFailures.map((h) => `${inline(httpText(h))} in ${h.tests}/${cv.tests} test(s)${h.errorMessage ? `: ${flat(h.errorMessage)}` : ''}`).join('; ')}`);
  else if (cv.withNetwork) out.push(`- **HTTP failures:** none in the ${cv.withNetwork} test(s) with a network log`);
  if (cv.consoleErrors.length) out.push(`- **Console and page errors:** ${cv.consoleErrors.map((e) => `${inline(e.text)} in ${e.tests}/${cv.tests} test(s)`).join('; ')}`);
  const checked = cv.expectedRequests.filter((x) => x.sent || x.notSent);
  if (checked.length) out.push(`- **Expected request in the network log:** ${checked.map((x) => `${inline(`${x.method || '(any method)'} ${x.pattern}`)} sent in ${x.sent}, not sent in ${x.notSent}${x.unknown ? `, unchecked in ${x.unknown}` : ''}`).join('; ')}`);
  if (cv.missing.length) out.push(`- **Missing evidence:** ${cv.missing.map((m) => `${m.evidence} in ${m.tests}/${cv.tests} (${flat(m.reason)})`).join('; ')}`);
  return out;
}

/** The context of one failure group: who is affected, what they share, where they differ. */
function groupContextLines(g) {
  const c = g.context;
  const out = [];
  out.push(`### Group \`${g.id}\`: ${c.affectedTests} test(s)${g.widespread ? ', widespread' : ''}`);
  out.push('');
  out.push(`- **Error:** ${inline(g.signature.slice(0, 200))}`);
  out.push(`- **Case types:** ${c.caseTypes.length ? c.caseTypes.map((x) => `${flat(x.value)} (${x.count})`).join(', ') : 'none named in the test titles'}`);
  out.push(`- **Spec files:** ${c.specFiles.map((x) => `\`${x.value}\` (${x.count})`).join(', ')}`);
  out.push(`- **Common failing location:** ${c.commonFailingLocation ? `\`${c.commonFailingLocation}\`` : 'none (see differences)'}`);
  if (c.entryPoints.length) out.push(`- **Reached through:** ${c.entryPoints.map((x) => `${inline(x.value)} (${x.count})`).join(', ')}`);
  out.push(`- **Common expected request:** ${c.commonExpectedRequest ? inline(c.commonExpectedRequest) : c.expectedRequests.length ? 'differs between tests (see differences)' : 'none: the failing code was not waiting for a request'}`);
  out.push(`- **Differences:** ${c.differences.length ? '' : 'none found'}`);
  for (const d of c.differences) out.push(`  - ${flat(d)}`);
  out.push(`- **Likely connected?** \`${c.connection.assessment}\`: ${flat(c.connection.reasoning)} _${flat(c.connection.caveat)}_`);
  if (g.evidenceCoverage) out.push(...coverageLines(g.evidenceCoverage));
  out.push('');
  return out;
}

/** Sections 4 to 9 for one group: evidence and diagnosis of its representative test. */
function groupEvidenceLines(g) {
  const out = [];
  const ev = g.evidence;
  const d = g.diagnosis;
  out.push(`### Group \`${g.id}\`: ${flat(g.representativeTest)}`);
  out.push('');
  out.push(`Evidence from the group's representative test.${g.size > 1 ? ` The other ${g.size - 1} test(s) share the error; their call paths are in the failure details above.` : ''}`);
  out.push('');

  out.push('#### Source code');
  out.push('');
  if (ev.code.callPath.length) {
    out.push('Call path, innermost first:');
    out.push('');
    for (const f of ev.code.callPath) out.push(`- \`${f.file}:${f.line}\` ${f.function ? inline(f.function) : ''} (${f.role})`);
    out.push('');
  }
  if (ev.code.testDeclaration?.line && ev.code.failingTestLine && ev.code.failingTestLine.line !== ev.code.testDeclaration.line) {
    out.push(`The test is declared at line ${ev.code.testDeclaration.line}; the failing step is at line ${ev.code.failingTestLine.line}.`);
    out.push('');
  }
  for (const sn of ev.source) {
    out.push(`\`${sn.file}:${sn.line}\`${sn.enclosing ? `, in ${sn.enclosing.kind} ${inline(sn.enclosing.name)}` : ''}${sn.fromJunitLocation ? ' (location from the JUnit report: no stack frame in the spec)' : ''}${sn.role === 'related-helper' ? ' (called on the failing test line; not on the stack)' : ''}`);
    out.push('');
    out.push(fence(sn.code, 'js'));
    out.push('');
    if (sn.selectors.length) out.push(`- Selectors: ${sn.selectors.map(code).join(', ')}`);
    if (sn.assertions.length) out.push(`- Assertions: ${sn.assertions.map(code).join(', ')}`);
    if (sn.networkWaits.length) out.push(`- Network waits: ${sn.networkWaits.map(code).join(', ')}`);
    if (sn.selectors.length || sn.assertions.length || sn.networkWaits.length) out.push('');
  }
  if (!ev.source.length) {
    out.push('No source snippet could be collected.');
    out.push('');
  }

  out.push('#### API and network');
  out.push('');
  const net = ev.network;
  for (const x of net.expectedRequests) out.push(`- Expected request ${expectedText(x)}${x.declaredAt ? ` (from \`${x.declaredAt}\`)` : ''}`);
  if (!net.available) {
    out.push(`- No network log: ${flat(net.reason)}.`);
    out.push('');
  } else {
    const c = net.counts;
    const from = net.source === 'trace-summary' ? `the saved summary \`${net.summaryFile}\` of a removed trace` : `\`${net.traceFile}\``;
    out.push(`- From ${from} (attempt ${net.fromAttempt}): ${c.requests} request(s), ${c.apiRequests} API, ${c.failedApiRequests} failed API, ${c.failedResources} failed other resource(s)${c.ignoredThirdParty ? `, ${c.ignoredThirdParty} third-party ignored` : ''}`);
    out.push('');
    for (const x of net.expectedRequests.filter((e) => e.seen === false)) {
      if (x.sameUrlOtherMethod?.length) {
        out.push('Same URL, other method:');
        out.push('');
        out.push(...requestTable(x.sameUrlOtherMethod));
        out.push('');
      }
      if (x.similarRequests?.length) {
        out.push('Requests to the same API area:');
        out.push('');
        out.push(...requestTable(x.similarRequests));
        out.push('');
      }
    }
    if (net.failedRequests.length) {
      out.push('Failed API requests:');
      out.push('');
      out.push(...requestTable(net.failedRequests));
      out.push('');
    }
    if (net.recentApiRequests.length) {
      out.push(`<details><summary>Last ${net.recentApiRequests.length} API request(s) before the end of the trace</summary>`);
      out.push('');
      out.push(...requestTable(net.recentApiRequests));
      out.push('');
      out.push('</details>');
      out.push('');
    }
  }

  out.push('#### Browser');
  out.push('');
  const b = ev.browser;
  out.push(`- Messages on the page: ${b.pageMessages.length ? b.pageMessages.map((m) => inline(m)).join(', ') : ev.pageSnapshot ? 'none found in the page snapshot' : 'no page snapshot'}`);
  if (!b.available) {
    out.push(`- Console and page errors: not available (${flat(b.reason)})`);
  } else {
    out.push(`- Console errors: ${b.consoleErrors.length ? '' : 'none'}`);
    for (const e of b.consoleErrors) out.push(`  - ${inline(e.text)}${e.count > 1 ? ` x${e.count}` : ''}${e.source ? ` from \`${e.source}\`` : ''}`);
    out.push(`- Uncaught page errors: ${b.pageErrors.length ? '' : 'none'}`);
    for (const e of b.pageErrors) out.push(`  - ${inline(e.message)}${e.count > 1 ? ` x${e.count}` : ''}`);
    out.push(`- Failed resources (non-API): ${b.failedResources.length ? b.failedResources.map((n) => `${inline(`${n.method} ${n.path}`)} ${n.status ?? n.failure}`).join(', ') : 'none'}`);
  }
  out.push('');

  out.push('#### What is known');
  out.push('');
  out.push('**Confirmed facts**');
  out.push('');
  for (const f of d.facts) out.push(`- ${flat(f)}`);
  out.push('');
  out.push('**Observations**');
  out.push('');
  if (!d.observations.length) out.push('- none');
  for (const o of d.observations) out.push(`- ${flat(o)}`);
  out.push('');

  out.push('#### Possible explanations (unconfirmed)');
  out.push('');
  d.possibleExplanations.forEach((x, i) => out.push(`${i + 1}. ${flat(x.text)} _Basis: ${flat(x.basis)}._`));
  out.push('');

  out.push('#### Recommended next investigation');
  out.push('');
  // Not table cells, so only line breaks need flattening.
  d.recommendedInvestigations.forEach((x, i) => out.push(`${i + 1}. ${String(x).replace(/\r?\n/g, ' ')}`));
  out.push('');

  out.push('#### Missing evidence');
  out.push('');
  if (!d.missingEvidence.length) out.push('- none');
  for (const m of d.missingEvidence) out.push(`- ${flat(m)}`);
  out.push('');
  return out;
}

function link(label, relPath, base) {
  if (!relPath) return null;
  return `[${label}](${encodeURI(base ? `${base}/${relPath}` : relPath)})`;
}

function code(text) {
  const t = esc(text);
  return t.includes('`') ? t : `\`${t}\``;
}

function testsExecutedText(e) {
  if (e.testsExecuted === null) return 'Unknown: no usable JUnit report';
  if (!e.testsExecuted) return e.testCounts?.total ? `No: ${e.testCounts.total} test(s) listed, none ran` : 'No: no test ran';
  const c = e.testCounts;
  return `Yes: ${c.executed} ran (${c.passed} passed, ${c.failed} failed${c.flaky ? `, ${c.flaky} flaky` : ''}), ${c.skippedOrNotRun} skipped or not run`;
}

function junitText(j) {
  if (j.usable) return `Available: ${j.tests} test(s)${j.tests === 0 ? ' (empty: Playwright writes no test entries when it fails before the tests)' : ''}`;
  return `Not usable (${j.status}): ${esc(j.reason)}`;
}

/** The run as a whole: did Playwright run the tests, and if not, where did it stop. */
function executionSection(e) {
  const out = [];
  out.push('## Execution');
  out.push('');
  out.push('| | |');
  out.push('|---|---|');
  out.push(`| Result | ${e.failed ? `**Playwright execution failed** (exit code ${e.playwrightExitCode}${e.signal ? `, ${e.signal}` : ''})` : `Passed (exit code ${e.playwrightExitCode})`} |`);
  out.push(`| Category | \`${e.category}\`: ${e.label} |`);
  out.push(`| Failure stage | ${e.failed ? e.stageLabel : 'None'} |`);
  if (e.location) out.push(`| File and line | \`${e.location.file}:${e.location.line}\` |`);
  if (e.error) out.push(`| Error | ${code(e.error)} |`);
  const d = e.errorDetails || {};
  if (d.expectedUrl) out.push(`| Waiting for | a URL matching ${code(d.expectedUrl)}${d.timeoutMs ? ` for ${d.timeoutMs} ms` : ''}; it was never reached |`);
  if (d.missing) out.push(`| Missing | ${d.missing.map(code).join(', ')} |`);
  if (e.likelyLoginFailure) out.push('| Likely cause | The login in global setup did not complete |');
  if (e.startError) out.push(`| Start error | ${code(e.startError)} |`);
  out.push(`| JUnit report | ${junitText(e.junit)} |`);
  out.push(`| Tests executed | ${testsExecutedText(e)} |`);
  out.push(`| Artifacts | ${esc(e.artifacts)} |`);
  const env = e.environment || {};
  out.push(`| Environment | ENV ${env.ENV ? `\`${env.ENV}\`` : 'not set (config default)'}, settings file \`${env.envFile}\`${env.globalSetup ? `, global setup \`${env.globalSetup}\`` : ''} |`);
  out.push(`| Playwright arguments | ${e.playwrightArgs?.length ? code(e.playwrightArgs.join(' ')) : 'none'} |`);
  out.push('');
  if (e.recommendedSteps?.length && e.failed) {
    out.push('### Recommended investigation');
    out.push('');
    e.recommendedSteps.forEach((step, i) => out.push(`${i + 1}. ${step}`));
    out.push('');
  }
  if (e.otherErrors?.length) {
    out.push('### Other errors outside tests');
    out.push('');
    for (const o of e.otherErrors) out.push(`- ${o.location ? `\`${o.location}\` ` : ''}${code(o.error)}`);
    out.push('');
  }
  if (e.errorText) {
    out.push('<details><summary>Error output from Playwright</summary>');
    out.push('');
    out.push(fence(e.errorText));
    out.push('');
    out.push('</details>');
    out.push('');
  }
  if (e.outputTail) {
    out.push('<details><summary>Last lines of Playwright output</summary>');
    out.push('');
    out.push(fence(e.outputTail));
    out.push('');
    out.push('</details>');
    out.push('');
  }
  return out;
}

function executionOnlyMarkdown(result) {
  const e = result.execution;
  const out = [];
  out.push('# Playwright failure analysis');
  out.push('');
  out.push(e.failed
    ? `> **Playwright execution failed: ${e.label.toLowerCase()}${e.stage !== 'unknown' ? ` (${e.stageLabel.toLowerCase()})` : ''}.** There are no test results to classify, so no test is given a category. The diagnosis below comes from local rules; no AI model was used.`
    : '> **Playwright passed, but there are no test results to analyse.** No test is given a category.');
  out.push('');
  out.push(`- Generated: ${result.generatedAt}`);
  out.push(`- Source: Playwright exit code, console output and \`${result.input.resultsFile}\` status${result.input.ci ? '' : ', local run'}`);
  out.push('');
  out.push(...executionSection(e));
  out.push('## Test classification');
  out.push('');
  out.push(e.testsExecuted === false || e.testsExecuted === null
    ? 'None. No test ran in this run (or none could be read), so there is nothing to classify as an automation issue, application defect, test data or environment issue. Fix the execution problem above and run again.'
    : 'None: the JUnit report could not be used, so individual test results are unavailable.');
  out.push('');
  out.push('## Limitations');
  out.push('');
  for (const l of result.limitations) out.push(`- ${l}`);
  out.push('');
  out.push(`_Execution diagnosis · schema v${result.schemaVersion}_`);
  out.push('');
  return out.join('\n');
}

/**
 * @param {object} result   output of analyze()
 * @param {object} options  { artifactsLinkBase }  prefix for artifact links, relative to the report
 */
function toMarkdown(result, options = {}) {
  if (result.mode === 'execution-only') return executionOnlyMarkdown(result);
  const base = options.artifactsLinkBase ?? '..';
  const out = [];
  const sourceTag = result.isMock ? 'MOCK' : 'AI';

  out.push('# Playwright failure analysis');
  out.push('');
  out.push(result.isMock
    ? '> **MOCK ANALYSIS: not AI-generated.** Every classification below comes from local rules through the mock provider. No AI model was called. Use it to check the pipeline and the report format, not to make decisions.'
    : '> **AI-generated analysis.** Classifications were proposed by an AI model and checked by local rules. Verify before acting on them.');
  out.push('');
  const ci = result.input.ci;
  out.push(`- Generated: ${result.generatedAt}`);
  out.push(`- Provider: \`${result.provider.name}\` (${result.provider.kind}), model \`${result.provider.model}\``);
  out.push(`- Source: \`${result.input.resultsFile}\`${ci ? `, build ${ci.buildNumber || ci.buildId} on ${ci.branch}` : ', local run'}`);
  out.push(`- Run: ${result.run.tests} tests, ${result.run.failed} failed, ${result.run.flaky} flaky, ${result.run.skipped} skipped, ${result.run.passed} passed`);
  out.push(`- Failures grouped into ${result.totals.groups} group(s); ${result.totals.analysedGroups} analysed`);
  if (result.evidenceAvailability) {
    const a = result.evidenceAvailability;
    out.push(`- Evidence: ${a.withTrace} of ${a.failures} failed test(s) have a trace, ${a.withNetwork} network, ${a.withConsole} console`);
  }
  out.push('');
  if (result.execution) out.push(...executionSection(result.execution));

  out.push('## Summary');
  out.push('');
  out.push('| Category | Failures |');
  out.push('|---|---|');
  for (const c of ORDER) out.push(`| ${LABELS[c]} | ${result.totals.byCategory[c]} |`);
  out.push('');

  out.push('## Failure groups');
  out.push('');
  out.push('| Group | Tests | Case types | Category | Score | Source | Likely connected | Error |');
  out.push('|---|---|---|---|---|---|---|---|');
  for (const g of result.groups) {
    const types = g.context?.caseTypes?.map((x) => x.value).join(', ') || '';
    out.push(`| \`${g.id}\` | ${g.size}${g.widespread ? ' (widespread)' : ''} | ${esc(types)} | ${LABELS[g.category]} | ${g.confidence} | ${g.source === 'mock' ? 'MOCK' : g.source} | ${g.context ? `\`${g.context.connection.assessment}\`` : ''} | ${esc(g.signature).slice(0, 140)} |`);
  }
  out.push('');
  for (const g of result.groups) if (g.context) out.push(...groupContextLines(g));
  if (result.evidenceAvailability && result.failures.length) out.push(...evidenceTableLines(result));

  for (const category of ORDER) {
    const items = result.failures.filter((f) => f.classification.category === category);
    if (!items.length) continue;
    out.push(`## ${LABELS[category]} (${items.length})`);
    out.push('');
    for (const f of items) {
      const c = f.classification;
      out.push(`### ${esc(f.title)}`);
      out.push('');
      const failingLine = f.code?.failingTestLine && f.code.failingTestLine !== f.line ? `, failing step at line ${f.code.failingTestLine}` : '';
      out.push(`- **Location:** \`${f.file}:${f.line ?? '?'}\`${failingLine}`);
      if (f.code?.callPath) out.push(`- **Call path:** ${code(f.code.callPath)}`);
      for (const x of f.code?.expectedRequests || []) out.push(`- **Waiting for request:** ${code(`${x.method || '(any method)'} ${x.pattern || ''}`)}${x.declaredAt ? ` (from \`${x.declaredAt}\`)` : ''}`);
      const score = c.category === C.UNKNOWN ? `best candidate score ${c.confidence}` : `confidence ${c.confidence}`;
      out.push(`- **Classification:** ${LABELS[c.category]} · ${score} · source **${c.source === 'mock' ? 'MOCK' : c.source.toUpperCase()}** (${c.provider} / ${c.model})`);
      if (c.category === C.UNKNOWN && c.candidates?.length) out.push(`- **Possible categories:** ${c.candidates.map((x) => LABELS[x]).join(' or ')}`);
      if (c.guardrail) out.push(`- **Why not more specific:** ${esc(c.guardrail)}`);
      if (c.proposedCategory && c.proposedCategory !== c.category) out.push(`- **Provider proposed:** ${LABELS[c.proposedCategory] || c.proposedCategory} (changed by guardrails)`);
      if (c.providerError) out.push(`- **Provider problem:** ${esc(c.providerError)}`);
      out.push(`- **Summary:** ${esc(c.summary)}`);
      out.push(`- **Next step:** ${esc(c.recommendedAction)}`);
      if (f.retries) out.push(`- **Attempts:** ${f.retryHistory.map((r) => `#${r.attempt}: ${esc(r.error)}`).join('; ')}`);
      const links = [link('screenshot', f.artifacts.screenshot, base), link('page snapshot', f.artifacts.pageSnapshot, base), link('trace', f.artifacts.trace, base), link('trace summary', f.artifacts.traceSummary, base), link('video', f.artifacts.video, base)].filter(Boolean);
      out.push(`- **Artifacts:** ${links.length ? links.join(' · ') : 'none found'}${f.artifacts.missing.length ? ` (${f.artifacts.missing.length} listed but missing)` : ''}`);
      if (f.diagnostics) {
        const d = f.diagnostics;
        out.push(`- **Network and console:** trace ${esc(traceCell(d))}; network ${d.network.available ? 'available' : `not available (${esc(d.network.reason)})`}; console ${d.console.available ? 'available' : `not available (${esc(d.console.reason)})`}`);
        if (d.httpFailures.length) out.push(`- **HTTP failures:** ${d.httpFailures.map((h) => code(httpText(h)) + (h.errorMessage ? ` ${esc(h.errorMessage)}` : '')).join('; ')}`);
      }
      out.push(f.isGroupRepresentative ? `- **Group:** \`${f.groupId}\`, representative test: full evidence below` : `- **Group:** \`${f.groupId}\`, same error as the group's representative test; analysed once for the group.`);
      if (c.evidence?.length) {
        out.push('- **Evidence:**');
        for (const e of c.evidence) out.push(`  - ${esc(e)}`);
      }
      out.push('');
      out.push('<details><summary>Error</summary>');
      out.push('');
      out.push(fence(f.error));
      out.push('');
      out.push('</details>');
      out.push('');
    }
  }

  const withEvidence = result.groups.filter((g) => g.evidence && g.diagnosis);
  if (withEvidence.length) {
    out.push('## Evidence and diagnosis by group');
    out.push('');
    out.push('Facts come straight from the error, stack, code or network log. Observations describe the artifacts. Explanations are hypotheses that fit the evidence: none is confirmed, and none changes the classification above.');
    out.push('');
    for (const g of withEvidence) out.push(...groupEvidenceLines(g));
  }

  if (result.flaky.length) {
    out.push(`## Flaky: failed, then passed on retry (${result.flaky.length})`);
    out.push('');
    for (const f of result.flaky) out.push(`- ${esc(f.title)} (\`${f.file}\`)`);
    out.push('');
  }

  out.push('## Missing evidence and limitations');
  out.push('');
  const missingAll = [...new Set(withEvidence.flatMap((g) => g.diagnosis.missingEvidence.map((m) => `Group \`${g.id}\`: ${esc(m)}`)))];
  for (const m of missingAll) out.push(`- ${m}`);
  for (const l of result.limitations) out.push(`- ${l}`);
  out.push('');
  out.push(`_${sourceTag} analysis · schema v${result.schemaVersion}_`);
  out.push('');
  return out.join('\n');
}

function writeReports(result, outDir, options = {}) {
  fs.mkdirSync(outDir, { recursive: true });
  const jsonPath = path.join(outDir, 'analysis.json');
  const mdPath = path.join(outDir, 'analysis.md');
  fs.writeFileSync(jsonPath, `${JSON.stringify(result, null, 2)}\n`, 'utf8');
  fs.writeFileSync(mdPath, toMarkdown(result, options), 'utf8');
  return { jsonPath, mdPath };
}

module.exports = { toMarkdown, writeReports };
