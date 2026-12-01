const { execFile } = require('node:child_process');
const { once } = require('node:events');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');
const { promisify } = require('node:util');
const WebSocket = require('ws');
const {
  createSilentLogger,
  createTestServers,
  createStartedTestServers,
  getTestRuntime,
} = require('../helpers/createTestApp');

const run = promisify(execFile);

async function occupyPort() {
  const server = net.createServer().listen(0);
  await once(server, 'listening');
  return { port: server.address().port, close: () => close(server) };
}

function close(server) {
  return new Promise((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
}

test.each(['httpPort', 'httpsPort'])(
  'startup rolls back the other listener when %s is occupied',
  async (name) => {
    const occupied = await occupyPort();
    const logger = { ...createSilentLogger(), info: jest.fn() };
    const { servers } = createTestServers({
      config: { [name]: occupied.port },
      logger,
    });
    const workingListener =
      name === 'httpPort' ? servers.httpsServer : servers.httpServer;
    let boundPort;
    workingListener.once('listening', () => {
      boundPort = workingListener.address().port;
    });

    try {
      const starting = servers.start();
      expect(servers.start()).toBe(starting);
      await expect(starting).rejects.toMatchObject({ code: 'EADDRINUSE' });
      expect(logger.info).not.toHaveBeenCalled();
      expect(boundPort).toBeGreaterThan(0);
      expect(servers.httpServer.address()).toBeNull();
      expect(servers.httpsServer.address()).toBeNull();
    } finally {
      await servers.stop();
      await occupied.close();
    }
  }
);

test('the real process exits 1 when a required listener cannot bind', async () => {
  const occupied = await occupyPort();
  const candidate = await occupyPort();
  await candidate.close();
  const { config } = getTestRuntime();

  try {
    await expect(
      run(process.execPath, [path.join(__dirname, '../../src/index.js')], {
        timeout: 5000,
        env: {
          ...process.env,
          HTTP_PORT: String(candidate.port),
          HTTPS_PORT: String(occupied.port),
          APP_ORIGIN: config.appOrigin,
          TLS_KEY_PATH: config.tlsKeyPath,
          TLS_CERT_PATH: config.tlsCertPath,
        },
      })
    ).rejects.toMatchObject({
      code: 1,
      stderr: expect.stringMatching(/Startup failed: .*EADDRINUSE/),
      stdout: '',
    });
  } finally {
    await occupied.close();
  }
});

test('stop during listener binding does not leave a listener behind', async () => {
  const { servers } = createTestServers();
  const starting = servers.start();
  await Promise.all([starting, servers.stop()]);
  expect(servers.httpServer.address()).toBeNull();
  expect(servers.httpsServer.address()).toBeNull();
});

test('stop lets in-flight HTTP finish and sends a WebSocket close frame', async () => {
  const logger = { ...createSilentLogger(), warn: jest.fn() };
  const runtime = await createStartedTestServers({ logger });
  const { servers, httpPort, httpsPort } = runtime;
  const agent = new http.Agent({ keepAlive: true });
  const ws = new WebSocket(`wss://127.0.0.1:${httpsPort}/api/15/challenge`, {
    rejectUnauthorized: false,
  });

  try {
    await once(ws, 'message');
    const wsClosed = once(ws, 'close');
    const request = http.get({
      hostname: '127.0.0.1',
      port: httpPort,
      path: '/api/21',
      agent,
    });
    const completed = once(request, 'response').then(async ([response]) => {
      response.resume();
      await once(response, 'end');
      return response.statusCode;
    });
    await once(request, 'information');

    const stopping = servers.stop();
    expect(servers.stop()).toBe(stopping);
    const [status, [closeCode]] = await Promise.all([
      completed,
      wsClosed,
      stopping,
    ]);
    expect(status).toBe(200);
    expect(closeCode).toBe(1001);
    expect(logger.warn).not.toHaveBeenCalled();
  } finally {
    agent.destroy();
    ws.terminate();
    await runtime.close();
  }
});

test('the deadline forces pending HTTP requests, TLS handshakes and upgrades closed', async () => {
  const logger = { ...createSilentLogger(), warn: jest.fn() };
  const runtime = await createStartedTestServers({
    logger,
    shutdownTimeoutMs: 250,
  });
  const { servers, httpPort, httpsPort } = runtime;
  const upgraded = once(servers.httpsServer, 'upgrade');
  const ws = new WebSocket(`wss://127.0.0.1:${httpsPort}/api/15/challenge`, {
    rejectUnauthorized: false,
  });
  let request;
  let handshake;

  try {
    await once(ws, 'message');
    ws.pause();
    const [, wsSocket] = await upgraded;
    const wsSocketClosed = jest.fn();
    wsSocket.once('close', wsSocketClosed);

    const incoming = once(servers.httpServer, 'request');
    request = http.request({
      hostname: '127.0.0.1',
      port: httpPort,
      path: '/api/14/login',
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': 2 },
    });
    request.on('error', () => {});
    request.write('{');
    const [pendingRequest] = await incoming;
    const httpSocketClosed = jest.fn();
    pendingRequest.socket.once('close', httpSocketClosed);

    const connecting = once(servers.httpsServer, 'connection');
    handshake = net.connect(httpsPort, '127.0.0.1');
    handshake.on('error', () => {});
    const [handshakeSocket] = await connecting;
    const handshakeSocketClosed = jest.fn();
    handshakeSocket.once('close', handshakeSocketClosed);

    const startedAt = Date.now();
    await servers.stop();
    expect(wsSocketClosed).toHaveBeenCalledTimes(1);
    expect(httpSocketClosed).toHaveBeenCalledTimes(1);
    expect(handshakeSocketClosed).toHaveBeenCalledTimes(1);
    expect(Date.now() - startedAt).toBeLessThan(2000);
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('250 ms'));
    expect(servers.httpServer.listening).toBe(false);
    expect(servers.httpsServer.listening).toBe(false);
  } finally {
    request?.destroy();
    handshake?.destroy();
    ws.resume();
    ws.terminate();
    await runtime.close();
  }
});
