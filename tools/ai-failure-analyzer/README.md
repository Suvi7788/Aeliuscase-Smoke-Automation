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

1. Runs `playwright test` with your arguments: the same Playwright, configuration, reporters and console output as `npx playwright test`. It also keeps a copy of that output in memory, because Playwright prints errors that happen outside tests (global setup, configuration) only to the console.
2. When Playwright ends, **whether the tests passed or failed**, it diagnoses the run as a whole (`lib/execution.js`) and checks that this run wrote a new, readable `results.xml`.
3. It runs the analyzer: tests that ran are classified one by one; if no test results can be used, the report describes the execution failure instead.
4. It exits with **Playwright's exit code**, so a failed test run still fails, in the terminal, in VS Code and in any script.

| Situation | Report (`ai-analysis/analysis.md`) | Exit code |
|---|---|---|
| Tests pass | Test analysis (0 failures); execution `PASSED` | 0 |
| Tests fail | Test analysis of each failure; execution `TESTS_FAILED` | Playwright's (1) |
| Global setup fails, for example the login (`page.waitForURL` timeout, missing `.env` values) | **Execution-only** report: `SETUP_FAILURE`, stage, file and line, error, JUnit status, "no test ran", investigation steps | Playwright's (1) |
| Global teardown fails after the tests | Test analysis plus `TEARDOWN_FAILURE` in the Execution section | Playwright's (1) |
| `playwright.config.js` or a spec file can't be loaded | Execution-only: `CONFIGURATION_ERROR` or `TEST_LOADING_ERROR` with the location | Playwright's |
| `--grep` or a file filter matches no test | Execution-only: `NO_TESTS_RUN` | Playwright's (1) |
| Playwright stops without a readable error | Execution-only: `EXECUTION_CRASH` with the last lines of output | Playwright's |
| No new `results.xml`, or an empty or broken one | Execution-only; the JUnit status says why. **A `results.xml` from an earlier run is never analysed** | Playwright's |
| The analyzer itself fails | A **Failure analysis FAILED** banner; no reports for this run | Playwright's: analyzer errors never change it |
| Ctrl+C | `INTERRUPTED`; the runner tries to analyse what finished. Not covered by the automated tests: on Windows some terminals ask "Terminate batch job?" first, and answering Y also stops the analysis | Playwright's, if it gets that far |

### Execution-level failures

Some failures happen before or outside any test. When global setup fails, Playwright runs no test, writes a `results.xml` with **zero** tests and no error in it, and exits with 1; the error appears only in the console. The report then says so plainly:

- **Playwright execution failed**, category (for example `SETUP_FAILURE`) and failure stage (Global setup)
- file and line (for example `tests/setup/global-setup.js:33`) and the error (`TimeoutError: page.waitForURL: Timeout 30000ms exceeded.`), with the URL pattern it waited for
- whether the JUnit report was usable, and whether any test actually ran
- recommended investigation steps (log in by hand, check `.env.<ENV>`, the site, the login page; `DEBUG=pw:api`)

**No test is given a category** (automation issue, application defect, ...) when no test ran. Execution categories are separate from test categories: `PASSED`, `TESTS_FAILED`, `SETUP_FAILURE`, `TEARDOWN_FAILURE`, `CONFIGURATION_ERROR`, `TEST_LOADING_ERROR`, `NO_TESTS_RUN`, `EXECUTION_ERROR`, `INTERRUPTED`, `EXECUTION_CRASH`.

What is stored: only the error block(s) Playwright printed outside tests (and for a crash, the last 40 lines), **redacted** (including `TEST_USERNAME` / `TEST_PASSWORD` read from `.env.<ENV>` purely to remove them) and with absolute paths made relative. The full console output is never written to disk.

