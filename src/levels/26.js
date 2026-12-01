/**
 * 第 26 关：远程档案移交。
 * 接收 JSON 和表单；跨源预检故意不授权额外请求头，回执也不暴露给脚本。
 */
const express = require('express');

const router = express.Router();
const archiveId = 'AR-026';
const receipt = '27-q8v6j6d6d4';

router.options('/', (req, res) => {
  res.set('Allow', 'POST, OPTIONS');
  if (req.get('Origin') && req.get('Access-Control-Request-Method')) {
    res.set('Access-Control-Allow-Origin', '*');
    res.set('Access-Control-Allow-Methods', 'POST');
  }
  res.status(204).end();
});

router.post('/', (req, res) => {
  res.set('Access-Control-Allow-Origin', '*');
  res.set('Cache-Control', 'no-store');

  if (req.body?.archiveId !== archiveId) {
    return res.status(400).json({ success: false, message: '档案编号不符。' });
  }

  res.set('X-Archive-Receipt', receipt);
  return res.json({
    success: true,
    archiveId,
    message: '档案移交成功，远程馆藏处已签发回执。',
  });
});

module.exports = router;
