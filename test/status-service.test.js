const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const http = require('node:http');
const vm = require('node:vm');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const {
  emptyData,
  loadData,
  saveData,
  publicData,
  evaluateResults,
  recordResult,
  checkProduction,
  runCommand,
  runSuite,
} = require('../status');

const levels = Array.from({ length: 26 }, (_, index) =>
  String(index + 1).padStart(2, '0')
);

test.each([
  ['https://example.test/', '/api/status'],
  ['https://example.test/status/', '/status/api/status'],
])('status page requests the API relative to %s', async (pageUrl, expected) => {
  const html = await fs.readFile(
    path.join(__dirname, '../status/index.html'),
    'utf8'
  );
  const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  expect(script).toBeDefined();
  const requested = [];
  vm.runInNewContext(script, {
    document: { addEventListener() {} },
    fetch: (url) => {
      requested.push(new URL(url, pageUrl).pathname);
      return Promise.resolve({ ok: false });
    },
    AbortSignal,
    setInterval() {},
  });
  expect(requested).toEqual([expected]);
});

function reportFor(suites) {
  const tests = suites.flatMap((suite) => suite.assertionResults);
  const count = (status) =>
    tests.filter((test) => test.status === status).length;
  return {
    testResults: suites,
    numTotalTestSuites: suites.length,
    numPassedTestSuites: suites.filter((suite) => suite.status === 'passed')
      .length,
    numFailedTestSuites: suites.filter((suite) => suite.status === 'failed')
      .length,
    numPendingTestSuites: 0,
    numTotalTests: tests.length,
    numPassedTests: count('passed'),
    numFailedTests: count('failed'),
    numPendingTests: count('pending'),
    numTodoTests: count('todo'),
    numRuntimeErrorTestSuites: 0,
    wasInterrupted: false,
    success: count('failed') === 0,
  };
}

function suite(name, ...tests) {
  return {
    name,
    status: tests.some(([, status]) => status === 'failed')
      ? 'failed'
      : 'passed',
    assertionResults: tests.map(([title, status]) => ({
      title,
      status,
      ancestorTitles: [],
    })),
  };
}

test('a complete pass includes common tests and leaves levels without tests unknown', () => {
  const report = reportFor([
    suite(
      'levels.test.js',
      ['01 first test', 'passed'],
      ['02 other test', 'passed']
    ),
    suite('level20.test.js', ['a Wordle test', 'passed']),
    suite('config.test.js', ['a common test', 'passed']),
  ]);
  const result = evaluateResults(report, 0, levels);
  expect(result.status).toBe('operational');
  expect(result.levels).toMatchObject({
    '01': 'operational',
    '02': 'operational',
    20: 'operational',
    10: 'unknown',
  });
});

test('one failed assertion fails its level even when its other tests pass', () => {
  const report = reportFor([
    suite(
      'levels.test.js',
      ['01 first test', 'passed'],
      ['02 first test', 'passed'],
      ['02 second test', 'failed']
    ),
    suite('level20.test.js', ['a Wordle test', 'passed']),
  ]);
  const result = evaluateResults(report, 1, levels);
  expect(result.status).toBe('failed');
  expect(result.levels).toMatchObject({
    '01': 'operational',
    '02': 'failed',
    20: 'operational',
    10: 'unknown',
  });
});

test('a common module failure fails the global status independently of level results', () => {
  const report = reportFor([
    suite('levels.test.js', ['01 first test', 'passed']),
    suite('config.test.js', ['common failure', 'failed']),
  ]);
  const result = evaluateResults(report, 1, levels);
  expect(result.status).toBe('failed');
  expect(result.levels['01']).toBe('operational');
});

test.each(['pending', 'todo'])(
  'an unverified %s test never yields green',
  (status) => {
    const report = reportFor([
      suite(
        'levels.test.js',
        ['01 first test', 'passed'],
        ['01 second test', status]
      ),
    ]);
    const result = evaluateResults(report, 0, levels);
    expect(result.status).toBe('unknown');
    expect(result.levels['01']).toBe('unknown');
  }
);

test('a confirmed failure remains failed when a different test was skipped', () => {
  const report = reportFor([
    suite(
      'levels.test.js',
      ['01 first test', 'failed'],
      ['02 second test', 'pending']
    ),
  ]);
  const result = evaluateResults(report, 1, levels);
  expect(result.status).toBe('failed');
  expect(result.levels).toMatchObject({ '01': 'failed', '02': 'unknown' });
});

test('empty, incomplete, interrupted and executor-error reports are unknown', () => {
  const valid = reportFor([
    suite('levels.test.js', ['01 first test', 'passed']),
  ]);
  for (const [report, exitCode] of [
    [reportFor([]), 0],
    [{ ...valid, numTotalTestSuites: 2 }, 0],
    [{ ...valid, numTotalTests: 2 }, 0],
    [{ ...valid, wasInterrupted: true }, 0],
    [{ ...valid, numRuntimeErrorTestSuites: 1 }, 1],
    [
      {
        ...valid,
        testResults: [{ ...valid.testResults[0], status: 'failed' }],
      },
      1,
    ],
    [valid, 2],
  ]) {
    expect(evaluateResults(report, exitCode, levels)).toMatchObject({
      status: 'unknown',
      levels: { '01': 'unknown' },
    });
  }
});

