/**
 * 构件：第 17 关 Trailer 响应路由
 * 作用：输出 chunked 响应，并将下一关线索隐藏在 HTTP Trailer 头中。
 * 数据结构：无持久状态；通过响应头和 Trailer 表达协议级线索。
 * 控制：由 Express 应用装配模块挂载到 /api/17。
 */
const express = require('express');

const router = express.Router();
const letter = JSON.stringify({
  message:
    '在这个世界上，有些东西是无法用言语表达的。' +
    '就像这封信一样，它承载着无尽的情感和回忆......' +
    '我只想把永远爱你写进信的结尾......',
});
const postscript = encodeURIComponent(
  '愿上帝保佑我们渡过这次......我们终会重逢......致我最爱的 18-p3t7w0j6kd'
);

router.get('/', (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Trailer', 'X-Never-Be-Apart');
  res.setHeader('Transfer-Encoding', 'chunked');

  res.write(letter);

  res.addTrailers({
    'X-Never-Be-Apart': postscript,
  });

  res.end();
});

module.exports = router;
