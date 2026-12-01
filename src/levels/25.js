/** 第 25 关档案接口：服务端始终返回完整档案。 */
const express = require('express');

const router = express.Router();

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

router.get('/', (_req, res) => {
  res.set('Cache-Control', 'no-store').json({ records });
});

module.exports = router;
