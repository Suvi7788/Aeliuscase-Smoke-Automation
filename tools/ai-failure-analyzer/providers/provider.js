'use strict';

const { isCategory } = require('../lib/categories');

/**
 * The contract every analysis provider implements. The analyzer, not the provider, owns
 * redaction and guardrails: a provider receives only redacted evidence, and whatever it
 * returns is passed through guardrails.enforce() before it reaches a report.
 *
 * Request (one per failure group):
 *   {
 *     groupId, signature, memberCount, widespread,
 *     members: [{ title, file, line }],          // every test in the group
 *     evidence: <output of buildEvidence()>      // for one representative test, redacted
 *   }
 *
 * Result:
 *   {
 *     category: 'AUTOMATION_ISSUE' | 'APPLICATION_DEFECT' | 'TEST_DATA_ISSUE' | 'ENVIRONMENT_ISSUE' | 'UNKNOWN',
 *     confidence: number 0..1,
 *     summary: string,            // one line
 *     rootCause: string,          // most likely cause, in plain words
 *     evidence: string[],         // the facts the classification rests on
 *     recommendedAction: string,  // what a person should check or do next
 *   }
 */
class FailureAnalysisProvider {
  constructor(options = {}) {
    this.options = options;
  }

  /**
   * @returns {{ name: string, kind: 'mock' | 'ai', model: string, sendsDataExternally: boolean, supportsImages: boolean }}
   */
  get info() {
    throw new Error(`${this.constructor.name} must implement "info"`);
  }

  // eslint-disable-next-line no-unused-vars
  async analyze(request) {
    throw new Error(`${this.constructor.name} must implement analyze(request)`);
  }
}

/** Checks a provider result has the required shape; throws with every problem found. */
function validateResult(result) {
  const problems = [];
  if (!result || typeof result !== 'object') throw new Error('provider returned no result object');
  if (!isCategory(result.category)) problems.push(`category "${result.category}" is not one of the allowed categories`);
  if (typeof result.confidence !== 'number' || Number.isNaN(result.confidence) || result.confidence < 0 || result.confidence > 1) {
    problems.push('confidence must be a number from 0 to 1');
  }
  for (const field of ['summary', 'rootCause', 'recommendedAction']) {
    if (typeof result[field] !== 'string' || !result[field].trim()) problems.push(`${field} must be a non-empty string`);
  }
  if (!Array.isArray(result.evidence) || result.evidence.some((e) => typeof e !== 'string')) problems.push('evidence must be an array of strings');
  if (problems.length) throw new Error(`invalid provider result: ${problems.join('; ')}`);
  return result;
}

module.exports = { FailureAnalysisProvider, validateResult };
