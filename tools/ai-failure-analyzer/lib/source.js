'use strict';

const fs = require('fs');
const path = require('path');

// Source-code evidence for one failure, read from the local checkout:
//  - the call path through the project's own code, from the stack (spec, page objects, helpers);
//  - a short snippet around each of those lines, with the enclosing test or method named;
//  - the selectors, assertions and network waits in those snippets;
//  - the request the code was waiting for (HTTP method and URL pattern), when it waited for one.
// Only small windows of each file are read into the evidence, never whole files.

const LIMITS = Object.freeze({
  frames: 6, // project frames kept in the call path
  snippets: 4, // of which shown as code
  testBefore: 8,
  testAfter: 4,
  otherBefore: 6,
  otherAfter: 4,
  lineChars: 200,
  totalChars: 9000,
  functionSearchLines: 150,
  itemsPerList: 8,
  relatedHelpers: 2, // project methods called on the failing test line but not on the stack
  helperLines: 12,
});

// Playwright and JavaScript calls that are never project helpers.
const NOT_HELPERS = new Set(['expect', 'toHaveText', 'toHaveValue', 'toHaveCount', 'toBeVisible', 'toBeHidden', 'toBe', 'toEqual', 'toContain', 'toMatch', 'toBeTruthy', 'toBeFalsy', 'toHaveURL', 'toHaveAttribute', 'toBeCloseTo', 'toBeGreaterThan', 'toBeLessThan', 'toBeDefined', 'toBeUndefined', 'toBeEnabled', 'toBeDisabled', 'toBeChecked', 'toContainText', 'not', 'soft', 'poll', 'locator', 'getByRole', 'getByText', 'getByLabel', 'getByPlaceholder', 'getByTestId', 'getByTitle', 'filter', 'first', 'last', 'nth', 'click', 'fill', 'type', 'press', 'check', 'hover', 'waitFor', 'goto', 'innerText', 'textContent', 'inputValue', 'count', 'all', 'allInnerTexts', 'map', 'filter', 'find', 'some', 'every', 'includes', 'join', 'push', 'then', 'catch', 'replace', 'trim', 'test', 'String', 'Number', 'toString', 'slice', 'split', 'log', 'step', 'waitForResponse', 'waitForRequest', 'waitForURL', 'waitForTimeout', 'json', 'ok', 'status', 'url']);

