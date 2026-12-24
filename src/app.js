/**
 * 构件：Express 应用装配模块
 * 作用：装配通用中间件、静态资源、普通 API 路由与全局错误处理。
 * 数据结构：无持久状态；返回 Express app 与第 15 关 WebSocket 控制对象。
 * 控制：由入口模块创建，并被 server 创建模块挂载到 HTTP/HTTPS 服务。
 */
const express = require('express');
const cookieParser = require('cookie-parser');
const { STATUS_CODES } = require('node:http');
const path = require('path');
const serveIndex = require('serve-index');
const { deployedHome } = require('./deployedHome');
const { requireExistingPath } = require('./config');
const { createLevel12Router } = require('./levels/12');
const { createLevel15 } = require('./levels/15');
const { createLevel17Router } = require('./levels/17');
const { createLevel20Router } = require('./levels/20');

// Express 应用装配。
// 这里只负责中间件、静态资源和常规路由，不直接启动监听端口。
function createApp({ appOrigin, logger, wordle }) {
  const app = express();
  // 这些资源路径是项目实现的一部分，不属于外部环境配置。
  const level08Dir = requireExistingPath(
    path.join(__dirname, '../public/08-c2x8m5q9nv'),
    'Level 08 directory'
  );
  // 源码从 npm 读取前端资源，发布包将用到的文件放在 assets 下。
  const vendorDir =
    path.extname(__filename) === '.cjs'
      ? __dirname
      : path.resolve(__dirname, '../node_modules');
  const bootstrapDir = requireExistingPath(
    path.join(vendorDir, 'bootstrap'),
    'Bootstrap directory'
  );

  // 解析请求体失败时，认证响应也须禁止缓存。
  app.use('/api/12', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  app.use(express.urlencoded({ extended: true }));
  app.use(express.json());
  app.use(cookieParser());

  const home = deployedHome();
  if (home) {
    app.get(['/', '/index.html'], (_req, res) => res.send(home));
  }

  app.use(express.static(path.join(__dirname, '../public')));

  // 08 关需要目录索引展示，因此在静态资源之外额外挂载 serve-index。
  app.use(
    '/08-c2x8m5q9nv/',
    serveIndex(level08Dir, {
      icons: true,
      view: 'details',
    })
  );

  app.use(
    '/bootstrap/',
    express.static(bootstrapDir, {
      fallthrough: false,
    })
  );

  const md5Script = path.join(vendorDir, 'js-md5/build/md5-lite.min.js');
  app.get('/js/md5.js', (_req, res) => {
    res.sendFile(md5Script);
  });

  app.get('/api/status', (_req, res) => {
    res.status(200).json({ message: 'ok' });
  });

  app.use('/api/04', require('./levels/04'));
  app.use('/api/05', require('./levels/05'));
  app.use('/api/06', require('./levels/06'));
  app.use('/api/07', require('./levels/07'));
  app.use('/api/12', createLevel12Router({ appOrigin }));
  app.use('/api/14', require('./levels/14'));
  app.use('/api/16', require('./levels/16'));
  app.use('/api/17', createLevel17Router(appOrigin));
  app.use('/api/18', require('./levels/18'));
  app.use('/api/20', createLevel20Router({ ...wordle, appOrigin }));
  app.use('/api', require('./levels/21').router);
  app.use('/api/22', require('./levels/22'));
  app.use('/api/23', require('./levels/23'));
  app.use('/api/25', require('./levels/25'));
  app.use('/api/26', require('./levels/26'));
  app.use('/api/27', require('./levels/27'));

  app.use((err, _req, res, next) => {
    if (res.headersSent) return next(err);

    const status = [err.status, err.statusCode].find(
      (code) => Number.isInteger(code) && code >= 400 && code < 500
    );
    if (status) {
      if (err.headers) res.set(err.headers);
      const message =
        status === 400 && err.type === 'entity.parse.failed'
          ? 'invalid request body'
          : (STATUS_CODES[status] ?? 'client error');
      return res.status(status).type('json').json({ error: message });
    }

    logger.error(err.stack || err);
    return res
      .status(500)
      .type('json')
      .json({ error: 'internal server error' });
  });

  return {
    app,
    level15: createLevel15(logger),
  };
}

module.exports = {
  createApp,
};
