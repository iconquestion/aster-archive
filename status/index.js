const http = require('node:http');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const INTERVAL = 5 * 60 * 1000;
const TIMEOUT = 2 * 60 * 1000;
const STALE_AFTER = 2 * INTERVAL;
const DAY = 24 * 60 * 60 * 1000;
const STATES = new Set(['operational', 'failed', 'unknown']);

function emptyData() {
  return { lastTestAt: null, status: 'unknown', levels: {}, history: {} };
}

function recentHistory(history, now = Date.now()) {
  const today = Math.floor(now / DAY);
  return Object.fromEntries(
    Object.entries(history || {})
      .filter(([date, counts]) => {
        const time = Date.parse(`${date}T00:00:00.000Z`);
        return (
          /^\d{4}-\d{2}-\d{2}$/.test(date) &&
          Number.isFinite(time) &&
          new Date(time).toISOString().slice(0, 10) === date &&
          Math.floor(time / DAY) <= today &&
          Math.floor(time / DAY) > today - 30 &&
          counts &&
          Number.isSafeInteger(counts.passed) &&
          counts.passed >= 0 &&
          Number.isSafeInteger(counts.failed) &&
          counts.failed >= 0
        );
      })
      .map(([date, counts]) => [
        date,
        { passed: counts.passed, failed: counts.failed },
      ])
  );
}

async function loadData(file, now = Date.now()) {
  try {
    const raw = JSON.parse(await fsp.readFile(file, 'utf8'));
    const data = emptyData();
    if (
      typeof raw.lastTestAt === 'string' &&
      Number.isFinite(Date.parse(raw.lastTestAt))
    ) {
      data.lastTestAt = raw.lastTestAt;
    }
    if (STATES.has(raw.status)) data.status = raw.status;
    if (
      raw.levels &&
      typeof raw.levels === 'object' &&
      !Array.isArray(raw.levels)
    ) {
      for (const [level, state] of Object.entries(raw.levels)) {
        if (/^\d{2}$/.test(level) && STATES.has(state))
          data.levels[level] = state;
      }
    }
    data.history = recentHistory(raw.history, now);
    return data;
  } catch {
    return emptyData();
  }
}

