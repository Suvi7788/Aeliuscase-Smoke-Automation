'use strict';

// What a failure group has in common and where its members differ. Grouping is by error text
// (cluster.js); this looks at the code paths behind the error, so a group whose members failed
// in different places, or were reached from different steps, says so instead of implying one cause.

const CAVEAT = 'Sharing an error message does not by itself mean the failures share a root cause.';

/** Bracketed labels in a test title's describe or test parts: "[PI] Personal Injury Books › [PI] ..." -> ["PI"]. */
function caseTypesOf(title) {
  const labels = [];
  for (const part of String(title || '').split(' › ')) {
    for (const m of part.matchAll(/\[([^\]\n]{1,24})\]/g)) labels.push(m[1].trim());
  }
  return [...new Set(labels)];
}

function countBy(values) {
  const map = new Map();
  for (const v of values) map.set(v, (map.get(v) || 0) + 1);
  return [...map.entries()].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count);
}

const at = (f) => (f ? `${f.file}:${f.line}` : null);
const named = (f) => (f ? `${f.function || '(anonymous)'} (${f.file}:${f.line})` : null);

/**
 * @param {object} group             from groupFailures
 * @param {Map}    sourceByMember    failure -> collectSourceEvidence() result
 * @param {object} options           { testDir, redactText }  redactText(string) -> string
 */
function groupContext(group, sourceByMember, { testDir = 'tests', redactText = (s) => s } = {}) {
  const members = group.members.map((m) => {
    const src = sourceByMember.get(m) || { callPath: [], expectedRequests: [] };
    const nonTest = src.callPath.filter((f) => f.role !== 'test');
    return {
      title: redactText(m.title),
      file: `${testDir}/${m.file}`,
      line: m.line,
      failingTestLine: src.failingTestLine?.line ?? null,
      caseTypes: caseTypesOf(m.title),
      failingLocation: at(src.callPath[0]),
      failingFunction: named(src.callPath[0]),
      // The project method the test called (outermost non-test frame): which step reached the failure.
      entryPoint: named(nonTest[nonTest.length - 1]),
      expectedRequest: src.expectedRequests[0] ? `${src.expectedRequests[0].method || '(any method)'} ${src.expectedRequests[0].pattern || ''}`.trim() : null,
      retries: m.retries || 0,
    };
  });

  const caseTypes = countBy(members.flatMap((m) => m.caseTypes));
  const locations = countBy(members.map((m) => m.failingLocation).filter(Boolean));
  const entryPoints = countBy(members.map((m) => m.entryPoint).filter(Boolean));
  const endpoints = countBy(members.map((m) => m.expectedRequest).filter(Boolean));
  const specLines = countBy(members.map((m) => `${m.file}:${m.failingTestLine ?? m.line ?? '?'}`));
  const withoutLocation = members.filter((m) => !m.failingLocation).length;

  const differences = [];
  if (locations.length > 1) differences.push(`Failed at ${locations.length} different places: ${locations.map((l) => `${l.value} (${l.count})`).join(', ')}`);
  if (entryPoints.length > 1) differences.push(`Reached through ${entryPoints.length} different steps: ${entryPoints.map((e) => `${e.value} (${e.count})`).join(', ')}`);
  if (endpoints.length > 1) differences.push(`Waiting for ${endpoints.length} different requests: ${endpoints.map((e) => `${e.value} (${e.count})`).join(', ')}`);
  if (caseTypes.length > 1) differences.push(`Across ${caseTypes.length} case types: ${caseTypes.map((c) => `${c.value} (${c.count})`).join(', ')}`);
  if (new Set(members.map((m) => m.retries)).size > 1) differences.push('Different numbers of retries');
  if (withoutLocation) differences.push(`${withoutLocation} test(s) without a project stack frame, so their failing location is not known`);

  let assessment;
  let reasoning;
  if (members.length === 1) {
    assessment = 'single-test';
    reasoning = 'Only one test failed this way.';
  } else if (!locations.length) {
    assessment = 'insufficient-evidence';
    reasoning = 'No failing location could be read from the stacks, so only the error text links these tests.';
  } else if (locations.length > 1) {
    assessment = 'different-locations';
    reasoning = 'The same error was raised at different places in the code. They may be unrelated, or share a cause outside the code (for example the environment).';
  } else if (entryPoints.length > 1 || endpoints.length > 1) {
    assessment = 'shared-code-different-steps';
    reasoning = `All failed at ${locations[0].value}, reached from different steps. A problem in that shared code, or in application behaviour common to those steps, would explain all of them; each step could also fail for its own reason.`;
  } else {
    assessment = 'same-code-path';
    reasoning = `All failed at ${locations[0].value} through the same steps. They are likely connected, but this is not proven.`;
  }
  if (withoutLocation && locations.length) reasoning += ` ${withoutLocation} test(s) could not be placed.`;

  return {
    affectedTests: members.length,
    caseTypes,
    specFiles: countBy(members.map((m) => m.file)),
    commonFailingLocation: locations.length === 1 && !withoutLocation ? locations[0].value : null,
    commonExpectedRequest: endpoints.length === 1 && endpoints[0].count === members.length ? endpoints[0].value : null,
    failingLocations: locations,
    entryPoints,
    expectedRequests: endpoints,
    failingTestLines: specLines,
    differences,
    connection: { assessment, reasoning, caveat: CAVEAT },
    members,
  };
}

module.exports = { groupContext, caseTypesOf, CAVEAT };
