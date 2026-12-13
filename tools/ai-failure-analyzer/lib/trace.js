'use strict';

const { openZip } = require('./zip');

// Network and browser evidence from a Playwright trace (trace.zip). What is read:
//  - every request's method, host, path (ids masked), query parameter NAMES, status and failure text;
//  - for failed API responses only, the error fields of a JSON body (message, title, errors, ...),
//    shortened; never a full body, never a request body, never a header or cookie;
//  - console errors (not logs or warnings) and uncaught page errors.
// Everything returned still goes through redaction in buildEvidence().

const LIMITS = Object.freeze({
  failedRequests: 15,
  recentApiRequests: 15,
  failedResources: 10,
  consoleErrors: 15,
  pageErrors: 10,
  messageChars: 300,
  errorBodyBytes: 64 * 1024,
  traceEntryBytes: 64 * 1024 * 1024,
});

const STATIC = /\.(?:js|mjs|css|map|png|jpe?g|gif|svg|ico|webp|woff2?|ttf|otf|eot|mp4|webm|html?)$/i;
const NOISE_HOSTS = /(?:^|\.)(?:google\.com|gstatic\.com|googleapis\.com|recaptcha\.net|google-analytics\.com|googletagmanager\.com|doubleclick\.net|clarity\.ms|hotjar\.com|sentry\.io|fonts\.\w+)$/i;
const ERROR_FIELDS = ['message', 'Message', 'error', 'error_description', 'title', 'detail', 'errors', 'Errors', 'errorMessage', 'ErrorMessage', 'exceptionMessage', 'ExceptionMessage'];

