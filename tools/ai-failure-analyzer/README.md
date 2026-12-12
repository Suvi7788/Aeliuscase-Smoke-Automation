# AI failure analyzer

Reads Playwright's `results.xml`, collects each failure's evidence, and classifies every failure as an **automation issue**, **application defect**, **test data issue**, **environment issue** or **unknown**. It writes `ai-analysis/analysis.json` and `ai-analysis/analysis.md`.

It doesn't touch the Playwright tests or their configuration, and it never fails a build unless you pass `--strict`.

**Phase 1:** only the `mock` provider exists. Classifications come from local rules, and every report says **MOCK** at the top. No AI model is called and no data leaves the machine.

## Usage

```bash
npm run analyze:failures                 # results.xml -> ai-analysis/
npm run test:analyzer                    # unit tests (node:test)

node tools/ai-failure-analyzer/cli.js --results results.xml --artifacts . --out ai-analysis
node tools/ai-failure-analyzer/cli.js --help
```

In CI, download the `test-results` artifact next to `results.xml`, or point `--artifacts` at the folder that holds `test-results/`. The analyzer handles both Windows and Linux attachment paths.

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
