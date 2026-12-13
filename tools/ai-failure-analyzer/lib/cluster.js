'use strict';

const crypto = require('crypto');

// Groups failures that failed the same way, so one analysis covers the whole group (and an
// outage that fails 100 tests costs one provider call, not 100).

/** The shape of an error with the run-specific parts (values, numbers, ids, paths) removed. */
function signatureOf(failure) {
  const lines = String(failure.error || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const headline = lines[0] || '(no error message)';
  const locator = lines.find((l) => /^Locator:/.test(l)) || '';
  const normalise = (s) =>
    s
      .replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s"'`)]+/gi, '<url>') // URLs first: they contain slashes
      .replace(/(["'`])(?:(?!\1).)*\1/g, '"…"') // quoted values
      .replace(/(^|[\s(,:])\/(?:[^/\n\\]|\\.)+\/[gimsuy]*(?=[\s),}]|$)/g, '$1/…/') // regex literals
      .replace(/[A-Za-z]:\\[^\s]+|\/[\w.-]+(?:\/[\w.-]+)+/g, '<path>')
      .replace(/\b[0-9a-f]{8,}\b/gi, '<id>')
      .replace(/\d+/g, 'N')
      .replace(/\s+/g, ' ')
      .trim();
  return `${normalise(headline)}${locator ? ` | ${normalise(locator)}` : ''}`;
}

/**
 * @param {Array} failures  each with .error and .file
 * @returns {Array<{ id, signature, members: Array, files: string[], widespread: boolean }>}
 */
function groupFailures(failures, { widespreadMinTests = 5, widespreadMinFiles = 3 } = {}) {
  const groups = new Map();
  for (const f of failures) {
    const signature = signatureOf(f);
    if (!groups.has(signature)) groups.set(signature, []);
    groups.get(signature).push(f);
  }
  return [...groups.entries()]
    .map(([signature, members]) => {
      const files = [...new Set(members.map((m) => m.file))];
      return {
        id: crypto.createHash('sha1').update(signature).digest('hex').slice(0, 10),
        signature,
        members,
        files,
        // The same error in many unrelated spec files points at something shared: the environment.
        widespread: members.length >= widespreadMinTests && files.length >= widespreadMinFiles,
      };
    })
    .sort((a, b) => b.members.length - a.members.length || a.signature.localeCompare(b.signature));
}

module.exports = { groupFailures, signatureOf };
