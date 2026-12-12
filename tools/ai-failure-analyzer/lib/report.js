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

/**
 * @param {object} result   output of analyze()
 * @param {object} options  { artifactsLinkBase }  prefix for artifact links, relative to the report
 */
function toMarkdown(result, options = {}) {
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
