// 服务监听与生命周期测试：验证端口冲突回滚和优雅停机。
const { once } = require('node:events');
const http = require('node:http');
const net = require('node:net');
const WebSocket = require('ws');
const {
  createSilentLogger,
  createTestServers,
  createStartedTestServers,
} = require('../helpers/createTestApp');

async function occupyPort() {
  const server = net.createServer().listen(0);
  await once(server, 'listening');
  return {
    port: server.address().port,
    close: () =>
      new Promise((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}

// HTTP 或 HTTPS 任一端口已被占用时，启动报错并回滚关闭另一端监听
test.each(['httpPort', 'httpsPort'])(
  'startup rolls back the other listener when %s is occupied',
  async (name) => {
    const occupied = await occupyPort();
    const logger = { ...createSilentLogger(), info: jest.fn() };
    const { servers } = createTestServers({
      config: { [name]: occupied.port },
      logger,
    });

    try {
      await expect(servers.start()).rejects.toMatchObject({
        code: 'EADDRINUSE',
      });
      expect(logger.info).not.toHaveBeenCalled();
      expect(servers.httpServer.address()).toBeNull();
      expect(servers.httpsServer.address()).toBeNull();
    } finally {
      await servers.stop();
      await occupied.close();
    }
  }
);

// stop() 会等待在途 HTTP 请求完成，并主动关闭已建立的 WebSocket 连接
test('stop lets in-flight HTTP finish and closes active WebSocket connections', async () => {
  const logger = { ...createSilentLogger(), warn: jest.fn() };
  const runtime = await createStartedTestServers({ logger });
  const { servers, httpPort, httpsPort } = runtime;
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
    });
    const completed = once(request, 'response').then(async ([response]) => {
      response.resume();
      await once(response, 'end');
      return response.statusCode;
    });
    await once(request, 'information');

    const [status, [closeCode]] = await Promise.all([
      completed,
      wsClosed,
      servers.stop(),
    ]);
    expect(status).toBe(200);
    expect(closeCode).toBe(1001);
    expect(logger.warn).not.toHaveBeenCalled();
  } finally {
    ws.terminate();
    await runtime.close();
  }
});
