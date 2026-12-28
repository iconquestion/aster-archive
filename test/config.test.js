// 配置加载测试（src/config.js）：覆盖默认值、env 优先级与非法参数拦截。
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { loadConfig } = require('../src/config');

// loadConfig checks that the paths refer to regular files; it does not parse TLS.
const tls = {
  TLS_KEY_PATH: 'test/config.test.js',
  TLS_CERT_PATH: 'jest.config.js',
};
let tempDir;
let missingEnvPath;

beforeAll(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-config-'));
  missingEnvPath = path.join(tempDir, 'missing.env');
});

afterAll(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});

function configWith(env) {
  return loadConfig({ env: { ...tls, ...env }, envPath: missingEnvPath });
}

// 允许缺少 .env 文件并启用默认端口，相对 TLS 路径按仓库根目录解析
test('accepts a missing env file and resolves relative TLS paths from the project root', () => {
  const projectRoot = path.resolve(__dirname, '..');
  expect(configWith()).toMatchObject({
    httpPort: 8080,
    httpsPort: 8443,
    appOrigin: 'https://localhost:8443',
    tlsKeyPath: path.join(projectRoot, tls.TLS_KEY_PATH),
    tlsCertPath: path.join(projectRoot, tls.TLS_CERT_PATH),
    logsDir: path.join(projectRoot, 'logs'),
    wordle: { ttlSeconds: 900 },
  });
});

// 优先级为：进程环境变量 > .env 文件 > 默认值
test('prefers process settings over file settings and defaults', () => {
  const envPath = path.join(tempDir, '.env');
  fs.writeFileSync(envPath, 'HTTP_PORT=8000\nHTTPS_PORT=9000\n');
  const env = { ...tls, HTTP_PORT: '8001', LOGS_DIR: 'test-logs' };
  expect(loadConfig({ env, envPath })).toMatchObject({
    httpPort: 8001,
    httpsPort: 9000,
    appOrigin: 'https://localhost:9000',
    logsDir: path.resolve(__dirname, '../test-logs'),
  });
  expect(env).not.toHaveProperty('HTTPS_PORT');
});

// 拦截越界/冲突端口、非法 Origin 格式与非普通文件的 TLS 路径
test('rejects invalid ports, origins and TLS paths', () => {
  for (const [env, error] of [
    [{ HTTP_PORT: '0' }, 'HTTP_PORT'],
    [{ HTTPS_PORT: '65536' }, 'HTTPS_PORT'],
    [{ HTTP_PORT: '8443' }, 'must be different'],
    [{ APP_ORIGIN: 'ftp://example.com' }, 'APP_ORIGIN'],
    [{ APP_ORIGIN: 'https://example.com/' }, 'APP_ORIGIN'],
    [{ APP_ORIGIN: 'https://user@example.com' }, 'APP_ORIGIN'],
    [{ TLS_KEY_PATH: tempDir }, 'TLS_KEY_PATH must point to a regular file'],
    [
      { TLS_CERT_PATH: missingEnvPath },
      'TLS_CERT_PATH must point to a regular file',
    ],
  ]) {
    expect(() => configWith(env)).toThrow(error);
  }
});
