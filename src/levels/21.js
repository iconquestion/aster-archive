const express = require('express');
const path = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');

const analyticsPath = path.join(__dirname, '../../public/js/21.analytics.js');
const earlyHintsLink = '<analytics.js>; rel=preload; as=script';

function createLevel21Result() {
  const delayMs = Math.floor(Math.random() * 2000);
  return { delayMs, message: `你终于跑完了一圈！用时:${delayMs}ms` };
}

const router = express.Router();

router.get('/21', async (_req, res) => {
  res.writeEarlyHints({ link: earlyHintsLink });
  const { delayMs, message } = createLevel21Result();
  await wait(delayMs);
  res.set('Cache-Control', 'no-store').json({ message });
});

router.get('/analytics.js', (_req, res) => {
  res.type('application/javascript').sendFile(analyticsPath);
});

module.exports = { router, analyticsPath, earlyHintsLink, createLevel21Result };
