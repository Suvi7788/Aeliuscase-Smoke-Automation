'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const zlib = require('zlib');

const FIXTURE = path.join(__dirname, 'fixtures', 'synthetic');
const RESULTS = path.join(FIXTURE, 'results.xml');
// Evidence fixture: a page object reached from two steps, two case types, and a real Playwright trace.
const EVIDENCE = path.join(__dirname, 'fixtures', 'evidence');
const EVIDENCE_RESULTS = path.join(EVIDENCE, 'results.xml');
const EVIDENCE_TRACE = path.join(EVIDENCE, 'test-results', 'caseTypes-ledger-PI-Ledger-PI-Ledger-receipt-edit-the-amount-smoke-chromium-retry1', 'trace.zip');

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

/**
 * Writes a ZIP file (deflated entries) for the trace reader tests.
 * @param {string} file
 * @param {Record<string, string|Buffer>} entries
 */
function writeZip(file, entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, content] of Object.entries(entries)) {
    const data = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
    const packed = zlib.deflateRawSync(data);
    const nameBuf = Buffer.from(name, 'utf8');
    const crc = zlib.crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(packed.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, packed);
    centrals.push(central, nameBuf);
    offset += local.length + nameBuf.length + packed.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(entries).length, 8);
  end.writeUInt16LE(Object.keys(entries).length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  fs.writeFileSync(file, Buffer.concat([...locals, cd, end]));
  return file;
}

module.exports = { FIXTURE, RESULTS, EVIDENCE, EVIDENCE_RESULTS, EVIDENCE_TRACE, tempDir, failure, writeZip };
