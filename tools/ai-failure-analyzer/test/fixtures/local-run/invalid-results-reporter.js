// Writes a results.xml that is not a JUnit report, to simulate a corrupted or truncated results file.
const fs = require('fs');
const path = require('path');

class InvalidResultsReporter {
  onEnd() {
    fs.writeFileSync(path.join(__dirname, 'results.xml'), '<html>not a junit report</html>\n');
  }
}

module.exports = InvalidResultsReporter;
