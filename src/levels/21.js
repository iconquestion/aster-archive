const express = require('express');
const fs = require('node:fs');
const path = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');
const { requireExistingPath } = require('../config');

const guestGuideFilename = 'guest-guide.md';
const guestGuide = fs.readFileSync(
  requireExistingPath(
    path.join(__dirname, '21', guestGuideFilename),
    'Level 21 guest guide'
  )
);
const router = express.Router();

router.get('/21', async (_req, res) => {
  res.writeEarlyHints({
    link: `<${guestGuideFilename}>; rel=preload; as=fetch`,
  });
  await wait(650);
  res.set('Cache-Control', 'no-store').json({
    message: '未查询到今晚的演出安排。',
  });
});

router.get(`/${guestGuideFilename}`, (_req, res) => {
  res.set('Content-Type', 'text/markdown; charset=utf-8').send(guestGuide);
});

module.exports = { router };
