'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { redact, redactDeep, secretValuesFromEnv } = require('../lib/redact');

const none = { secretValues: [] };

test('removes credentials and tokens', () => {
  const input = [
    'password=Hunter2Secret!',
    'Authorization: Bearer abcdefghijklmnopqrstuvwxyz0123456789',
    'token: "q1w2e3r4t5"',
    'jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U',
    'https://user:pa55word@uat.example.test/login',
    'https://uat.example.test/cb?code=abc123&state=ok',
    'key sk-ant-api03-ABCDEFGHIJKLMNOP',
    'session 9f8e7d6c5b4a39281706f5e4d3c2b1a09f8e7d6c5b4a3928',
  ].join('\n');
  const { text, counts } = redact(input, none);
  for (const secret of ['Hunter2Secret!', 'abcdefghijklmnopqrstuvwxyz0123456789', 'q1w2e3r4t5', 'eyJhbGci', 'pa55word', 'abc123', 'sk-ant-api03', '9f8e7d6c5b4a39281706']) {
    assert.ok(!text.includes(secret), `"${secret}" should be redacted`);
  }
  assert.match(text, /https:\/\/\[REDACTED:URL_CREDENTIALS\]uat\.example\.test\/login/);
  assert.match(text, /state=ok/, 'harmless parameters stay');
  assert.ok(counts.SECRET_ASSIGNMENT >= 2);
});

test('removes personal data', () => {
  const { text, counts } = redact('Mail qa.user@example.com, call (555) 123-4567 or 555.987.6543, SSN 123-45-6789, DOB: 01/02/1980, card 4111 1111 1111 1111', none);
  assert.equal(counts.EMAIL, 1);
  assert.equal(counts.PHONE, 2);
  assert.equal(counts.SSN, 1);
  assert.equal(counts.DOB, 1);
  assert.equal(counts.CARD, 1);
  assert.doesNotMatch(text, /example\.com|123-4567|987\.6543|123-45-6789|1980|4111/);
});

test('removes exact values of the pipeline credentials from the environment', () => {
  const secrets = secretValuesFromEnv({ TEST_PASSWORD: 'Pl@inWords99', TEST_USERNAME: 'synthUser01', ANTHROPIC_API_KEY: 'x' });
  assert.deepEqual(secrets, ['Pl@inWords99', 'synthUser01'], 'values shorter than 4 characters are ignored');
  const { text, counts } = redact('login synthUser01 / Pl@inWords99 failed', { secretValues: secrets });
  assert.equal(text, 'login [REDACTED:KNOWN_SECRET] / [REDACTED:KNOWN_SECRET] failed');
  assert.equal(counts.KNOWN_SECRET, 2);
});

test('leaves ordinary test evidence alone', () => {
  const input = [
    "Error: expect(locator).toHaveValue(expected) failed",
    "Locator:  getByRole('tabpanel', { name: /Team Chat/ }).locator('input[placeholder=\"Group name\"]')",
    'Expected: "Test Automation Team Chat - PI - Rename - 20261212021323732"',
    'Timeout:  5000ms',
    'test-results/caseTypes-teamChat--PI-Per-8c1a7-ame-Case-Conversation-smoke-chromium/test-failed-1.png',
    '[uat] Case AUTOMATION-XX resolved to PI000000001',
  ].join('\n');
  const { text, counts } = redact(input, none);
  assert.equal(text, input);
  assert.deepEqual(counts, {});
});

test('is idempotent', () => {
  const once = redact('password=Hunter2Secret! mail a@b.co token=abcdef123', none).text;
  const twice = redact(once, none);
  assert.equal(twice.text, once);
  assert.deepEqual(twice.counts, {});
});

test('redactDeep walks objects and arrays and sums counts', () => {
  const { value, counts } = redactDeep({ a: 'x@y.io', b: ['call 555-123-4567', { c: 'z@y.io' }], n: 3 }, none);
  assert.deepEqual(value, { a: '[REDACTED:EMAIL]', b: ['call [REDACTED:PHONE]', { c: '[REDACTED:EMAIL]' }], n: 3 });
  assert.deepEqual(counts, { EMAIL: 2, PHONE: 1 });
});

test('removes whole cookie and authorization headers, and OAuth-style token keys', () => {
  const input = [
    'Cookie: session=abc123def; theme=dark; .AspNetCore.Identity.Application=CfDJ8xyz',
    'set-cookie: id=supersecretvalue; HttpOnly; Secure',
    'Authorization: Negotiate YIIGfAYGKwYBBQUCoIIGcDCCBmyg',
    '{"authorization": "Basic dXNlcjpwYXNz"}',
    '{"access_token":"abc.def.ghi","refresh_token":"zzz999","id_token":"q.r.s"}',
    'POST /connect/token client_secret=s3cr3tvalue&recaptcha_token=03AFcWeA',
    'GET /api/x?caseId=7&access_token=tok123&api_key=k456&jwt=j789',
  ].join('\n');
  const { text, counts } = redact(input, none);
  for (const secret of ['abc123def', 'CfDJ8xyz', 'theme=dark', 'supersecretvalue', 'YIIGfAYG', 'dXNlcjpwYXNz', 'abc.def.ghi', 'zzz999', 'q.r.s', 's3cr3tvalue', '03AFcWeA', 'tok123', 'k456', 'j789']) {
    assert.ok(!text.includes(secret), `"${secret}" should be redacted`);
  }
  assert.equal(counts.COOKIE_HEADER, 2);
  assert.ok(counts.AUTH_HEADER >= 1);
  assert.match(text, /caseId=7/, 'harmless parameters stay');
  const again = redact(text, none);
  assert.equal(again.text, text, 'header redaction is idempotent');
  assert.deepEqual(again.counts, {});
});
