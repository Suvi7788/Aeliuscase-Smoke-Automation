'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const FIXTURE = path.join(__dirname, 'fixtures', 'synthetic');
const RESULTS = path.join(FIXTURE, 'results.xml');

function tempDir(prefix = 'ai-analyzer-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

/** A failure record in the shape parseJunit() produces, for rule and guardrail tests. */
function failure(overrides = {}) {
  return {
    id: 'test0000001',
    title: 'Sample › test @smoke',
    file: 'sample.spec.js',
    line: 10,
    tags: ['@smoke'],
    durationSec: 1,
    stdout: '',
    stderr: '',
    attachments: [],
    error: '',
    callLog: '',
    stack: [],
    attempts: [],
    retries: 0,
    ...overrides,
  };
}

module.exports = { FIXTURE, RESULTS, tempDir, failure };