Each run also writes `ai-analysis/last-run.json`: Playwright's exit code and arguments, the `ENV`, the start and end times, the execution category and stage, and whether the analysis `completed` (mode `tests` or `execution-only`) or `failed`.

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
| `analysis.md` | Read this one. In order: execution summary; failure groups (case types, common failing location, the steps that reached it, differences, whether the failures are likely connected, evidence coverage and shared HTTP failures); evidence availability by test (trace, network, console, HTTP failures, missing evidence and why); each failure (location, failing step, call path, expected request, artifacts); then per group the source code, API and network evidence, browser errors, confirmed facts and observations, possible explanations (marked unconfirmed), recommended next investigation and missing evidence; finally limitations |
| `analysis.json` | The same, for scripts and later phases (schema 4: `groups[].context`, `groups[].diagnosis`, `groups[].evidence`, `groups[].evidenceCoverage`, `failures[].code`, `failures[].diagnostics`, `evidenceAvailability`, `traceSummaries`) |
| `last-run.json` | Written by the npm test commands: the outcome of the last run and its analysis, and what happened to the traces (`traceRetention`) |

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

### Evidence and diagnosis

For each failure group the report collects, for its representative test:

- **Source code** along the call path from the stack (spec step, page-object methods, helpers), each snippet kept inside its own test or method, with the selectors, assertions and network waits in it. A page-object method called on the failing line but not on the stack (for example `expect(ledger.totalCell())`) is shown too. The **failing step** is reported separately from the line the test is declared on.
- **The request the code was waiting for**, when it waited for one: the HTTP method and URL pattern passed to the wait, and where they were passed in.
- **API and network** activity from the test's trace, when there is one: method, host, path (record ids masked as `{id}`), parameter names, status, failure text, and for failed API calls the error fields of the response (`message`, `errors`, `title`...). Whether the expected request was sent, sent with another method, or not sent, and requests to the same API area.
- **Browser**: console errors, uncaught page errors, failed resources, and alert, warning and validation messages from the page snapshot.
- **Diagnosis**: confirmed facts, observations, possible explanations (each marked unconfirmed, with what it rests on), recommended next steps and missing evidence. It never changes the category: classification stays with the rules and guardrails.

**Network and console evidence needs a trace.** `playwright.config.js` uses `trace: { mode: 'retain-on-first-failure', screenshots: false }`: every test's first attempt is recorded, the trace is kept only if that attempt fails, and retries are not recorded. So a failed test has exactly one trace, from its first failure, with or without retries, and a passed test leaves none. Retries, screenshots and videos are unchanged.

The analyzer reads, for every failed test, the trace of its earliest failed attempt that has one. Traces from runs made with other settings still work: `on-first-retry` (retry 1) and `on` or `retain-on-failure` (attempt 0 is used, later attempts are only listed, never mixed in). When a test has no trace, the report says why (not recorded, listed but deleted, unreadable, no network log). To trace a single test by hand: `npm run test:uat -- tests/caseTypes/books.spec.js:77 --trace on`.

### Keeping or removing raw traces (`KEEP_TRACES`)

A raw `trace.zip` is a full recording: request and response bodies, request headers (including the session cookie or token) and DOM snapshots with case data. The reports only ever contain the redacted summary. The raw file stays in `test-results/`, and Playwright's HTML report keeps a copy in `playwright-report/data/`; both folders are git-ignored.

| `KEEP_TRACES` | After `npm run test:*` |
|---|---|
| not set, `1`, `true`, `yes` (default) | raw traces kept |
| `0`, `false`, `no` | after a **successful** analysis, each analysed trace is replaced by a redacted `trace.summary.json` next to it, and its HTML-report copy is removed. A later analysis of the same results reads the summary |

A trace is never removed when the analysis fails or is skipped, when its summary could not be written or read back, when the file changed after it was summarised (SHA-1 check), or when it lies outside `test-results/`. Traces of flaky tests (failed, then passed on retry) are not analysed and are kept. `last-run.json` lists what was removed and what was kept and why. CI runs Playwright directly, not through these scripts, so `KEEP_TRACES` doesn't apply there: the pipeline uploads `test-results/` (with the raw traces of failed tests) as an artifact.

```powershell
$env:KEEP_TRACES = "0"; npm run test:uat -- --grep "@smoke"; Remove-Item Env:KEEP_TRACES
```

