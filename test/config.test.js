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