test('stale and changed-release results become unknown without erasing history', () => {
  const now = Date.parse('2026-12-05T12:00:00Z');
  const data = recordResult(
    emptyData(),
    { status: 'operational', levels: { '01': 'operational' } },
    now
  );
  expect(publicData(data, now + 600001)).toMatchObject({
    status: 'unknown',
    levels: { '01': 'unknown' },
  });
  expect(publicData(data, now, false)).toMatchObject({
    status: 'unknown',
    history: { '2026-12-05': { passed: 1, failed: 0 } },
  });
  recordResult(
    data,
    { status: 'unknown', levels: { '01': 'unknown' } },
    now + 1000
  );
  expect(data.lastTestAt).toBe(new Date(now).toISOString());
  expect(data.history['2026-12-05']).toEqual({ passed: 1, failed: 0 });
});

test('a timed-out test command is terminated and reported as an executor error', async () => {
  const active = { child: null };
  await expect(
    runCommand(
      process.execPath,
      ['-e', 'setInterval(() => {}, 1000)'],
      { cwd: __dirname, env: process.env, timeout: 200 },
      active
    )
  ).rejects.toThrow('Command interrupted');
  expect(active.child).toBeNull();
});

test.each(['success', 'timeout'])(
  'runs Jest in the release and removes test data on %s',
  async (mode) => {
    const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'status-run-test-'));
    const release = path.join(temp, 'release');
    const jestDir = path.join(release, 'node_modules/jest/bin');
    await fs.mkdir(jestDir, { recursive: true });
    await fs.writeFile(
      path.join(jestDir, 'jest.js'),
      `const fs = require('node:fs');
       fs.mkdirSync(process.env.LOGS_DIR, { recursive: true });
       fs.writeFileSync(process.env.LOGS_DIR + '/test.log', 'temporary test data');
       ${mode === 'success' ? 'console.log(JSON.stringify({ cwd: process.cwd(), temp: process.env.TMPDIR }));' : 'setInterval(() => {}, 1000);'}`
    );
    const tempDir = jest.spyOn(os, 'tmpdir').mockReturnValue(temp);
    const active = { child: null };
    try {
      if (mode === 'success') {
        const result = await runSuite(release, active, 5000);
        const output = JSON.parse(result.output);
        expect(await fs.realpath(output.cwd)).toBe(await fs.realpath(release));
        await expect(fs.stat(output.temp)).rejects.toMatchObject({
          code: 'ENOENT',
        });
      } else {
        await expect(runSuite(release, active, 500)).rejects.toThrow(
          'Command interrupted'
        );
      }
      expect(await fs.readdir(temp)).toEqual(['release']);
      expect(active.child).toBeNull();
    } finally {
      tempDir.mockRestore();
      await fs.rm(temp, { recursive: true, force: true });
    }
  }
);

test('the production check requires the expected public health response', async () => {
  const server = http.createServer((req, res) => {
    if (req.url === '/ok') res.end('{"message":"ok"}');
    else if (req.url === '/large') res.end('x'.repeat(2048));
    else res.writeHead(503).end();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    expect(await checkProduction(`${base}/ok`)).toBe(true);
    expect(await checkProduction(`${base}/down`)).toBe(false);
    expect(await checkProduction(`${base}/large`)).toBe(false);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

async function availablePort() {
  const server = net.createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const port = server.address().port;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

async function waitForServer(port, child) {
  for (let attempt = 0; attempt < 50; attempt++) {
    if (child.exitCode !== null) throw new Error('Status process exited');
    try {
      return await fetch(`http://127.0.0.1:${port}/api/status`);
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }
  throw new Error('Status process did not listen');
}

test('atomic history survives actual process restarts and an interrupted probe is unknown', async () => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'aster-status-test-'));
  const file = path.join(temp, 'data.json');
  const now = Date.now();
  const data = recordResult(
    emptyData(),
    { status: 'operational', levels: { '01': 'operational' } },
    now
  );
  recordResult(data, { status: 'failed', levels: { '01': 'failed' } }, now);
  await saveData(file, data);
  const port = await availablePort();
  const start = () =>
    spawn(process.execPath, [path.join(__dirname, '../status/index.js')], {
      env: {
        ...process.env,
        STATUS_PORT: String(port),
        STATUS_DATA_FILE: file,
        STATUS_RELEASE_PATH: path.join(temp, 'missing-release'),
      },
      stdio: 'ignore',
    });
  let child;
  try {
    for (let run = 0; run < 2; run++) {
      child = start();
      const response = await waitForServer(port, child);
      const result = await response.json();
      expect(result).toMatchObject({
        status: 'unknown',
        levels: { '01': 'unknown' },
        history: data.history,
        lastTestAt: data.lastTestAt,
      });
      expect((await fetch(`http://127.0.0.1:${port}/data.json`)).status).toBe(
        404
      );
      child.kill();
      await once(child, 'exit');
      child = null;
    }
    expect((await loadData(file)).history).toEqual(data.history);
    expect(await fs.readdir(temp)).toEqual(['data.json']);
  } finally {
    if (child) {
      child.kill();
      await once(child, 'exit');
    }
    await fs.rm(temp, { recursive: true, force: true });
  }
});
