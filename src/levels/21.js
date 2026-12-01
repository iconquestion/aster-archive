const express = require('express');
const { setTimeout: wait } = require('node:timers/promises');

const router = express.Router();

router.get('/21', async (_req, res) => {
  res.writeEarlyHints({
    link: '</21-t8d0v9c2c4/overture.txt>; rel=preload; as=fetch',
  });
  await wait(650);
  res.set('Cache-Control', 'no-store').json({
    message:
      new Date().toLocaleDateString() +
      ': 未查询到今晚的演出安排。来听一首序曲放松下吧！',
  });
});

module.exports = { router };
