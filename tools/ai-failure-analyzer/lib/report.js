'use strict';

const fs = require('fs');
const path = require('path');
const { LABELS, ORDER, CATEGORIES: C } = require('./categories');

function esc(text) {
  return String(text ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function fence(text) {
  const t = String(text ?? '').trimEnd();
  const ticks = t.includes('```') ? '````' : '```';
  return `${ticks}text\n${t}\n${ticks}`;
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
  out.push('| Group | Tests | Category | Score | Source | Error |');
  out.push('|---|---|---|---|---|---|');
  for (const g of result.groups) {
    out.push(`| \`${g.id}\` | ${g.size}${g.widespread ? ' (widespread)' : ''} | ${LABELS[g.category]} | ${g.confidence} | ${g.source === 'mock' ? 'MOCK' : g.source} | ${esc(g.signature).slice(0, 140)} |`);
  }
  out.push('');

  for (const category of ORDER) {
    const items = result.failures.filter((f) => f.classification.category === category);
    if (!items.length) continue;
    out.push(`## ${LABELS[category]} (${items.length})`);
    out.push('');
    for (const f of items) {
      const c = f.classification;
      out.push(`### ${esc(f.title)}`);
      out.push('');
      out.push(`- **Location:** \`${f.file}:${f.line ?? '?'}\``);
      const score = c.category === C.UNKNOWN ? `best candidate score ${c.confidence}` : `confidence ${c.confidence}`;
      out.push(`- **Classification:** ${LABELS[c.category]} · ${score} · source **${c.source === 'mock' ? 'MOCK' : c.source.toUpperCase()}** (${c.provider} / ${c.model})`);
      if (c.category === C.UNKNOWN && c.candidates?.length) out.push(`- **Possible categories:** ${c.candidates.map((x) => LABELS[x]).join(' or ')}`);
      if (c.guardrail) out.push(`- **Why not more specific:** ${esc(c.guardrail)}`);
      if (c.proposedCategory && c.proposedCategory !== c.category) out.push(`- **Provider proposed:** ${LABELS[c.proposedCategory] || c.proposedCategory} (changed by guardrails)`);
      if (c.providerError) out.push(`- **Provider problem:** ${esc(c.providerError)}`);
      out.push(`- **Summary:** ${esc(c.summary)}`);
      out.push(`- **Next step:** ${esc(c.recommendedAction)}`);
      if (f.retries) out.push(`- **Attempts:** ${f.retryHistory.map((r) => `#${r.attempt}: ${esc(r.error)}`).join('; ')}`);
      const links = [link('screenshot', f.artifacts.screenshot, base), link('page snapshot', f.artifacts.pageSnapshot, base), link('trace', f.artifacts.trace, base), link('video', f.artifacts.video, base)].filter(Boolean);
      out.push(`- **Artifacts:** ${links.length ? links.join(' · ') : 'none found'}${f.artifacts.missing.length ? ` (${f.artifacts.missing.length} listed but missing)` : ''}`);
      if (!f.isGroupRepresentative) out.push(`- Same failure group \`${f.groupId}\` as an earlier test; analysed once for the group.`);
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

  if (result.flaky.length) {
    out.push(`## Flaky: failed, then passed on retry (${result.flaky.length})`);
    out.push('');
    for (const f of result.flaky) out.push(`- ${esc(f.title)} (\`${f.file}\`)`);
    out.push('');
  }

  out.push('## Limitations');
  out.push('');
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
