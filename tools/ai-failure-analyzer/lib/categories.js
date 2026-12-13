'use strict';

// The only categories a failure can end up in. Providers must return one of these values.
const CATEGORIES = Object.freeze({
  AUTOMATION: 'AUTOMATION_ISSUE',
  APPLICATION: 'APPLICATION_DEFECT',
  TEST_DATA: 'TEST_DATA_ISSUE',
  ENVIRONMENT: 'ENVIRONMENT_ISSUE',
  UNKNOWN: 'UNKNOWN',
});

const LABELS = Object.freeze({
  AUTOMATION_ISSUE: 'Automation issue',
  APPLICATION_DEFECT: 'Application defect',
  TEST_DATA_ISSUE: 'Test data issue',
  ENVIRONMENT_ISSUE: 'Environment issue',
  UNKNOWN: 'Unknown',
});

// Report order: the categories someone has to act on first.
const ORDER = [
  CATEGORIES.APPLICATION,
  CATEGORIES.ENVIRONMENT,
  CATEGORIES.TEST_DATA,
  CATEGORIES.AUTOMATION,
  CATEGORIES.UNKNOWN,
];

function isCategory(value) {
  return Object.values(CATEGORIES).includes(value);
}

module.exports = { CATEGORIES, LABELS, ORDER, isCategory };