function clip(text, max = LIMITS.messageChars) {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max)} …` : s;
}

/** Path segments that identify a record (numbers, GUIDs, long hex or tokens) become {id}. */
function maskPath(pathname) {
  return pathname
    .split('/')
    .map((seg) => (/^\d+$|^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$|^[0-9a-f]{16,}$|^[A-Za-z0-9_-]{24,}$/i.test(seg) ? '{id}' : seg))
    .join('/');
}

/**
 * A URL reduced to what helps a diagnosis: host, masked path, parameter names.
 * The unmasked path is returned separately (rawPath) only for matching against the test's
 * own URL pattern; it is never placed in the evidence.
 */
function sanitizeUrl(url) {
  try {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol)) return { host: null, path: `(${u.protocol.replace(':', '')} URL)`, query: [], rawPath: '' };
    return { host: u.hostname, path: maskPath(u.pathname), query: [...new Set([...u.searchParams.keys()])], rawPath: u.pathname };
  } catch {
    return { host: null, path: '(unparseable URL)', query: [], rawPath: '' };
  }
}

function isApi(entry) {
  if (/\/api\//i.test(entry.rawPath)) return true;
  if (STATIC.test(entry.rawPath)) return false;
  return /json|xml|text\/plain/.test(entry.mimeType || '');
}

/** Error fields of a JSON error body, flattened to one short line. */
function errorMessageFrom(buffer) {
  let body;
  try {
    body = JSON.parse(buffer.toString('utf8'));
  } catch {
    return null;
  }
  if (!body || typeof body !== 'object') return null;
  const parts = [];
  const flatten = (v) => {
    if (v == null) return [];
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') return [String(v)];
    if (Array.isArray(v)) return v.flatMap(flatten);
    if (typeof v === 'object') return Object.entries(v).flatMap(([k, x]) => flatten(x).map((s) => (/^\d+$/.test(k) ? s : `${k}: ${s}`)));
    return [];
  };
  for (const field of ERROR_FIELDS) {
    if (field in body) parts.push(...flatten(body[field]).map((s) => (field === 'errors' || field === 'Errors' ? s : `${field}: ${s}`)));
  }
  if (body.succeeded === false || body.success === false) parts.unshift('succeeded: false');
  return parts.length ? clip(parts.join('; ')) : null;
}

function parseJsonLines(text, onError) {
  const out = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try {
      out.push(JSON.parse(line));
    } catch {
      onError();
    }
  }
  return out;
}

/**
 * Reads a trace.zip.
 * @returns {{ available: boolean, reason?: string, ... }}
 */
function readTrace(tracePath) {
  let zip;
  try {
    zip = openZip(tracePath);
  } catch (err) {
    return { available: false, reason: `the trace could not be read (${err.message})` };
  }
  const networkFiles = zip.names.filter((n) => /(^|\/)(\d+-)?trace\.network$/.test(n));
  const eventFiles = zip.names.filter((n) => /(^|\/)(\d+-)?trace\.trace$/.test(n));
  if (!networkFiles.length && !eventFiles.length) return { available: false, reason: 'the trace contains no browser recording' };

  let badLines = 0;
  const bad = () => {
    badLines += 1;
  };
  const entries = [];
  for (const name of networkFiles) {
    let records;
    try {
      records = parseJsonLines(zip.read(name, LIMITS.traceEntryBytes).toString('utf8'), bad);
    } catch {
      continue;
    }
    for (const r of records) {
      if (r.type !== 'resource-snapshot' || !r.snapshot) continue;
      const s = r.snapshot;
      const res = s.response || {};
      const url = sanitizeUrl(s.request?.url || '');
      const status = typeof res.status === 'number' ? res.status : null;
      entries.push({
        method: s.request?.method || null,
        host: url.host,
        path: url.path,
        query: url.query,
        rawPath: url.rawPath,
        status: status != null && status >= 0 ? status : null,
        statusText: res.statusText || null,
        failure: res._failureText || (status === -1 ? 'request failed' : null),
        mimeType: res.content?.mimeType || null,
        bodyRef: res.content?._sha1 || null,
        bodySize: res.content?.size ?? null,
        time: typeof s._monotonicTime === 'number' ? s._monotonicTime : null,
        durationMs: typeof s.time === 'number' && s.time >= 0 ? Math.round(s.time) : null,
      });
    }
  }

  const consoleErrors = new Map();
  const pageErrors = new Map();
  let consoleResourceErrors = 0;
  let endTime = 0;
  for (const name of eventFiles) {
    let records;
    try {
      records = parseJsonLines(zip.read(name, LIMITS.traceEntryBytes).toString('utf8'), bad);
    } catch {
      continue;
    }
    for (const e of records) {
      const t = e.time ?? e.endTime ?? e.startTime;
      if (typeof t === 'number' && t > endTime) endTime = t;
      if (e.type === 'console' && e.messageType === 'error') {
        // "Failed to load resource" repeats what the network list already shows.
        if (/^Failed to load resource/.test(e.text || '')) {
          consoleResourceErrors += 1;
          continue;
        }
        const text = clip(e.text);
        const at = e.location?.url ? sanitizeUrl(e.location.url) : null;
        const key = text;
        const prev = consoleErrors.get(key);
        if (prev) prev.count += 1;
        else consoleErrors.set(key, { text, source: at?.host ? `${at.host}${at.path}` : null, count: 1 });
      }
      if (e.type === 'event' && e.method === 'pageError') {
        const err = e.params?.error?.error || e.params?.error || {};
        const message = clip(err.message || err.value || 'unknown page error');
        const prev = pageErrors.get(message);
        if (prev) prev.count += 1;
        else pageErrors.set(message, { message, name: err.name || null, count: 1 });
      }
    }
  }
  for (const n of entries) if (n.time && n.time > endTime) endTime = n.time;

  const publicEntry = (n) => {
    const out = { method: n.method, host: n.host, path: n.path, status: n.status, statusText: n.statusText };
    if (n.query.length) out.queryParams = n.query;
    if (n.failure) out.failure = n.failure;
    if (n.durationMs != null) out.durationMs = n.durationMs;
    if (n.time && endTime) out.secondsBeforeTraceEnd = Math.max(0, Math.round((endTime - n.time) / 100) / 10);
    if (n.errorMessage) out.errorMessage = n.errorMessage;
    return out;
  };

  const relevant = entries.filter((n) => !(n.host && NOISE_HOSTS.test(n.host)));
  const failed = relevant.filter((n) => n.failure || (n.status != null && n.status >= 400));
  const api = relevant.filter(isApi);
  for (const n of failed) {
    if (!isApi(n) || !n.bodyRef || !(n.bodySize > 0) || n.bodySize > LIMITS.errorBodyBytes) continue;
    const ref = `resources/${n.bodyRef}`;
    if (!zip.has(ref)) continue;
    try {
      n.errorMessage = errorMessageFrom(zip.read(ref, LIMITS.errorBodyBytes));
    } catch {
      /* unreadable body: no message */
    }
  }

  const failedApi = failed.filter(isApi);
  const failedResources = failed.filter((n) => !isApi(n));
  return {
    available: true,
    // Which logs the trace holds: Playwright writes the network log only when DOM snapshots are on.
    logs: { network: networkFiles.length > 0, browser: eventFiles.length > 0 },
    counts: {
      requests: entries.length,
      ignoredThirdParty: entries.length - relevant.length,
      apiRequests: api.length,
      failedApiRequests: failedApi.length,
      failedResources: failedResources.length,
      consoleErrors: [...consoleErrors.values()].reduce((a, c) => a + c.count, 0),
      consoleResourceErrors,
      pageErrors: [...pageErrors.values()].reduce((a, c) => a + c.count, 0),
      unreadableRecords: badLines,
    },
    failedRequests: failedApi.slice(-LIMITS.failedRequests).map(publicEntry),
    recentApiRequests: api.slice(-LIMITS.recentApiRequests).map(publicEntry),
    failedResources: failedResources.slice(-LIMITS.failedResources).map(publicEntry),
    consoleErrors: [...consoleErrors.values()].slice(0, LIMITS.consoleErrors),
    pageErrors: [...pageErrors.values()].slice(0, LIMITS.pageErrors),
    // Kept for local matching against the test's URL pattern, dropped before the evidence is built.
    _api: api,
    _publicEntry: publicEntry,
  };
}

function compilePattern(expected) {
  if (!expected?.pattern) return null;
  try {
    if (expected.patternKind === 'regex') {
      const m = /^\/(.*)\/([a-z]*)$/s.exec(expected.pattern);
      if (!m || m[1].length > 300) return null;
      return new RegExp(m[1], m[2].replace(/[gy]/g, ''));
    }
    if (expected.patternKind === 'template') {
      const source = expected.pattern.split(/\$\{[^}]*\}/).map((part) => part).join('[^/]+');
      return new RegExp(source);
    }
    const literal = expected.pattern.replace(/^https?:\/\/[^/]+/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(literal);
  } catch {
    return null;
  }
}

/**
 * Was the request the test waited for sent, and what came back?
 * seen: true (in the network log), false (not in the log), null (no log, or the pattern could not be used).
 */
function matchExpected(expectedList, trace) {
  return (expectedList || []).map((exp) => {
    const out = { method: exp.method, pattern: exp.pattern, declaredAt: exp.declaredAt };
    if (!trace?.available) return { ...out, seen: null, note: 'no network log for this attempt' };
    const re = compilePattern(exp);
    if (!re) return { ...out, seen: null, note: 'the URL pattern in the code could not be evaluated' };
    const byPath = trace._api.filter((n) => re.test(n.rawPath));
    const matches = byPath.filter((n) => !exp.method || n.method === exp.method);
    if (matches.length) return { ...out, seen: true, matches: matches.slice(-5).map(trace._publicEntry) };
    const note = byPath.length
      ? `a request to a matching URL was sent with method ${[...new Set(byPath.map((n) => n.method))].join('/')}, not ${exp.method}`
      : 'no request matching this method and URL pattern is in the network log';
    // Requests to the same API area (first two path segments) help spot a renamed endpoint.
    const area = (exp.pattern.match(/api(?:\\?\/)([A-Za-z]+)/i) || [])[1];
    const similar = area ? trace._api.filter((n) => new RegExp(`/api/${area}(/|$)`, 'i').test(n.rawPath)) : [];
    return { ...out, seen: false, note, sameUrlOtherMethod: byPath.slice(-5).map(trace._publicEntry), similarRequests: similar.slice(-8).map(trace._publicEntry) };
  });
}

/** The trace result without its local-only fields. */
function publicTrace(trace) {
  if (!trace) return null;
  const { _api, _publicEntry, ...rest } = trace;
  return rest;
}

// A saved trace summary (trace.summary.json, next to trace.zip) keeps the redacted evidence when the
// raw trace is removed after analysis (run-local.js, KEEP_TRACES=0). It holds only what publicTrace()
// returns, already redacted, plus the expected-request matches made while the trace still existed:
// no URL paths with ids, no headers, cookies or bodies.
const SUMMARY_KIND = 'playwright-trace-summary';
const SUMMARY_VERSION = 1;

function summaryPathFor(tracePath) {
  return tracePath.replace(/\.zip$/i, '.summary.json');
}

/** The summary content for a trace that was read (redactDeep is passed in to keep this module free of policy). */
function traceSummary(trace, expectedRequests, { traceFile, sha1, bytes, redactDeep }) {
  const body = { ...publicTrace(trace), expectedRequests: expectedRequests || [] };
  return {
    kind: SUMMARY_KIND,
    version: SUMMARY_VERSION,
    createdAt: new Date().toISOString(),
    traceFile,
    traceSha1: sha1,
    traceBytes: bytes,
    note: 'Redacted summary of a Playwright trace, written by the failure analyzer. The raw trace may have been removed (KEEP_TRACES=0).',
    ...redactDeep(body).value,
  };
}

/** Reads a saved summary back in the shape readTrace() returns (without the local-only fields). */
function readTraceSummary(file) {
  let data;
  try {
    data = JSON.parse(require('fs').readFileSync(file, 'utf8'));
  } catch (err) {
    return { available: false, reason: `the saved trace summary could not be read (${err.code || err.message})` };
  }
  if (data?.kind !== SUMMARY_KIND || data.version !== SUMMARY_VERSION || !data.counts) return { available: false, reason: 'the saved trace summary has an unknown format' };
  const { kind, version, note, expectedRequests, ...rest } = data;
  return { ...rest, available: true, fromSummary: true, savedExpectedRequests: expectedRequests || [] };
}

/**
 * Expected-request results from a saved summary. They were matched against the code as it was when the
 * summary was written; a pattern that has changed since can't be checked any more (seen: null).
 */
function matchExpectedFromSummary(expectedList, summary) {
  return (expectedList || []).map((exp) => {
    const out = { method: exp.method, pattern: exp.pattern, declaredAt: exp.declaredAt };
    const saved = summary.savedExpectedRequests.find((s) => s.method === exp.method && s.pattern === exp.pattern);
    if (!saved) return { ...out, seen: null, note: 'the raw trace was removed and its saved summary was matched against different code' };
    return { ...saved, declaredAt: exp.declaredAt };
  });
}

module.exports = { readTrace, matchExpected, publicTrace, summaryPathFor, traceSummary, readTraceSummary, matchExpectedFromSummary, SUMMARY_KIND, sanitizeUrl, maskPath, errorMessageFrom, LIMITS };