const PROJECT_DIRS = ['tests', 'pages', 'utils', 'helpers', 'fixtures', 'config', 'data', 'support', 'lib', 'src'];
const FRAME = /^at\s+(?:(?:async\s+)?(.+?)\s+\()?((?:file:\/\/\/?)?(?:[A-Za-z]:)?[^():]*?\.[cm]?[jt]sx?):(\d+)(?::(\d+))?\)?\s*$/;
const METHOD_LITERAL = /['"`](GET|POST|PUT|PATCH|DELETE)['"`]/;
const REGEX_LITERAL = /\/(?:\\.|[^/\\\n])*\\\/(?:\\.|[^/\\\n])*\/[dgimsuy]*/;
const URL_STRING = /['"`](\/?api\/[^'"`\s]+|https?:\/\/[^'"`\s]+)['"`]/;
const REGEXP_TEMPLATE = /new RegExp\(\s*`([^`]+)`/;
const NETWORK_WAIT = /\b(waitForResponse|waitForRequest|waitForEvent\(\s*['"](?:response|request)['"]|route\(|waitForURL|waitForNavigation)\b/;
const SELECTOR = /\b(?:locator|getByRole|getByText|getByLabel|getByPlaceholder|getByTestId|getByTitle|getByAltText|frameLocator)\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)/g;

function toPosix(p) {
  return String(p).replace(/\\/g, '/');
}

const fileCache = new Map();
function readLines(abs) {
  if (fileCache.has(abs)) return fileCache.get(abs);
  let lines = null;
  try {
    lines = fs.readFileSync(abs, 'utf8').split(/\r?\n/);
  } catch {
    lines = null;
  }
  fileCache.set(abs, lines);
  return lines;
}

/**
 * Repository-relative path of a stack-frame file, or null when it is not project code.
 * Absolute paths under sourceRoot are made relative; absolute paths from another machine (a CI
 * agent) are re-rooted on the first known project folder; relative paths are Playwright's, which
 * are relative to testDir.
 */
function toRepoPath(rawPath, sourceRoot, testDir) {
  let p = toPosix(rawPath).replace(/^file:\/\/\/?/, '');
  if (/node_modules\/|^node:|^internal\//.test(p)) return null;
  const isAbsolute = /^[A-Za-z]:\//.test(p) || p.startsWith('/');
  if (isAbsolute) {
    const root = toPosix(path.resolve(sourceRoot)).replace(/\/$/, '');
    if (p.toLowerCase().startsWith(`${root.toLowerCase()}/`)) return p.slice(root.length + 1);
    const m = new RegExp(`^.*?/((?:${PROJECT_DIRS.join('|')})/.*)$`).exec(p);
    return m ? m[1] : null;
  }
  p = path.posix.normalize(path.posix.join(toPosix(testDir), p));
  return p.startsWith('../') ? null : p;
}

function roleOf(file, testDir) {
  const dir = `${toPosix(testDir).replace(/\/$/, '')}/`;
  if (file.startsWith(dir) && /\.(spec|test)\.[cm]?[jt]sx?$/.test(file)) return 'test';
  if (/^pages\//.test(file) || /(Page|Section|Component|Dialog)\.[cm]?[jt]s$/.test(file)) return 'page-object';
  return 'helper';
}

/**
 * Project frames from a failure's stack, innermost first, without duplicates.
 * Playwright prints the failing location twice ("at ..\pages\X.js:151" and the full frame):
 * both become one frame, keeping the function name.
 */
function parseFrames(stack, { sourceRoot = process.cwd(), testDir = 'tests' } = {}) {
  const frames = [];
  const byKey = new Map();
  for (const raw of stack || []) {
    const m = FRAME.exec(String(raw).trim());
    if (!m) continue;
    const file = toRepoPath(m[2], sourceRoot, testDir);
    if (!file) continue;
    const line = Number(m[3]);
    const fn = m[1] && !/^(Object\.<anonymous>|<anonymous>)$/.test(m[1]) ? m[1].replace(/^async\s+/, '') : null;
    const key = `${file}:${line}`;
    if (byKey.has(key)) {
      if (fn && !byKey.get(key).function) byKey.get(key).function = fn;
      continue;
    }
    const frame = { file, line, column: m[4] ? Number(m[4]) : null, function: fn, role: roleOf(file, testDir) };
    byKey.set(key, frame);
    frames.push(frame);
  }
  return frames.slice(0, LIMITS.frames);
}

function indentOf(text) {
  return /^\s*/.exec(text)[0].replace(/\t/g, '    ').length;
}

/** The test, method or function a line sits in: its name and line, searching upwards. */
function enclosingFunction(lines, lineNo) {
  const target = lines[lineNo - 1];
  if (target == null) return null;
  const targetIndent = indentOf(target);
  for (let n = lineNo - 1; n >= 1 && n >= lineNo - LIMITS.functionSearchLines; n -= 1) {
    const text = lines[n - 1];
    if (!text.trim() || indentOf(text) >= targetIndent) continue;
    let m;
    if ((m = /^\s*(?:test|it)(?:\.(?:only|skip|fixme|fail|slow))?\s*\(\s*(?:\w+\()?\s*(['"`])((?:(?!\1).)*)\1/.exec(text))) return { kind: 'test', name: m[2], line: n };
    if ((m = /^\s*(?:await\s+)?test\.step\s*\(\s*(['"`])((?:(?!\1).)*)\1/.exec(text))) return { kind: 'step', name: m[2], line: n };
    if ((m = /^\s*(?:export\s+)?(?:async\s+)?function\s*\*?\s*([\w$]+)\s*\(/.exec(text))) return { kind: 'function', name: m[1], line: n };
    if ((m = /^\s*(?:export\s+)?(?:const|let|var)\s+([\w$]+)\s*=\s*(?:async\s*)?(?:function\b|\([^)]*\)\s*=>|[\w$]+\s*=>)/.exec(text))) return { kind: 'function', name: m[1], line: n };
    if ((m = /^\s*(?:static\s+)?(?:async\s+)?(?:get\s+|set\s+)?(?!(?:if|for|while|switch|catch|return|await|function|new)\b)([\w$]+)\s*\([^)]*\)\s*\{\s*$/.exec(text))) return { kind: 'method', name: m[1], line: n };
    if ((m = /^\s*(?:test\.)?describe(?:\.\w+)?\s*\(\s*(?:\w+\()?\s*(['"`])((?:(?!\1).)*)\1/.exec(text))) return { kind: 'describe', name: m[2], line: n };
  }
  return null;
}

function clip(text) {
  return text.length > LIMITS.lineChars ? `${text.slice(0, LIMITS.lineChars)} …` : text;
}

/** Last line of the function declared at fnLine: the first later non-blank line indented no deeper than the declaration. */
function functionEnd(lines, fnLine) {
  const indent = indentOf(lines[fnLine - 1]);
  for (let n = fnLine + 1; n <= lines.length; n += 1) {
    const text = lines[n - 1];
    if (text.trim() && indentOf(text) <= indent) return n;
  }
  return lines.length;
}

/**
 * Numbered snippet around `line`, kept inside its enclosing test or function so neighbouring code
 * (the next method, the previous test) does not leak in. The declaration line is shown even when
 * it is above the window.
 */
function renderSnippet(lines, line, before, after, fn) {
  const start = fn ? fn.line : 1;
  const end = fn ? functionEnd(lines, fn.line) : lines.length;
  const from = Math.max(start, line - before);
  const to = Math.min(end, line + after);
  const out = [];
  const row = (n) => `${n === line ? '>' : ' '} ${String(n).padStart(4)} | ${clip(lines[n - 1])}`;
  if (fn && fn.line < from) {
    out.push(row(fn.line));
    if (fn.line < from - 1) out.push('        | …');
  }
  for (let n = from; n <= to; n += 1) out.push(row(n));
  return { code: out.join('\n'), from, to };
}

function uniq(list, max = LIMITS.itemsPerList) {
  return [...new Set(list)].slice(0, max);
}

/** Selectors, assertions and network waits in a range of lines. */
function codeFacts(lines, from, to) {
  const window = lines.slice(from - 1, to);
  const selectors = [];
  const assertions = [];
  const networkWaits = [];
  for (const l of window) {
    for (const m of l.matchAll(SELECTOR)) selectors.push(clip(m[0]));
    if (/\bexpect(\.soft|\.poll)?\s*\(/.test(l)) assertions.push(clip(l.trim()));
    if (NETWORK_WAIT.test(l)) networkWaits.push(clip(l.trim()));
  }
  return { selectors: uniq(selectors), assertions: uniq(assertions), networkWaits: uniq(networkWaits) };
}

/** HTTP method and URL pattern written on one line of code, e.g. this.save(form, 'PUT', /\/api\/X$/). */
function requestOnLine(text) {
  const method = METHOD_LITERAL.exec(text)?.[1] || null;
  let pattern = null;
  let kind = null;
  let m;
  if ((m = REGEXP_TEMPLATE.exec(text))) {
    pattern = m[1];
    kind = 'template';
  } else if ((m = REGEX_LITERAL.exec(text))) {
    pattern = m[0];
    kind = 'regex';
  } else if ((m = URL_STRING.exec(text))) {
    pattern = m[1];
    kind = 'string';
  }
  return method || pattern ? { method, pattern, patternKind: kind } : null;
}

/**
 * The request(s) the failing code was waiting for. Only looked for when the failure is a network
 * wait (in the error or in the innermost frame's code): the method and pattern are usually passed
 * in by a caller, so every frame's own line is read, innermost first.
 */
function expectedRequests(frames, errorText, snippetsByFrame) {
  // A wait anywhere in the innermost function counts: the failure may be a few lines after it
  // (for example an assertion that the response arrived), outside the snippet window.
  const waited = /waitForResponse|waitForRequest|waitForEvent/.test(errorText) || snippetsByFrame.some((s) => (s.functionWaits || s.facts.networkWaits).some((w) => /waitForResponse|waitForRequest/.test(w)));
  if (!waited) return [];
  let method = null;
  let pattern = null;
  let patternKind = null;
  let declaredAt = null;
  for (const s of snippetsByFrame) {
    const r = requestOnLine(s.lines[s.frame.line - 1] || '');
    if (!r) continue;
    if (!method && r.method) method = r.method;
    if (!pattern && r.pattern) {
      pattern = r.pattern;
      patternKind = r.patternKind;
      declaredAt = `${s.frame.file}:${s.frame.line}`;
    }
    if (method && pattern) break;
  }
  if (!method && !pattern) return [];
  return [{ method, pattern, patternKind, declaredAt }];
}

/** Project files a spec imports with require() or import, as repository paths. */
function importedProjectFiles(specFile, lines) {
  const dir = path.posix.dirname(specFile);
  const out = [];
  for (const l of lines) {
    for (const m of l.matchAll(/(?:require\(\s*|from\s+|import\s*\(\s*)['"](\.{1,2}\/[^'"]+)['"]/g)) {
      let rel = path.posix.normalize(path.posix.join(dir, m[1]));
      if (!/\.[cm]?[jt]s$/.test(rel)) rel += '.js';
      if (!rel.startsWith('../')) out.push(rel);
    }
  }
  return [...new Set(out)];
}

/**
 * Project methods called on the failing test line that are not on the stack, e.g. the
 * `ledger.totalCell()` inside `expect(ledger.totalCell()).toHaveText(...)`: the assertion ran in
 * the spec, but the selector it checked is defined in the page object. Only files the spec
 * imports are searched.
 */
function relatedHelpers(failingFrame, specLines, onStack, sourceRoot) {
  const text = specLines[failingFrame.line - 1] || '';
  const names = [...text.matchAll(/\.\s*([A-Za-z_$][\w$]*)\s*\(/g)].map((m) => m[1]).filter((n) => !NOT_HELPERS.has(n));
  if (!names.length) return [];
  const found = [];
  for (const file of importedProjectFiles(failingFrame.file, specLines)) {
    const lines = readLines(path.join(sourceRoot, ...file.split('/')));
    if (!lines) continue;
    for (const name of names) {
      const at = lines.findIndex((l) => new RegExp(`^\\s*(?:static\\s+)?(?:async\\s+)?(?:get\\s+)?${name.replace(/\$/g, '\\$')}\\s*\\([^)]*\\)\\s*\\{`).test(l));
      if (at < 0) continue;
      // Already on the stack (a frame falls inside its body): its code is shown with that frame.
      const end = functionEnd(lines, at + 1);
      if (onStack.some((f) => f.file === file && f.line >= at + 1 && f.line <= end)) continue;
      found.push({ file, line: at + 1, name, lines });
      if (found.length >= LIMITS.relatedHelpers) return found;
    }
  }
  return found;
}

/**
 * @param {object} failure  from parseJunit (uses .stack, .file, .line, .error, .callLog)
 * @param {object} options  { sourceRoot, testDir }
 */
function collectSourceEvidence(failure, { sourceRoot = process.cwd(), testDir = 'tests' } = {}) {
  const frames = parseFrames(failure.stack, { sourceRoot, testDir });
  const specFile = `${toPosix(testDir)}/${failure.file}`;
  const unavailable = [];

  // Without a project frame for the spec (an assertion failing directly in the test), the
  // JUnit location of the test is the best place to look.
  const testFrame = frames.find((f) => f.role === 'test');
  const targets = frames.length ? [...frames] : [];
  if (!testFrame && failure.line) targets.push({ file: specFile, line: failure.line, column: null, function: null, role: 'test', fromJunit: true });

  const withCode = [];
  for (const frame of targets) {
    const lines = readLines(path.join(sourceRoot, ...frame.file.split('/')));
    if (!lines) {
      unavailable.push(`${frame.file} could not be read from the local checkout`);
      continue;
    }
    if (frame.line > lines.length) {
      unavailable.push(`${frame.file}:${frame.line} is past the end of the local file (the code may have changed since the run)`);
      continue;
    }
    const fn = enclosingFunction(lines, frame.line);
    const isTest = frame.role === 'test';
    const { code, from, to } = renderSnippet(lines, frame.line, isTest ? LIMITS.testBefore : LIMITS.otherBefore, isTest ? LIMITS.testAfter : LIMITS.otherAfter, fn);
    const functionWaits = fn ? codeFacts(lines, fn.line, functionEnd(lines, fn.line)).networkWaits : [];
    withCode.push({ frame, lines, fn, code, facts: codeFacts(lines, from, to), functionWaits });
  }

  // Helper methods the failing test line calls, when they are not on the stack themselves.
  const failingSpec = withCode.find((s) => s.frame.role === 'test');
  const helpers = failingSpec ? relatedHelpers(failingSpec.frame, failingSpec.lines, targets, sourceRoot) : [];
  for (const h of helpers) {
    const end = Math.min(functionEnd(h.lines, h.line), h.line + LIMITS.helperLines);
    const { code, from, to } = renderSnippet(h.lines, h.line, 0, end - h.line, { kind: 'method', name: h.name, line: h.line });
    withCode.push({ frame: { file: h.file, line: h.line, function: h.name, role: 'related-helper' }, lines: h.lines, fn: { kind: 'method', name: h.name, line: h.line }, code, facts: codeFacts(h.lines, from, to) });
  }

  const errorText = `${failure.error || ''}\n${failure.callLog || ''}`;
  const expected = expectedRequests(targets, errorText, withCode);

  let budget = LIMITS.totalChars;
  const snippets = [];
  for (const s of withCode.slice(0, LIMITS.snippets + helpers.length)) {
    if (s.code.length > budget) {
      unavailable.push(`snippet for ${s.frame.file}:${s.frame.line} left out: source evidence limit reached`);
      continue;
    }
    budget -= s.code.length;
    snippets.push({
      file: s.frame.file,
      line: s.frame.line,
      role: s.frame.role,
      function: s.frame.function || (s.fn ? s.fn.name : null),
      enclosing: s.fn ? { kind: s.fn.kind, name: s.fn.name, line: s.fn.line } : null,
      code: s.code,
      selectors: s.facts.selectors,
      assertions: s.facts.assertions,
      networkWaits: s.facts.networkWaits,
      fromJunitLocation: Boolean(s.frame.fromJunit),
    });
  }

  const callPath = targets.map((f) => {
    const s = withCode.find((x) => x.frame === f);
    return { file: f.file, line: f.line, role: f.role, function: f.function || (s?.fn ? s.fn.name : null) };
  });
  const failingTest = testFrame || targets.find((f) => f.role === 'test') || null;
  return {
    testDeclaration: { file: specFile, line: failure.line ?? null },
    failingTestLine: failingTest ? { file: failingTest.file, line: failingTest.line } : null,
    failingLocation: callPath[0] || null,
    callPath,
    snippets,
    relatedHelpers: helpers.map((h) => ({ file: h.file, line: h.line, function: h.name })),
    expectedRequests: expected,
    unavailable,
  };
}

/** "BooksSection.save (pages/x.js:151) <- editReceiptAmount (pages/x.js:240) <- test (tests/y.spec.js:85)" */
function describeCallPath(callPath) {
  return callPath.map((f) => `${f.function || (f.role === 'test' ? 'test' : '(anonymous)')} (${f.file}:${f.line})`).join(' <- ');
}

module.exports = { collectSourceEvidence, parseFrames, toRepoPath, enclosingFunction, requestOnLine, codeFacts, describeCallPath, LIMITS };
