import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { emitResultAnnotation, readOverallResult, shouldWriteStepSummary, stepSummaryArgs } from '../src/post.js';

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

describe('step summary mode', () => {
  const cases = [
    // [mode, result, healthFailed, expected]
    ['always', 'passed', false, true],
    ['always', 'detected', false, true],
    ['on-detection', 'passed', false, false],
    ['on-detection', 'detected', false, true],
    ['on-detection', 'terminated', false, true],
    ['on-detection', '', false, true],
    ['on-detection', 'passed', true, true],
    ['never', 'detected', false, false],
    ['never', '', true, false],
  ];
  for (const [mode, result, healthFailed, expected] of cases) {
    it(`${mode} with result=${result || '(none)'} healthFailed=${healthFailed} writes=${expected}`, () => {
      assert.equal(shouldWriteStepSummary(mode, { result, healthFailed }), expected);
    });
  }
});

describe('result annotation', () => {
  const capture = (result) => {
    const lines = [];
    const write = process.stdout.write;
    process.stdout.write = (chunk) => { lines.push(String(chunk)); return true; };
    try { emitResultAnnotation(result); } finally { process.stdout.write = write; }
    return lines.join('');
  };

  it('emits a warning for detected', () => {
    assert.match(capture('detected'), /^::warning::cicd-sensor detected suspicious activity\./);
  });

  it('emits an error for terminated without changing the exit code', () => {
    const exitCode = process.exitCode;
    assert.match(capture('terminated'), /^::error::cicd-sensor matched a terminate rule\./);
    assert.equal(process.exitCode, exitCode);
  });

  it('emits nothing for other results', () => {
    for (const result of ['passed', '', 'unknown']) {
      assert.equal(capture(result), '');
    }
  });
});

describe('overall result', () => {
  let dir;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'result-')); });
  afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

  const write = (content) => {
    const file = path.join(dir, 'result.json');
    fs.writeFileSync(file, content);
    return file;
  };

  it('reads result_summary.result', () => {
    assert.equal(readOverallResult(write('{"result_summary":{"result":"detected"}}')), 'detected');
  });

  it('returns empty when the result is missing or unreadable', () => {
    assert.equal(readOverallResult(''), '');
    assert.equal(readOverallResult('/nonexistent/result.json'), '');
    assert.equal(readOverallResult(write('not json')), '');
    assert.equal(readOverallResult(write('{"result_summary":{}}')), '');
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
