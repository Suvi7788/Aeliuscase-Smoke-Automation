'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const FIXTURE = path.join(__dirname, 'fixtures', 'synthetic');
const RESULTS = path.join(FIXTURE, 'results.xml');

const created = [];

/** A new temporary folder, removed when the test file's process ends. */
function tempDir(prefix = 'ai-analyzer-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  created.push(dir);
  return dir;
}

process.on('exit', () => {
  for (const dir of created) {
    try {
      // Links (npm-scripts.test.js links node_modules and tools) are removed as links, never followed.
      for (const name of fs.readdirSync(dir)) {
        const entry = path.join(dir, name);
        if (fs.lstatSync(entry).isSymbolicLink()) fs.unlinkSync(entry);
      }
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // already gone, or in use: leave it to the system's temp clean-up
    }
  }
});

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