async function saveData(file, data) {
  await fsp.mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.${Date.now()}.tmp`;
  try {
    await fsp.writeFile(temporary, JSON.stringify(data), { mode: 0o600 });
    await fsp.rename(temporary, file);
  } finally {
    await fsp.rm(temporary, { force: true });
  }
}

function unknownLevels(levels) {
  return Object.fromEntries(
    Object.keys(levels).map((level) => [level, 'unknown'])
  );
}

function publicData(data, now = Date.now(), sameRelease = true) {
  const last = Date.parse(data.lastTestAt);
  const fresh =
    sameRelease &&
    Number.isFinite(last) &&
    last <= now &&
    now - last <= STALE_AFTER;
  return {
    lastTestAt: data.lastTestAt,
    status: fresh ? data.status : 'unknown',
    levels: fresh ? data.levels : unknownLevels(data.levels),
    history: recentHistory(data.history, now),
  };
}

function levelForTest(file, test) {
  const fileMatch = path.basename(file).match(/^level(\d{1,2})\.test\.js$/i);
  const titleMatch = test.title.match(/^(?:level\s*)?(\d{1,2})\b/i);
  const groupMatch = test.ancestorTitles.find((title) =>
    /^level\s+\d{1,2}$/i.test(title)
  );
  const number =
    fileMatch?.[1] ?? titleMatch?.[1] ?? groupMatch?.match(/\d+/)?.[0];
  return number ? number.padStart(2, '0') : null;
}

// A partial, interrupted, empty or malformed Jest report is not a valid run.
function evaluateResults(report, exitCode, levelNumbers) {
  const levels = Object.fromEntries(
    levelNumbers.map((level) => [level, 'unknown'])
  );
  const invalid = () => ({ status: 'unknown', levels: unknownLevels(levels) });
  if (
    !report ||
    !Array.isArray(report.testResults) ||
    !Number.isSafeInteger(report.numTotalTestSuites) ||
    report.numTotalTestSuites < 1 ||
    report.testResults.length !== report.numTotalTestSuites ||
    report.wasInterrupted !== false ||
    report.numRuntimeErrorTestSuites !== 0 ||
    !Number.isSafeInteger(report.numTotalTests) ||
    report.numTotalTests < 1 ||
    ![0, 1].includes(exitCode) ||
    report.numPendingTestSuites !== 0 ||
    typeof report.success !== 'boolean'
  )
    return invalid();

  const counts = { passed: 0, failed: 0, pending: 0, todo: 0 };
  const perLevel = Object.fromEntries(levelNumbers.map((level) => [level, []]));
  let failedSuites = 0;
  for (const suite of report.testResults) {
    if (
      typeof suite.name !== 'string' ||
      !['passed', 'failed'].includes(suite.status) ||
      !Array.isArray(suite.assertionResults) ||
      suite.assertionResults.length === 0
    )
      return invalid();
    let failed = false;
    for (const test of suite.assertionResults) {
      if (
        typeof test.title !== 'string' ||
        !Array.isArray(test.ancestorTitles) ||
        !test.ancestorTitles.every((title) => typeof title === 'string') ||
        !Object.hasOwn(counts, test.status)
      )
        return invalid();
      counts[test.status]++;
      if (test.status === 'failed') failed = true;
      const level = levelForTest(suite.name, test);
      if (Object.hasOwn(perLevel, level)) perLevel[level].push(test.status);
    }
    // A suite-level setup/teardown error has no reliable assertion result.
    if ((suite.status === 'failed') !== failed) return invalid();
    if (failed) failedSuites++;
  }
  if (
    Object.values(counts).reduce((total, count) => total + count, 0) !==
      report.numTotalTests ||
    counts.passed !== report.numPassedTests ||
    counts.failed !== report.numFailedTests ||
    counts.pending !== report.numPendingTests ||
    counts.todo !== report.numTodoTests ||
    failedSuites !== report.numFailedTestSuites ||
    report.numPassedTestSuites !== report.numTotalTestSuites - failedSuites ||
    report.success !== (counts.failed === 0) ||
    (counts.failed === 0 ? exitCode !== 0 : exitCode !== 1)
  )
    return invalid();

  for (const [level, results] of Object.entries(perLevel)) {
    if (results.includes('failed')) levels[level] = 'failed';
    else if (results.length && results.every((result) => result === 'passed'))
      levels[level] = 'operational';
  }
  return {
    status: counts.failed
      ? 'failed'
      : counts.pending || counts.todo
        ? 'unknown'
        : 'operational',
    levels,
  };
}

function recordResult(data, result, now = Date.now()) {
  data.status = result.status;
  data.levels = result.levels;
  data.history = recentHistory(data.history, now);
  if (result.status !== 'unknown') {
    data.lastTestAt = new Date(now).toISOString();
    const date = data.lastTestAt.slice(0, 10);
    const counts = (data.history[date] ||= { passed: 0, failed: 0 });
    counts[result.status === 'operational' ? 'passed' : 'failed']++;
  }
  return data;
}

async function readLevels(release) {
  const entries = await fsp.readdir(path.join(release, 'public'), {
    withFileTypes: true,
  });
  return entries
    .filter((entry) => entry.isDirectory() && /^(?!00)\d{2}-/.test(entry.name))
    .map((entry) => entry.name.slice(0, 2))
    .sort();
}

function killTree(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === 'win32') {
    spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], {
      stdio: 'ignore',
    }).unref();
  } else {
    try {
      process.kill(-child.pid, 'SIGKILL');
    } catch {
      child.kill('SIGKILL');
    }
  }
}

function runCommand(command, args, options, active) {
  return new Promise((resolve, reject) => {
    if (active.stopping) {
      reject(new Error('Status service is stopping'));
      return;
    }
    let output = '';
    let aborted = false;
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: options.env,
      stdio: ['ignore', options.capture ? 'pipe' : 'ignore', 'ignore'],
      detached: process.platform !== 'win32',
    });
    active.child = child;
    const timeout = setTimeout(() => {
      aborted = true;
      killTree(child);
    }, options.timeout ?? TIMEOUT);
    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data', (part) => {
      output += part;
      if (output.length > 16 * 1024 * 1024) {
        aborted = true;
        killTree(child);
      }
    });
    child.on('error', reject);
    child.on('close', (code) => {
      clearTimeout(timeout);
      if (active.child === child) active.child = null;
      if (aborted || code === null) reject(new Error('Command interrupted'));
      else resolve({ code, output });
    });
  });
}

async function runSuite(release, active, timeout) {
  const tempRoot = await fsp.realpath(os.tmpdir());
  const testData = await fsp.mkdtemp(path.join(tempRoot, 'aster-status-test-'));
  if (
    path.dirname(testData) !== tempRoot ||
    !path.basename(testData).startsWith('aster-status-test-')
  )
    throw new Error('Invalid temporary directory');
  try {
    return await runCommand(
      process.execPath,
      [
        path.join(release, 'node_modules/jest/bin/jest.js'),
        '--runInBand',
        '--bail=0',
        '--no-cache',
        '--json',
      ],
      {
        cwd: release,
        env: {
          ...process.env,
          TMPDIR: testData,
          TMP: testData,
          TEMP: testData,
          LOGS_DIR: path.join(testData, 'logs'),
        },
        capture: true,
        timeout,
      },
      active
    );
  } finally {
    await fsp.rm(testData, { recursive: true, force: true });
  }
}

async function checkProduction(url) {
  try {
    const response = await fetch(url, {
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    });
    if (response.status !== 200) return false;
    const reader = response.body.getReader();
    let body = '';
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      body += Buffer.from(value).toString('utf8');
      if (body.length > 1024) {
        await reader.cancel();
        return false;
      }
    }
    return JSON.parse(body).message === 'ok';
  } catch {
    return false;
  }
}

async function start() {
  const releaseLink = path.resolve(
    process.env.STATUS_RELEASE_PATH || path.join(__dirname, '..')
  );
  const dataFile = path.resolve(
    process.env.STATUS_DATA_FILE || path.join(__dirname, 'data.json')
  );
  const host = process.env.STATUS_HOST || '127.0.0.1';
  const port = Number(process.env.STATUS_PORT || 3001);
  const productionUrl =
    process.env.STATUS_PUBLIC_URL || 'https://www.iconquestion.com/api/status';
  if (
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535 ||
    !/^https?:$/.test(new URL(productionUrl).protocol)
  ) {
    throw new Error('Invalid status configuration');
  }

  let data = await loadData(dataFile);
  data.status = 'unknown';
  data.levels = unknownLevels(data.levels);
  const active = { child: null, stopping: false };
  let testedRelease = null;
  let running = null;
  let stopping = false;

  async function probe() {
    if (running || stopping) return;
    running = (async () => {
      let levels = Object.keys(data.levels);
      try {
        const release = await fsp.realpath(releaseLink);
        levels = await readLevels(release);
        if (levels.length === 0) throw new Error('No levels');
        const run = await runSuite(release, active);
        const result = evaluateResults(
          JSON.parse(run.output),
          run.code,
          levels
        );
        if (
          result.status !== 'unknown' &&
          !(await checkProduction(productionUrl))
        )
          result.status = 'failed';
        if (stopping || (await fsp.realpath(releaseLink)) !== release)
          throw new Error('Release changed');
        testedRelease = release;
        recordResult(data, result);
      } catch {
        testedRelease = null;
        recordResult(data, {
          status: 'unknown',
          levels: Object.fromEntries(levels.map((level) => [level, 'unknown'])),
        });
        console.error('Status probe did not complete.');
      }
      try {
        await saveData(dataFile, data);
      } catch {
        data.status = 'unknown';
        data.levels = unknownLevels(data.levels);
        console.error('Status data could not be saved.');
      }
    })();
    try {
      await running;
    } finally {
      running = null;
    }
  }

  const html = await fsp.readFile(path.join(__dirname, 'index.html'));
  const server = http.createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (req.method !== 'GET') {
      res.writeHead(405).end();
      return;
    }
    if (req.url === '/') {
      res
        .writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        .end(html);
    } else if (req.url === '/api/status') {
      let sameRelease = false;
      try {
        sameRelease =
          testedRelease !== null &&
          fs.realpathSync(releaseLink) === testedRelease;
      } catch {
        /* unavailable */
      }
      res
        .writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
        .end(JSON.stringify(publicData(data, Date.now(), sameRelease)));
    } else {
      res.writeHead(404).end();
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, resolve);
  });
  try {
    await saveData(dataFile, data);
  } catch (error) {
    await new Promise((resolve) => server.close(resolve));
    throw error;
  }
  console.log(`Status listening on http://${host}:${port}`);
  void probe();
  const timer = setInterval(() => {
    void probe();
  }, INTERVAL);
  const shutdown = async () => {
    if (stopping) return;
    stopping = true;
    active.stopping = true;
    clearInterval(timer);
    killTree(active.child);
    await running;
    await new Promise((resolve) => server.close(resolve));
  };
  process.once('SIGINT', () => {
    void shutdown();
  });
  process.once('SIGTERM', () => {
    void shutdown();
  });
}

if (require.main === module) {
  start().catch(() => {
    console.error('Status service could not start.');
    process.exitCode = 1;
  });
}

module.exports = {
  emptyData,
  loadData,
  saveData,
  publicData,
  evaluateResults,
  recordResult,
  recentHistory,
  checkProduction,
  runCommand,
  runSuite,
};
