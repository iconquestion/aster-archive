const { loadConfig } = require('../../src/config');
const { createApp } = require('../../src/app');
const { createServers } = require('../../src/createServers');
const { getLevel12DailyPassword } = require('../../src/levels/12');

let cachedRuntime = null;

// 测试环境使用静默 logger，避免断言输出被运行日志淹没。
function createSilentLogger() {
  return {
    info() {},
    error() {},
    warn() {},
    debug() {},
  };
}

// 复用一份测试运行时配置，避免每个测试文件重复加载 .env。
function getTestRuntime() {
  if (cachedRuntime) {
    return cachedRuntime;
  }

  const config = loadConfig();

  cachedRuntime = {
    config,
    logger: createSilentLogger(),
  };

  return cachedRuntime;
}

// 统一创建测试用 Express app，避免每个用例重复装配配置与 logger。
function createTestApp() {
  const { config, logger } = getTestRuntime();
  const { app } = createApp({
    appOrigin: config.appOrigin,
    logger,
  });

  return app;
}

function createTestServers({
  config: overrides,
  logger = getTestRuntime().logger,
  shutdownTimeoutMs,
} = {}) {
  const { config: defaults } = getTestRuntime();
  const config = { ...defaults, httpPort: 0, httpsPort: 0, ...overrides };
  const { app, level15 } = createApp({
    appOrigin: config.appOrigin,
    logger,
    wordle: config.wordle,
  });
  const servers = createServers({
    app,
    level15,
    config,
    logger,
    shutdownTimeoutMs,
  });

  return { app, config, servers };
}

async function createStartedTestServers(options) {
  const runtime = createTestServers(options);
  const { servers } = runtime;
  await servers.start();
  return {
    ...runtime,
    httpPort: servers.httpServer.address().port,
    httpsPort: servers.httpsServer.address().port,
    close: servers.stop,
  };
}

function getDailyPassword() {
  return getLevel12DailyPassword();
}

module.exports = {
  createSilentLogger,
  createTestApp,
  createTestServers,
  createStartedTestServers,
  getDailyPassword,
  getTestRuntime,
};
