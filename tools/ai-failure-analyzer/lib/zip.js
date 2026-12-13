'use strict';

const fs = require('fs');
const zlib = require('zlib');

// Minimal read-only ZIP reader for Playwright trace files (stored and deflated entries, no ZIP64).
// Kept in-house so reading a trace needs no extra dependency. Sizes are capped so a huge or
// hostile archive cannot exhaust memory.

const LIMITS = Object.freeze({
  maxArchiveBytes: 300 * 1024 * 1024,
  maxEntryBytes: 64 * 1024 * 1024,
});

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;

/**
 * Opens a ZIP file.
 * @returns {{ names: string[], has(name): boolean, read(name, maxBytes?): Buffer }}
 * @throws when the file is not a ZIP, uses ZIP64 or is larger than the limits
 */
function openZip(file, limits = LIMITS) {
  const size = fs.statSync(file).size;
  if (size > limits.maxArchiveBytes) throw new Error(`archive is ${size} bytes, over the ${limits.maxArchiveBytes}-byte limit`);
  const buf = fs.readFileSync(file);
  if (buf.length < 22) throw new Error('not a ZIP archive');

  let eocd = -1;
  for (let i = buf.length - 22, min = Math.max(0, buf.length - 65557); i >= min; i -= 1) {
    if (buf.readUInt32LE(i) === EOCD) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('not a ZIP archive');
  const count = buf.readUInt16LE(eocd + 10);
  const offset = buf.readUInt32LE(eocd + 16);
  if (count === 0xffff || offset === 0xffffffff) throw new Error('ZIP64 archives are not supported');

  const entries = new Map();
  let p = offset;
  for (let n = 0; n < count; n += 1) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== CENTRAL) throw new Error('damaged ZIP central directory');
    const method = buf.readUInt16LE(p + 10);
    const compressedSize = buf.readUInt32LE(p + 20);
    const uncompressedSize = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOffset = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    entries.set(name, { method, compressedSize, uncompressedSize, localOffset });
    p += 46 + nameLen + extraLen + commentLen;
  }

  function read(name, maxBytes = limits.maxEntryBytes) {
    const e = entries.get(name);
    if (!e) throw new Error(`no entry ${name}`);
    if (e.uncompressedSize > maxBytes) throw new Error(`entry ${name} is ${e.uncompressedSize} bytes, over the ${maxBytes}-byte limit`);
    const at = e.localOffset;
    if (buf.readUInt32LE(at) !== LOCAL) throw new Error(`damaged ZIP entry ${name}`);
    const start = at + 30 + buf.readUInt16LE(at + 26) + buf.readUInt16LE(at + 28);
    const data = buf.subarray(start, start + e.compressedSize);
    if (e.method === 0) return Buffer.from(data);
    if (e.method === 8) return zlib.inflateRawSync(data, { maxOutputLength: maxBytes });
    throw new Error(`entry ${name} uses unsupported compression method ${e.method}`);
  }

  return { names: [...entries.keys()], has: (name) => entries.has(name), read };
}

module.exports = { openZip, LIMITS };
