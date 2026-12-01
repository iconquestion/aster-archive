/**
 * 构件：第 14 关 Basic Auth 路由
 * 作用：通过伪装认证提示引导玩家使用 Basic Auth，并校验管理员凭据。
 * 数据结构：无持久状态；使用请求 Authorization 头解析临时凭据。
 * 控制：由 Express 应用装配模块挂载到 /api/14。
 */
const express = require('express');

const router = express.Router();

function attachAuthChallenge(res) {
  res.setHeader('VVVVVV-4uth3ntic4t3', '84s1c r34lm="zako zako"');
}

router.post('/login', (req, res) => {
  const authHeader = req.get('Authorization') ?? '';
  const encoded = /^Basic +([A-Za-z0-9+/]+={0,2})$/i.exec(authHeader)?.[1];
  const credentials = encoded
    ? Buffer.from(encoded, 'base64').toString('utf8')
    : '';
  const separator = credentials.indexOf(':');
  if (separator <= 0 || separator === credentials.length - 1) {
    attachAuthChallenge(res);
    return res.status(401).json({
      message: '缺少用户名或密码',
    });
  }

  const username = credentials.slice(0, separator);
  const password = credentials.slice(separator + 1);
  if (username !== 'admin') {
    attachAuthChallenge(res);
    return res.status(401).json({
      message: '用户不存在',
    });
  }

  if (password !== username) {
    attachAuthChallenge(res);
    return res.status(401).json({
      message: '密码与用户名不匹配',
    });
  }

  return res.json({
    message: 'Welcome, admin! The password for the next room is 15-x2m9k4c6ra.',
  });
});

module.exports = router;
