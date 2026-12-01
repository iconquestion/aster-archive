/** 第 25 关档案接口：服务端返回可由 Service Worker 还原的完整档案。 */
const { createCipheriv, randomBytes } = require('node:crypto');
const express = require('express');

const router = express.Router();
const dataKey = Buffer.from('aster-archive-level25-view-key!!');

const records = [
  {
    id: 'AR-018',
    name: '阅览室登记簿',
    classification: '公开',
    data: '阅览室每日开放，访客须在离开前归还借阅的卷宗。',
  },
  {
    id: 'AR-042',
    name: '编目室交接记录',
    classification: '内部',
    data: '交接时请核对封条与目录；内容隐去后仍应保留原文长度。',
  },
  {
    id: 'AR-079',
    name: '封存设施通行记录',
    classification: '绝密',
    data: '下一处设施的入口：26-h7m2q9x4pl',
  },
];

router.get('/', (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (typeof req.query.id !== 'string' || !req.query.id) {
    return res.status(400).json({ message: '请提供档案编号。' });
  }

  const record = records.find((item) => item.id === req.query.id);
  if (!record) return res.status(404).json({ message: '未找到该档案。' });

  // The key is shared with the worker for the puzzle, not access control.
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', dataKey, iv);
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(record), 'utf8'),
    cipher.final(),
  ]);
  const data = Buffer.concat([iv, encrypted, cipher.getAuthTag()]).toString(
    'base64'
  );
  return res.json({ data });
});

module.exports = router;
