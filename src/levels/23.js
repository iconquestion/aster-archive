const express = require('express');
const { createCipheriv, randomBytes } = require('node:crypto');

const router = express.Router();
const archive = 'flag-24-n2w0c9l1t8';

router.get('/', (_req, res) => {
  const key = randomBytes(32);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([
    cipher.update(archive, 'utf8'),
    cipher.final(),
  ]);

  res.set('Cache-Control', 'no-store').json({
    key: key.toString('hex'),
    iv: iv.toString('hex'),
    ciphertext: ciphertext.toString('hex'),
    tag: cipher.getAuthTag().toString('hex'),
  });
});

module.exports = router;