For groups, every member's call path is compared: the report says whether they failed at the same line, through the same steps, waiting for the same request, and for which case types (the `[PI]`, `[WCAB]` labels in test titles). Sharing an error message is never taken as proof of a shared cause.

## How it works

```
results.xml -> parse -> artifacts -> rules -> groups -> evidence (redacted) -> provider -> guardrails -> reports
```

| File | Role |
|---|---|
| `lib/parse-junit.js` | Failures, retries ("Retry #N" blocks), stdout, attachment paths and flaky tests |
| `lib/artifacts.js` | Screenshot, page snapshot, trace (earliest failed attempt), saved trace summary and video for each failure, including `-retryN` folders; Windows, Linux and absolute paths |
| `lib/rules.js` | Pattern-based signals: each points at a category with a weight |
| `lib/cluster.js` | Groups the same error (values, URLs and numbers ignored); a group with 5+ tests across 3+ spec files counts as widespread |
| `lib/evidence.js` | Text evidence for one test per group: error, call log, relevant page-snapshot lines and page messages, retry history; brings in the modules below |
| `lib/source.js` | Call path from the stack, snippets within the enclosing function, selectors, assertions, network waits, related helpers, the expected request |
| `lib/trace.js`, `lib/zip.js` | Reads a Playwright `trace.zip` (no extra dependency): requests, statuses, short error messages, console and page errors; never headers, cookies or request bodies. Writes and reads the redacted `trace.summary.json` |
| `lib/trace-evidence.js` | Per failed test: the first failed attempt's trace (or its saved summary), network and console availability with reasons, HTTP failures; per group: evidence coverage |
| `lib/trace-retention.js` | `KEEP_TRACES`: removes verified, analysed raw traces after a successful analysis |
| `lib/diagnosis.js` | Facts, observations, unconfirmed explanations, next steps and missing evidence |
| `lib/group-context.js` | What a failure group's tests share and where they differ; a cautious connection assessment |
| `lib/redact.js` | Removes credentials, tokens (including OAuth `access_token`/`refresh_token` keys), whole cookie and authorization headers, emails, phone numbers, SSNs, card numbers and the pipeline's own credential values |
| `lib/guardrails.js` | Same rules for every provider: below 0.6 is UNKNOWN; close scores are UNKNOWN; an application defect needs 0.75 **and** direct evidence (an error shown by the app or an HTTP 500) |
| `lib/analyze.js` | Orchestration; refuses to send evidence that redaction would still change |
| `lib/execution.js` | Run-level diagnosis from Playwright's exit code, console output and JUnit status: global setup and teardown, configuration, test loading, no tests, crashes |
| `lib/report.js` | JSON and Markdown |
| `run-local.js` | Behind `npm test`, `test:qa`, `test:uat`, `test:reg` and `test:local`: Playwright, then the analysis; keeps Playwright's exit code |
| `providers/` | `provider.js` (the interface), `mock.js`, `index.js` (choose with `--provider` or `AI_PROVIDER`) |

## Data sent to a provider

- **Text only.** That means the error, call log, an excerpt of the page snapshot with its selection and truncation stated, source snippets and the call path, the network and browser summary, the diagnosis, the group context, retry history and rule signals.
- **Screenshots** are only flagged as `available` / `recommended`, never attached in this phase.
- **Videos and traces** are never sent. A trace is read locally for the network and browser summary only: request method, host, masked path, parameter names (not values), status, failure text, the error fields of failed API responses, console errors and page errors. Headers, cookies, request bodies and successful response bodies are never read.
- **Redaction:** all of it is redacted first, and the analyzer checks the request again just before the provider call.

## Adding a real provider (later phase)

1. Implement `FailureAnalysisProvider` (`info`, `analyze(request)`) in `providers/<name>.js`, returning the result shape documented in `providers/provider.js`.
2. Register it in `providers/index.js`.
3. Give it `kind: 'ai'`. Reports then read "AI-generated" instead of "MOCK".

Guardrails and redaction stay in the analyzer, so a provider can't bypass them.
