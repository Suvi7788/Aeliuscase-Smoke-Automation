// Global teardown for the isolated fixture project: fails only when FIXTURE_GLOBAL_TEARDOWN=fail.
async function globalTeardown() {
  if (process.env.FIXTURE_GLOBAL_TEARDOWN === 'fail') throw new Error('Clean-up failed: could not delete the test case');
}

module.exports = globalTeardown;
