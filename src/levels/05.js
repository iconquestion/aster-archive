/**
 * 构件：第 05 关 HTTP 方法路由
 * 作用：用 Allow 提示玩家用 POST 获取线索。
 * 数据结构：无持久状态。
 * 控制：由 Express 应用装配模块挂载到 /api/05。
 */
const express = require('express');

const router = express.Router();
const allow = 'POST, OPTIONS';

router.options('/', (_req, res) => {
  res.set('Allow', allow).status(204).end();
});

router.post('/', (req, res) => {
  res.json({
    message: '门打开了。门的背后贴着一张字条：06-m4v7q2c9ta',
  });
});

router.all('/', (_req, res) => {
  res.set('Allow', allow).status(405).json({
    message: '门纹丝不动。',
  });
});

module.exports = router;
