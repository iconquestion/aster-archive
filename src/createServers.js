/**
 * 构件：协议服务创建模块
 * 作用：创建并管理 HTTP、HTTPS 与 WebSocket 升级入口。
 * 控制：由入口模块调用，接收 Express app、关卡控制对象、配置和日志器。
 */
const fs = require('fs');
const http = require('http');
const https = require('https');

// 这里负责协议层能力和监听控制，不负责 Express 应用本身的路由定义。
function createServers({ app, level15, config, logger }) {
  const tlsOptions = {
    key: fs.readFileSync(config.tlsKeyPath),
    cert: fs.readFileSync(config.tlsCertPath),
  };

  const httpServer = http.createServer(app);
  const httpsServer = https.createServer(tlsOptions, app);

  // WebSocket upgrade 不经过 Express 路由栈，需要在底层 server 显式转发。
  httpServer.on('upgrade', (req, socket, head) => {
    level15.handleUpgrade(req, socket, head, logger);
  });

  httpsServer.on('error', (err) => {
    logger.error(`https_server error: ${err.stack || err}`);
  });

  httpServer.on('error', (err) => {
    logger.error(`http_server error: ${err.stack || err}`);
  });

  function start() {
    // 各协议分别监听，便于后续测试按需选择启动或关闭。
    httpServer.listen(config.httpPort, () => {
      logger.info(`Server is running at http://localhost:${config.httpPort}`);
    });

    httpsServer.listen(config.httpsPort, () => {
      logger.info(`Server is running at https://localhost:${config.httpsPort}`);
    });
  }

  async function stop() {
    await Promise.all([
      closeHttpServer(httpServer),
      closeHttpServer(httpsServer),
      level15.close(),
    ]);
  }

  return {
    httpServer,
    httpsServer,
    start,
    stop,
  };
}

function closeServer(server) {
  return new Promise((resolve, reject) => {
    if (!server.listening) {
      resolve();
      return;
    }

    server.close((err) => {
      if (err) {
        reject(err);
        return;
      }

      resolve();
    });
  });
}

async function closeHttpServer(server) {
  await closeServer(server);

  if (typeof server.closeIdleConnections === 'function') {
    server.closeIdleConnections();
  }

  if (typeof server.closeAllConnections === 'function') {
    server.closeAllConnections();
  }
}

module.exports = {
  createServers,
  closeServer,
};
