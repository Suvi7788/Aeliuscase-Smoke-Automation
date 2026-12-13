#!/usr/bin/env node
'use strict';

const path = require('path');
const { parseArgs } = require('util');
const fs = require('fs');
const { analyze, executionOnlyResult } = require('./lib/analyze');
const { writeReports } = require('./lib/report');
const { LABELS, ORDER } = require('./lib/categories');

const HELP = `Usage: node tools/ai-failure-analyzer/cli.js [options]

  --results <file>        JUnit results file             (default: results.xml)
  --artifacts <dir>       folder that holds test-results/ (default: the results file's folder)
  --out <dir>             report folder                   (default: ai-analysis)
  --provider <name>       analysis provider               (default: $AI_PROVIDER or "mock")
  --overrides <file>      mock provider: fixed answers by test id or group signature
  --source-root <dir>     repository root for code snippets (default: current folder)
  --test-dir <dir>        Playwright testDir, relative to source root (default: tests)
  --max-groups <n>        most failure groups sent to the provider (default: 25)
  --execution <file>      execution diagnosis written by run-local.js, added to the report
  --execution-only        no usable test results: report the execution diagnosis only
  --strict                exit 1 when the analysis itself fails (default: never fail)
  --write-trace-summaries save a redacted trace.summary.json next to each trace that was read
                          (run-local.js uses it with KEEP_TRACES=0, before removing raw traces)
  -h, --help
`;

async function main() {
  const { values } = parseArgs({
    options: {
      results: { type: 'string', default: 'results.xml' },
      artifacts: { type: 'string' },
      out: { type: 'string', default: 'ai-analysis' },
      provider: { type: 'string' },
      overrides: { type: 'string' },
      'source-root': { type: 'string' },
      'test-dir': { type: 'string', default: 'tests' },
      'max-groups': { type: 'string', default: '25' },
      execution: { type: 'string' },
      'execution-only': { type: 'boolean', default: false },
      strict: { type: 'boolean', default: false },
      'write-trace-summaries': { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  if (values.help) {
    process.stdout.write(HELP);
    return 0;
  }

  try {
    const execution = values.execution ? JSON.parse(fs.readFileSync(values.execution, 'utf8')) : null;
    if (values['execution-only'] && !execution) throw new Error('--execution-only needs --execution <file>');
    const result = values['execution-only'] ? executionOnlyResult(execution) : await analyze({
      resultsFile: values.results,
      artifactsRoot: values.artifacts,
      sourceRoot: values['source-root'],
      testDir: values['test-dir'],
      provider: values.provider,
      providerOptions: values.overrides ? { overrides: path.resolve(values.overrides) } : {},
      maxGroups: Number(values['max-groups']),
      writeTraceSummaries: values['write-trace-summaries'],
    });
    if (execution && !values['execution-only']) {
      result.mode = 'tests';
      result.execution = execution;
    }
    const outDir = path.resolve(values.out);
    const artifactsRoot = path.resolve(values.artifacts || path.dirname(path.resolve(values.results)));
    const linkBase = path.relative(outDir, artifactsRoot).replace(/\\/g, '/') || '.';
    const { jsonPath, mdPath } = writeReports(result, outDir, { artifactsLinkBase: linkBase });

    console.log(result.notice);
    if (result.mode === 'execution-only') console.log(`Execution: ${result.execution.label} (${result.execution.category}). No test-level classification: no test results to classify.`);
    else console.log(`Analysed ${result.totals.failures} failure(s) in ${result.totals.groups} group(s) from ${result.run.tests} test(s).`);
    for (const c of ORDER) if (result.totals.byCategory[c]) console.log(`  ${LABELS[c]}: ${result.totals.byCategory[c]}`);
    console.log(`Reports: ${path.relative(process.cwd(), jsonPath)}, ${path.relative(process.cwd(), mdPath)}`);
    return 0;
  } catch (err) {
    console.error(`Failure analysis did not complete: ${err.message}`);
    // Non-blocking by default: the test results, not this analysis, decide whether a build fails.
    return values.strict ? 1 : 0;
  }
}

main().then((code) => {
  process.exitCode = code;
});
