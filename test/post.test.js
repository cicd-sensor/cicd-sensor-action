import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { artifactNames, stepSummaryArgs } from '../src/post.js';

let oldEnv;

beforeEach(() => {
  oldEnv = { ...process.env };
  process.env.GITHUB_SERVER_URL = 'https://github.com';
  process.env.GITHUB_REPOSITORY = 'octo/repo';
  process.env.GITHUB_RUN_ID = '123456';
});

afterEach(() => {
  process.env = oldEnv;
});

describe('step summary command', () => {
  it('passes only the trusted HTML artifact URL for normal summaries', () => {
    assert.deepEqual(
      stepSummaryArgs({ htmlArtifactId: 987 }),
      [
        'report',
        'stepsummary',
        '--html-url',
        'https://github.com/octo/repo/actions/runs/123456/artifacts/987',
      ],
    );
  });

  it('passes only the health-failed flag for failure summaries', () => {
    assert.deepEqual(
      stepSummaryArgs({ healthFailed: true }),
      [
        'report',
        'stepsummary',
        '--health-failed',
      ],
    );
  });

  it('does not include output file or asset base flags', () => {
    const args = stepSummaryArgs({ htmlArtifactId: 987, healthFailed: true });
    assert.equal(args.includes('--output-file'), false);
    assert.equal(args.includes('--asset-base-url'), false);
  });
});

describe('artifact names', () => {
  it('keeps the default names without a suffix', () => {
    assert.deepEqual(artifactNames(''), {
      report: 'cicd-sensor-report',
      reportFile: 'cicd-sensor-report.html',
      attestation: 'cicd-sensor-attestation',
      debug: 'cicd-sensor-debug',
    });
  });

  it('appends the suffix to every artifact, including the HTML file name', () => {
    assert.deepEqual(artifactNames('production'), {
      report: 'cicd-sensor-report-production',
      reportFile: 'cicd-sensor-report-production.html',
      attestation: 'cicd-sensor-attestation-production',
      debug: 'cicd-sensor-debug-production',
    });
  });
});

describe('cicd-sensorctl source path', () => {
  it('post.js resolves ctl from STATE, not a hardcoded system path', () => {
    const source = fs.readFileSync(new URL('../src/post.js', import.meta.url), 'utf8');
    assert.equal(/['"]\/usr\/local\/bin\/cicd-sensorctl['"]/.test(source), false);
    assert.equal(/const\s+CTL\s*=\s*['"]/.test(source), false);
    assert.ok(/STATE\.ctlPath/.test(source));
  });
});

describe('debug runtime event artifact ordering', () => {
  it('copies runtime event only after project result has returned', () => {
    const source = fs.readFileSync(new URL('../src/post.js', import.meta.url), 'utf8');
    const mainSource = source.slice(source.indexOf('async function main()'));
    const resultIndex = mainSource.indexOf('const resultOk = finishProjectAndEmitResultLog(socket, resultLogPath);');
    const copyIndex = mainSource.indexOf('fs.copyFileSync(DEBUG_RUNTIME_EVENT_PATH, runtimeEventPath)');
    assert.notEqual(resultIndex, -1);
    assert.notEqual(copyIndex, -1);
    assert.ok(resultIndex < copyIndex);

    const runtimeEventPathIndex = mainSource.indexOf('const runtimeEventPath =');
    const beforeResult = mainSource.slice(runtimeEventPathIndex, resultIndex);
    assert.equal(/fs\.(copyFileSync|renameSync)\(DEBUG_RUNTIME_EVENT_PATH/.test(beforeResult), false);
  });
});
