// 运行配置加载：按「进程环境变量 > config/.env > 默认值」解析端口、Origin、TLS 证书、日志与第 20 关密钥。
const path = require('node:path');
const fs = require('node:fs');
const dotenv = require('dotenv');

const projectRoot = path.resolve(__dirname, '..');
const wordleDefaults = { ttlSeconds: 900 };

function loadConfig({
  env = process.env,
  envPath = path.join(projectRoot, 'config/.env'),
} = {}) {
  let fileEnv = {};
  try {
    fileEnv = dotenv.parse(fs.readFileSync(envPath));
  } catch (err) {
    if (err.code !== 'ENOENT') {
      throw new Error(`Failed to load env file at ${envPath}: ${err.message}`);
    }
  }

  const read = (name, fallback) =>
    (env[name] ?? fileEnv[name] ?? fallback)?.trim();
  const httpPort = readPort('HTTP_PORT', read('HTTP_PORT', '8080'));
  const httpsPort = readPort('HTTPS_PORT', read('HTTPS_PORT', '8443'));
  if (httpPort === httpsPort) {
    throw new Error('HTTP_PORT and HTTPS_PORT must be different');
  }

  const defaultOrigin = new URL(`https://localhost:${httpsPort}`).origin;
  const appOrigin = read('APP_ORIGIN', defaultOrigin);
  const url = URL.parse(appOrigin);
  if (
    !url ||
    !['http:', 'https:'].includes(url.protocol) ||
    url.origin !== appOrigin
  ) {
    throw new Error('APP_ORIGIN must be a serialized HTTP or HTTPS origin');
  }

  return {
    envPath,
    httpPort,
    httpsPort,
    appOrigin,
    tlsKeyPath: readTlsPath('TLS_KEY_PATH', read('TLS_KEY_PATH')),
    tlsCertPath: readTlsPath('TLS_CERT_PATH', read('TLS_CERT_PATH')),
    logsDir: path.resolve(projectRoot, read('LOGS_DIR') || 'logs'),
    logRotateDatePattern: read('LOG_ROTATE_DATE_PATTERN') || 'YYYY-MM-DD',
    logRotateMaxFiles: read('LOG_ROTATE_MAX_FILES') || '14d',
    logRotateMaxSize: read('LOG_ROTATE_MAX_SIZE') || '20m',
    logRotateZippedArchive: readBoolean(
      'LOG_ROTATE_ZIPPED_ARCHIVE',
      read('LOG_ROTATE_ZIPPED_ARCHIVE') || 'true'
    ),
    wordle: {
      jwtSecret: read('WORDLE_JWT_SECRET', ''),
      answerSecret: read('WORDLE_ANSWER_SECRET', ''),
      ttlSeconds: readPositiveInteger(
        'WORDLE_TOKEN_TTL_SECONDS',
        read('WORDLE_TOKEN_TTL_SECONDS') || String(wordleDefaults.ttlSeconds)
      ),
    },
  };
}

function readPort(name, value) {
  const port = Number(value);
  if (!/^\d+$/.test(value) || port < 1 || port > 65_535) {
    throw new Error(`${name} must be an integer between 1 and 65535`);
  }
  return port;
}

function readTlsPath(name, value) {
  if (!value) throw new Error(`Missing required environment variable: ${name}`);

  const filePath = path.resolve(projectRoot, value);
  if (!fs.statSync(filePath, { throwIfNoEntry: false })?.isFile()) {
    throw new Error(`${name} must point to a regular file: ${filePath}`);
  }
  return filePath;
}

function readPositiveInteger(name, value) {
  const parsed = Number(value);
  if (!/^\d+$/.test(value) || parsed < 1 || parsed > 2_147_483_647) {
    throw new Error(`${name} must be a positive 32-bit integer`);
  }
  return parsed;
}

function readBoolean(name, value) {
  const normalized = value.toLowerCase();
  if (normalized === 'true') return true;
  if (normalized === 'false') return false;
  throw new Error(`${name} must be true or false`);
}

function requireExistingPath(filePath, label) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`${label} does not exist: ${filePath}`);
  }
  return filePath;
}

module.exports = { loadConfig, requireExistingPath, wordleDefaults };
