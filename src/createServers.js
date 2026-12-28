// 监听与停机管理：同时启动 HTTP(8080) 与 HTTPS(8443)，挂接第 15 关 WebSocket 升级，支持单端失败回滚与优雅停机。
const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');

const FORCED_CLEANUP_TIMEOUT_MS = 1000;

function createServers({
  app,
  level15,
  config,
  logger,
  shutdownTimeoutMs = 5000,
}) {
  const httpServer = http.createServer(app);
  const httpsServer = https.createServer(
    {
      key: fs.readFileSync(config.tlsKeyPath),
      cert: fs.readFileSync(config.tlsCertPath),
    },
    app
  );
  const listeners = [
    { server: httpServer, protocol: 'http', port: config.httpPort },
    { server: httpsServer, protocol: 'https', port: config.httpsPort },
  ];
  const sockets = new Set();
  let bindings;
  let startPromise;
  let stopPromise;

  function trackSocket(socket) {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
  }

  // 未完成握手的连接没有上层 TLS socket，因此两层都要跟踪。
  httpsServer.on('secureConnection', trackSocket);
  for (const { server, protocol } of listeners) {
    server.on('connection', trackSocket);
    server.on('upgrade', (req, socket, head) => {
      if (stopPromise) return socket.destroy();
      level15.handleUpgrade(req, socket, head);
    });

    server.prependListener('request', (_req, res) => {
      res.once('finish', () => {
        // close() 只回收当时空闲的连接，进行中的请求完成后再回收一次。
        if (stopPromise) server.closeIdleConnections();
      });
    });
    server.on('error', (err) => {
      if (server.listening)
        logger.error(`${protocol} server: ${err.stack || err}`);
    });
  }

  // 同时绑定 HTTP 与 HTTPS；任一端口失败时回滚已打开的监听。
  function start() {
    if (stopPromise) return Promise.reject(new Error('Servers have stopped'));
    if (startPromise) return startPromise;

    bindings = Promise.allSettled(
      listeners.map(({ server, port }) => listen(server, port))
    );
    startPromise = bindings.then(async (results) => {
      const failed = results.find(({ status }) => status === 'rejected');
      if (failed) {
        await stop();
        throw failed.reason;
      }
      if (stopPromise) return;

      for (const { server, protocol } of listeners) {
        logger.info(
          `Server is running at ${protocol}://localhost:${server.address().port}`
        );
      }
    });
    return startPromise;
  }

  function stop() {
    stopPromise ??= drain();
    return stopPromise;
  }

  // 优雅停机：停止接入新连接、等待在途请求与 WS 收尾，超时后强制关闭剩余 socket。
  async function drain() {
    // 先等正在绑定的操作结束，避免监听器在回滚之后才打开。
    await bindings;
    const draining = Promise.allSettled([
      ...listeners.map(({ server }) => closeListener(server)),
      level15.close(),
    ]).then(async (results) => {
      // 监听器和 WebSocket 服务关闭后，仍可能有 socket 的 close 事件待派发。
      await Promise.all(
        [...sockets].map(
          (socket) => new Promise((resolve) => socket.once('close', resolve))
        )
      );
      const failed = results.find(({ status }) => status === 'rejected');
      if (failed) throw failed.reason;
    });

    const force = setTimeout(() => {
      logger.warn(`Shutdown deadline reached after ${shutdownTimeoutMs} ms`);
      // closeAllConnections() 不覆盖已升级的连接和未完成的 TLS 握手。
      for (const socket of sockets) socket.destroy();
    }, shutdownTimeoutMs);
    let timeout;
    const deadline = new Promise((_, reject) => {
      timeout = setTimeout(() => {
        reject(
          new Error('Shutdown cleanup did not complete after forced close')
        );
      }, shutdownTimeoutMs + FORCED_CLEANUP_TIMEOUT_MS);
    });

    try {
      await Promise.race([draining, deadline]);
    } finally {
      clearTimeout(force);
      clearTimeout(timeout);
    }
  }

  return { httpServer, httpsServer, start, stop };
}

function listen(server, port) {
  return new Promise((resolve, reject) => {
    function onError(err) {
      server.off('error', onError);
      server.off('listening', onListening);
      reject(err);
    }

    function onListening() {
      server.off('error', onError);
      resolve();
    }

    server.once('error', onError);
    server.once('listening', onListening);
    try {
      server.listen(port);
    } catch (err) {
      onError(err);
    }
  });
}

function closeListener(server) {
  if (!server.listening) return;

  return new Promise((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
}

module.exports = { createServers };
