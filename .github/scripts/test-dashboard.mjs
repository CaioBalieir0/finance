import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import process from 'node:process';

const resultsPath = process.argv[2] ?? 'apps/api/coverage/results.json';
const coveragePath = process.argv[3] ?? 'apps/api/coverage/coverage-summary.json';

const escapeChar = String.fromCharCode(27);
const bellChar = String.fromCharCode(7);
const ansiPattern = new RegExp(`${escapeChar}\\[[0-9;]*[A-Za-z]`, 'g');
const oscPattern = new RegExp(`${escapeChar}\\][^${bellChar}]*${bellChar}`, 'g');

const stripAnsi = (value) => value.replace(ansiPattern, '').replace(oscPattern, '');

const readJson = (path) => {
  if (!existsSync(path)) {
    return null;
  }

  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
};

const relativePath = (value) => value.replace(`${process.cwd()}/`, '');

const formatFailureMessage = (messages) => {
  const message = Array.isArray(messages) ? messages[0] : messages;
  if (!message) {
    return '';
  }

  const clean = stripAnsi(String(message)).trim();
  const lines = clean.split('\n').slice(0, 8).join('\n');
  return lines.length > 1200 ? `${lines.slice(0, 1200)}...` : lines;
};

const results = readJson(resultsPath);
const coverage = readJson(coveragePath);
const lines = [];

lines.push('## CI Dashboard', '');

if (results) {
  lines.push(`**Status:** ${results.success ? '✅ passed' : '❌ failed'}`, '');
  lines.push('### Tests', '');
  lines.push('| Metric | Count |');
  lines.push('| --- | ---: |');
  lines.push(`| Total | ${results.numTotalTests ?? 0} |`);
  lines.push(`| Passed | ${results.numPassedTests ?? 0} |`);
  lines.push(`| Failed | ${results.numFailedTests ?? 0} |`);
  lines.push(`| Skipped | ${results.numPendingTests ?? 0} |`);
  lines.push('');

  const failedSuites = (results.testResults ?? [])
    .map((suite) => ({
      name: relativePath(suite.name ?? 'unknown'),
      tests: (suite.assertionResults ?? []).filter((test) => test.status === 'failed'),
    }))
    .filter((suite) => suite.tests.length > 0);

  if (failedSuites.length > 0) {
    const totalFailed = failedSuites.reduce((total, suite) => total + suite.tests.length, 0);
    lines.push(`### Failed tests (${totalFailed})`, '');

    for (const suite of failedSuites) {
      lines.push(`#### \`${suite.name}\``, '');
      for (const test of suite.tests) {
        const name = test.fullName || test.title || 'unknown test';
        const message = formatFailureMessage(test.failureMessages);
        lines.push(`- **${name}**`);
        if (message) {
          lines.push('', '```text', message, '```');
        }
      }
      lines.push('');
    }
  }
} else {
  lines.push('**Status:** ⚠️ test results not available', '');
  lines.push(`> Could not read \`${resultsPath}\`.`, '');
}

if (coverage?.total) {
  lines.push('### Coverage', '');
  lines.push('| Metric | Coverage | Covered / Total |');
  lines.push('| --- | ---: | ---: |');

  for (const key of ['statements', 'branches', 'functions', 'lines']) {
    const metric = coverage.total[key];
    if (!metric) {
      continue;
    }

    const label = key.charAt(0).toUpperCase() + key.slice(1);
    const pct = typeof metric.pct === 'number' ? metric.pct.toFixed(2) : '0.00';
    lines.push(`| ${label} | ${pct}% | ${metric.covered} / ${metric.total} |`);
  }
  lines.push('');
} else {
  lines.push('### Coverage', '');
  lines.push(`> Could not read \`${coveragePath}\`.`, '');
}

const markdown = `${lines.join('\n')}\n`;

if (process.env.GITHUB_STEP_SUMMARY) {
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, markdown);
}

process.stdout.write(markdown);
