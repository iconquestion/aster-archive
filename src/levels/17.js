/**
 * 构件：第 17 关 Trailer 响应路由
 * 作用：输出 chunked 响应，并将下一关线索隐藏在 HTTP Trailer 头中。
 * 数据结构：无持久状态；通过响应头和 Trailer 表达协议级线索。
 * 控制：由 Express 应用装配模块挂载到 /api/17。
 */
const express = require('express');

const letter = JSON.stringify({
  message:
    '在这个世界上，有些东西是无法用言语表达的。' +
    '就像这封信一样，它承载着无尽的情感和回忆......' +
    '我只想把永远爱你写进信的结尾......',
});
const postscript = encodeURIComponent(
  '愿上帝保佑我们渡过这次......我们终会重逢......致我最爱的 18-p3t7w0j6kd'
);

function createLevel17Router(appOrigin) {
  const router = express.Router();
  const methods = ['GET', 'HEAD'];

  router.get('/', (req, res) => {
    const origin = req.get('Origin');
    res.vary('Origin');
    if (origin && origin === appOrigin) {
      res.set('Access-Control-Allow-Origin', origin);
    }

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Trailer', 'X-Never-Be-Apart');
    res.setHeader('Transfer-Encoding', 'chunked');
    res.write(letter);
    res.addTrailers({ 'X-Never-Be-Apart': postscript });
    res.end();
  });

  router.options('/', (req, res) => {
    res.vary('Origin');
    res.vary('Access-Control-Request-Method');
    res.vary('Access-Control-Request-Headers');

    const origin = req.get('Origin');
    const method = req.get('Access-Control-Request-Method');
    if (origin === undefined || method === undefined) {
      return res
        .set('Allow', [...methods, 'OPTIONS'].join(', '))
        .status(204)
        .end();
    }

    if (
      origin !== appOrigin ||
      !methods.includes(method) ||
      req.get('Access-Control-Request-Headers')
    ) {
      return res.status(403).end();
    }

    return res
      .set('Access-Control-Allow-Origin', origin)
      .set('Access-Control-Allow-Methods', methods.join(', '))
      .status(204)
      .end();
  });

  return router;
}

module.exports = { createLevel17Router };
