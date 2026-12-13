'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { collectArtifacts, resolveAttachment, kindOf, attemptOf } = require('../lib/artifacts');
const { parseJunitFile } = require('../lib/parse-junit');
const { FIXTURE, RESULTS } = require('./helpers');

const root = FIXTURE;
const byTitle = (re) => parseJunitFile(RESULTS).failures.find((f) => re.test(f.title));

test('resolves Windows, relative Linux and absolute Linux paths to the same place', () => {
  const expected = path.join(root, 'test-results', 'x', 'test-failed-1.png');
  assert.equal(resolveAttachment('test-results\\x\\test-failed-1.png', root), expected);
  assert.equal(resolveAttachment('test-results/x/test-failed-1.png', root), expected);
  assert.equal(resolveAttachment('/home/vsts/work/1/s/test-results/x/test-failed-1.png', root), expected);
  assert.equal(resolveAttachment('D:\\agent\\_work\\1\\s\\test-results\\x\\test-failed-1.png', root), expected);
});

test('recognises artifact kinds and retry attempts', () => {
  assert.equal(kindOf('a/test-failed-1.png'), 'screenshot');
  assert.equal(kindOf('a/video.webm'), 'video');
  assert.equal(kindOf('a/error-context.md'), 'pageSnapshot');
  assert.equal(kindOf('a/trace.zip'), 'trace');
  assert.equal(attemptOf('test-results/x-chromium-retry2/trace.zip'), 2);
  assert.equal(attemptOf('test-results/x-chromium/trace.zip'), 0);
});

test('collects Windows-path attachments, finds unlisted files in retry folders and reports missing ones', () => {
  const a = collectArtifacts(byTitle(/Delete note/), root);
  assert.equal(a.trace.path, 'test-results/case-notes-Notes-Delete-note-smoke-chromium-retry1/trace.zip');
  assert.equal(a.video.path, 'test-results/case-notes-Notes-Delete-note-smoke-chromium-retry2/video.webm');
  assert.equal(a.screenshot.attempt, 2, 'latest screenshot is from the last attempt');
  const snapshot = a.items.find((i) => i.kind === 'pageSnapshot');
  assert.equal(snapshot.listedInReport, false, 'error-context.md in -retry1 was found without being listed');
  assert.deepEqual(a.missing, ['test-results/case-notes-Notes-Delete-note-smoke-chromium/missing-file.png']);
});

test('collects artifacts written with absolute Linux paths', () => {
  const a = collectArtifacts(byTitle(/Case number shown/), root);
  assert.ok(a.screenshot?.exists);
  assert.ok(a.pageSnapshot?.exists);
  assert.equal(a.missing.length, 0);
});

test('a failure with no attachments has no artifacts', () => {
  const a = collectArtifacts(byTitle(/Edit party/), root);
  assert.equal(a.items.length, 0);
  assert.equal(a.screenshot, null);
});
