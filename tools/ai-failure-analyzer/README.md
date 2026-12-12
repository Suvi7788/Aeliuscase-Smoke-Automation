# AI failure analyzer

Reads Playwright's `results.xml`, collects each failure's evidence, and classifies every failure as an **automation issue**, **application defect**, **test data issue**, **environment issue** or **unknown**. It writes `ai-analysis/analysis.json` and `ai-analysis/analysis.md`.

It doesn't touch the Playwright tests or their configuration, and it never fails a build unless you pass `--strict`. Locally, your usual `npm test` / `npm run test:qa` / `test:uat` / `test:reg` commands run the tests and then the analysis in one step.

**Phase 1:** only the `mock` provider exists. Classifications come from local rules, and every report says **MOCK** at the top. No AI model is called and no data leaves the machine.

## Run tests with automatic analysis (local)

Use the npm test commands as before. Every argument after `--` goes to Playwright unchanged:

```bash
npm run test:uat -- --workers=1 --headed --grep "TeamChat"
npm run test:qa  -- --grep "@smoke"
npm run test:reg -- tests/case/createCase.spec.js
npm test                                            # ENV not set: playwright.config.js uses qa
npm run test:local -- --grep "@smoke"               # same as npm test
```

| Script | Before | Now |
|---|---|---|
| `npm test` | `npx playwright test` | `node tools/ai-failure-analyzer/run-local.js` |
| `npm run test:qa` | `cross-env ENV=qa npx playwright test` | `cross-env ENV=qa node tools/ai-failure-analyzer/run-local.js` |
| `npm run test:uat` | `cross-env ENV=uat npx playwright test` | `cross-env ENV=uat node tools/ai-failure-analyzer/run-local.js` |
| `npm run test:reg` | `cross-env ENV=reg npx playwright test` | `cross-env ENV=reg node tools/ai-failure-analyzer/run-local.js` |
| `npm run test:local` | (added in Phase 2) | `node tools/ai-failure-analyzer/run-local.js` |

`ENV` is still set by `cross-env` exactly as before, and the runner passes it to Playwright unchanged. No script calls npm again, so nothing runs twice.

What `run-local.js` does:

1. Runs `playwright test` with your arguments: the same Playwright, configuration, reporters and console output as `npx playwright test`.
2. When Playwright ends, **whether the tests passed or failed**, it checks that this run wrote a new, readable `results.xml`.
3. If so, it runs the analyzer and prints where the reports are.
4. It exits with **Playwright's exit code**, so a failed test run still fails, in the terminal, in VS Code and in any script.

