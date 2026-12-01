/**
 * 构件：第 20 关 Wordle 路由
 * 作用：从签名令牌恢复回合，独立计算猜测反馈和通关线索。
 */
const crypto = require('node:crypto');
const express = require('express');
const { wordleDefaults } = require('../config');

const MAX_ATTEMPTS = 6;
const ANSWER_LENGTH = 10;
const ANSWER_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const ANSWER_RADIX = BigInt(ANSWER_ALPHABET.length);
const FLAG = '21-t8d0v9c2c4';
const GAME_COOKIE = 'wordle_game';
const TOKEN_HEADER = Buffer.from('{"alg":"HS256","typ":"JWT"}').toString(
  'base64url'
);
const KEY_FORMAT = /^[a-f0-9]{64}$/i;

function scoreGuess(guess, answer) {
  const feedback = Array(ANSWER_LENGTH).fill('absent');
  const unmatched = new Map();
  let exact = 0;
  let partial = 0;

  for (let i = 0; i < ANSWER_LENGTH; i += 1) {
    if (guess[i] === answer[i]) {
      feedback[i] = 'exact';
      exact += 1;
    } else {
      unmatched.set(answer[i], (unmatched.get(answer[i]) || 0) + 1);
    }
  }

  for (let i = 0; i < ANSWER_LENGTH; i += 1) {
    const remaining = unmatched.get(guess[i]) || 0;
    if (feedback[i] !== 'exact' && remaining > 0) {
      feedback[i] = 'partial';
      unmatched.set(guess[i], remaining - 1);
      partial += 1;
    }
  }

  return { feedback, exact, partial };
}

function createLevel20Router({
  appOrigin,
  ttlSeconds = wordleDefaults.ttlSeconds,
  jwtSecret = '',
  answerSecret = '',
  now = Date.now,
} = {}) {
  const router = express.Router();
  const origin = URL.canParse(appOrigin) ? new URL(appOrigin) : null;
  const publicHttps =
    origin?.protocol === 'https:' &&
    !['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname);
  const hasKeys =
    KEY_FORMAT.test(jwtSecret) &&
    KEY_FORMAT.test(answerSecret) &&
    jwtSecret.toLowerCase() !== answerSecret.toLowerCase();
  const jwtKey = hasKeys && Buffer.from(jwtSecret, 'hex');
  const answerKey = hasKeys && Buffer.from(answerSecret, 'hex');
  const epochSeconds = () => Math.floor(now() / 1000);

  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!hasKeys) {
      return res.status(503).json({ code: 'game_unavailable' });
    }
    next();
  });

  function sign(input) {
    return crypto
      .createHmac('sha256', jwtKey)
      .update(input)
      .digest('base64url');
  }

  function issueGameCookie(req, res, gameId, attempts, exp) {
    const payload = Buffer.from(
      JSON.stringify({ game_id: gameId, attempts, exp })
    ).toString('base64url');
    const input = `${TOKEN_HEADER}.${payload}`;
    res.cookie(GAME_COOKIE, `${input}.${sign(input)}`, {
      path: '/api/20',
      expires: new Date(exp * 1000),
      httpOnly: true,
      sameSite: 'lax',
      secure:
        publicHttps || req.secure || req.get('X-Forwarded-Proto') === 'https',
    });
  }

  function readToken(token) {
    if (typeof token !== 'string' || token.length > 512) return null;
    const parts = token.split('.');
    const [header, payload, signature] = parts;
    if (
      parts.length !== 3 ||
      header !== TOKEN_HEADER ||
      !/^[\w-]+$/.test(payload) ||
      !/^[\w-]{43}$/.test(signature)
    ) {
      return null;
    }
    const expected = sign(`${header}.${payload}`);
    if (
      !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))
    ) {
      return null;
    }

    let state;
    try {
      state = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    } catch {
      return null;
    }
    if (
      typeof state?.game_id !== 'string' ||
      !/^[a-f0-9]{32}$/.test(state.game_id) ||
      !Number.isInteger(state.attempts) ||
      state.attempts < 0 ||
      state.attempts > MAX_ATTEMPTS ||
      !Number.isSafeInteger(state.exp) ||
      state.exp <= epochSeconds()
    ) {
      return null;
    }
    return state;
  }

  router.post(['/init', '/reset'], (req, res) => {
    const gameId = crypto.randomBytes(16).toString('hex');
    issueGameCookie(req, res, gameId, 0, epochSeconds() + ttlSeconds);
    return res.json({
      status: 'active',
      remainingAttempts: MAX_ATTEMPTS,
    });
  });

  router.post('/guess', (req, res) => {
    const state = readToken(req.cookies?.[GAME_COOKIE]);
    if (!state) {
      return res.status(401).json({ code: 'invalid_game_token' });
    }
    const { game_id: gameId, attempts, exp } = state;
    if (attempts === MAX_ATTEMPTS) {
      return res.status(409).json({ code: 'round_finished' });
    }
    const guess = req.body?.guess;
    if (
      typeof guess !== 'string' ||
      guess.length !== ANSWER_LENGTH ||
      /[^A-Za-z]/.test(guess)
    ) {
      return res.status(400).json({ code: 'invalid_guess' });
    }

    const digest = crypto
      .createHmac('sha256', answerKey)
      .update(gameId)
      .digest();
    let value = digest.readBigUInt64BE(0);
    let answer = '';
    for (let i = 0; i < ANSWER_LENGTH; i += 1) {
      answer = ANSWER_ALPHABET[Number(value % ANSWER_RADIX)] + answer;
      value /= ANSWER_RADIX;
    }
    const score = scoreGuess(guess.toUpperCase(), answer);
    const remainingAttempts = MAX_ATTEMPTS - (attempts + 1);
    issueGameCookie(req, res, gameId, attempts + 1, exp);
    const result = {
      ...score,
      remainingAttempts,
    };

    if (score.exact === ANSWER_LENGTH) {
      return res.json({
        ...result,
        status: 'won',
        flag: FLAG,
        nextLevel: `/${FLAG}/`,
      });
    }
    return res.json({
      ...result,
      status: remainingAttempts ? 'active' : 'lost',
    });
  });

  return router;
}

module.exports = { createLevel20Router };
