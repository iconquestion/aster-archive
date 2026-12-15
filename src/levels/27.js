const express = require('express');
const digits = require('./27-digits');

const router = express.Router();

// 每项为 [数字, 左上角 x, 左上角 y]。每组第一笔保留，其余消失。
// prettier-ignore
const layouts = [
  [[0,2,2], [7,1,3], [3,1,1], [5,4,3]],
  [[2,3,2], [6,2,3], [5,4,3], [1,1,1]],
  [[8,3,3], [4,5,3], [2,4,2], [9,2,1]],
  [[5,4,2], [3,3,3], [9,2,2], [4,5,1]],
  [[1,2,3], [9,2,1], [3,3,3], [7,1,2]],
  [[6,4,2], [7,2,3], [5,5,3], [2,3,1]],
];

const answer = layouts.map(([[digit]]) => digit).join('');
const matrices = layouts.map((layout) => {
  const cells = new Map();
  layout.forEach(([digit, x, y], index) => {
    const path = digits[digit].map(([dx, dy]) => `${x + dx}/${y + dy}`);
    path.forEach((point, i) => {
      if (cells.has(point))
        throw new Error(`Duplicate level 27 node: ${point}`);
      cells.set(point, path[i + 1] ?? (index === 0 ? 200 : 410));
    });
  });
  return cells;
});

router.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

router.get('/:matrix/:x/:y', (req, res) => {
  const { matrix, x, y } = req.params;
  if (!/^[1-6]$/.test(matrix)) return res.status(404).end();
  const cell = matrices[Number(matrix) - 1].get(`${x}/${y}`);
  if (typeof cell === 'string') {
    return res.status(301).location(`/api/27/${matrix}/${cell}`).end();
  }
  return res.status(cell ?? 404).end();
});

router.post('/', (req, res) => {
  const guess = req.body?.answer;
  if (typeof guess !== 'string' || !/^[0-9]{6}$/.test(guess)) {
    return res
      .status(400)
      .json({ success: false, message: '请输入六位数字。' });
  }
  if (guess !== answer) {
    return res.json({ success: false, message: '答案不正确。' });
  }
  return res.json({ success: true, flag: '28-m3v8k2r5wx' });
});

module.exports = router;