| Situation | What happens | Exit code |
|---|---|---|
| Tests pass | Analysis runs (it reports 0 failures) | 0 |
| Tests fail | Analysis runs | Playwright's (1) |
| No new `results.xml` (Playwright couldn't start, config error, results file from an earlier run) | Analysis **skipped**; old reports removed so they can't be mistaken for this run | Playwright's |
| `results.xml` is empty or not a JUnit report | Analysis **skipped**, old reports removed | Playwright's |
| The analyzer itself fails | A **Failure analysis FAILED** banner; no reports for this run | Playwright's: analyzer errors never change it |
| Ctrl+C | Playwright stops and writes its reports; the runner then tries to analyse what finished. Not covered by the automated tests: on Windows some terminals ask "Terminate batch job?" first, and answering Y also stops the analysis | Playwright's, if it gets that far |

Each run also writes `ai-analysis/last-run.json`: Playwright's exit code and arguments, the `ENV`, the start and end times, and whether the analysis `completed`, was `skipped` (with the reason) or `failed`.

### Running Playwright without the analysis

For troubleshooting, either of these runs Playwright alone:

```powershell
$env:SKIP_FAILURE_ANALYSIS = "1"; npm run test:uat -- --grep "@smoke"; Remove-Item Env:SKIP_FAILURE_ANALYSIS   # PowerShell
npx cross-env ENV=uat npx playwright test --grep "@smoke"                                                     # the old command, unchanged
```

With `SKIP_FAILURE_ANALYSIS` set (any value except empty, `0`, `false` or `no`), the runner starts Playwright, returns its exit code, and leaves the previous reports and `last-run.json` as they were.

### What doesn't start the analysis

- `npx playwright test` typed directly, and the pipelines: Azure DevOps (`azure-pipelines.yml`) and the GitHub workflow call `npx playwright test`, not the npm scripts.
- The Playwright Test for VS Code extension (test explorer, play buttons): it starts Playwright itself. Use the npm commands in the VS Code terminal, or run `npm run analyze:failures` after a run in the extension.

Optional environment variables: `TEST_LOCAL_RESULTS` (results file, default `results.xml`) and `TEST_LOCAL_OUT` (report folder, default `ai-analysis`).

## Run the analyzer on its own

```bash
npm run analyze:failures                 # results.xml -> ai-analysis/
npm run test:analyzer                    # analyzer unit and workflow tests (node:test)

node tools/ai-failure-analyzer/cli.js --results results.xml --artifacts . --out ai-analysis
node tools/ai-failure-analyzer/cli.js --help
```

In CI, download the `test-results` artifact next to `results.xml`, or point `--artifacts` at the folder that holds `test-results/`. The analyzer handles both Windows and Linux attachment paths.

## Reports

All in `ai-analysis/` at the repository root. The folder is git-ignored: reports are never committed.

| File | Contents |
|---|---|
| `analysis.md` | Read this one: summary, failures grouped by likely cause, evidence, recommended action, links to screenshots, traces and the page snapshot |
| `analysis.json` | The same, for scripts and later phases |
| `last-run.json` | Written by the npm test commands: the outcome of the last run and its analysis |

Screenshots, videos and traces stay where Playwright puts them (`test-results/`, `playwright-report/`); the reports link to them.

## Reading the results

### Mock classification (this phase)

Every report says **MOCK** at the top. The categories come from local pattern rules (`lib/rules.js`), not from an AI model. That means:

- They recognise known error shapes: connection refused, timeouts, strict-mode violations, script errors, duplicate records, errors shown by the app, HTTP 500s, value mismatches. They don't understand the test's intent or the application's behaviour.
- A value mismatch (`expected "Open", received "Draft"`) can be a real defect, a test expecting the wrong value, or data changed by an earlier test. Rules can't tell these apart, so such failures often end up UNKNOWN.
- A confident category is a lead for you to confirm, not a verdict. Check the screenshot, trace or page snapshot before you raise a bug.
- Failures with the same error are grouped and classified together. If one test in a group differs, the group's category may not fit it.

### UNKNOWN

UNKNOWN means "not enough evidence to decide", **not** "no problem" and not "probably an application bug". A failure is UNKNOWN when:

- no rule matched the error;
- the best category scored below 0.6;
- two categories scored within 0.1 of each other (for example the app showed the wrong value, or the test expected the wrong one);
- it looked like an application defect but scored below 0.75 or had no direct evidence (an error shown by the app or an HTTP 500): the analyzer won't call something an application bug on indirect evidence;
- the analysis of that group failed, or the run had more groups than `--max-groups`.

The report gives the reason, the best candidate category and its score ("Score", not "confidence"), so you can see which way the evidence leant. Investigate these yourself.

## How it works

```
results.xml -> parse -> artifacts -> rules -> groups -> evidence (redacted) -> provider -> guardrails -> reports
```

| File | Role |
|---|---|
| `lib/parse-junit.js` | Failures, retries ("Retry #N" blocks), stdout, attachment paths and flaky tests |
| `lib/artifacts.js` | Screenshot, page snapshot, trace and video for each failure, including `-retryN` folders; Windows, Linux and absolute paths |
| `lib/rules.js` | Pattern-based signals: each points at a category with a weight |
| `lib/cluster.js` | Groups the same error (values, URLs and numbers ignored); a group with 5+ tests across 3+ spec files counts as widespread |
| `lib/evidence.js` | Text evidence for one test per group: error, call log, relevant page-snapshot lines, source code at the failing line and page-object frames, retry history |
| `lib/redact.js` | Removes credentials, tokens, emails, phone numbers, SSNs, card numbers and the pipeline's own credential values |
| `lib/guardrails.js` | Same rules for every provider: below 0.6 is UNKNOWN; close scores are UNKNOWN; an application defect needs 0.75 **and** direct evidence (an error shown by the app or an HTTP 500) |
| `lib/analyze.js` | Orchestration; refuses to send evidence that redaction would still change |
| `lib/report.js` | JSON and Markdown |
| `run-local.js` | Behind `npm test`, `test:qa`, `test:uat`, `test:reg` and `test:local`: Playwright, then the analysis; keeps Playwright's exit code |
| `providers/` | `provider.js` (the interface), `mock.js`, `index.js` (choose with `--provider` or `AI_PROVIDER`) |

## Data sent to a provider

- **Text only.** That means the error, call log, an excerpt of the page snapshot with its selection and truncation stated, source snippets, retry history and rule signals.
- **Screenshots** are only flagged as `available` / `recommended`, never attached in this phase.
- **Videos and traces** are listed as present, never sent.
- **Redaction:** all of it is redacted first, and the analyzer checks the request again just before the provider call.

## Adding a real provider (later phase)

1. Implement `FailureAnalysisProvider` (`info`, `analyze(request)`) in `providers/<name>.js`, returning the result shape documented in `providers/provider.js`.
2. Register it in `providers/index.js`.
3. Give it `kind: 'ai'`. Reports then read "AI-generated" instead of "MOCK".

Guardrails and redaction stay in the analyzer, so a provider can't bypass them.
