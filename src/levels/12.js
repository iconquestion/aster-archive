/**
 * 构件：第 12 关管理员认证路由
 * 作用：每日四位口令用于登录，进程内会话用于房间查询授权。
 */
const express = require('express');
const crypto = require('node:crypto');

const COOKIE_NAME = 'bibilabu';
const DEFAULT_SECRET = 'level-12-daily-password-v1';
const BEIJING_OFFSET = '+08:00';
const dateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: BEIJING_OFFSET,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

let cachedDateKey = '';
let cachedPassword = '';

function getDateKey(now = new Date()) {
  return dateFormatter.format(now);
}

function buildLevel12DailyPassword(dateKey) {
  const digest = crypto
    .createHash('sha256')
    .update(`${DEFAULT_SECRET}:${dateKey}`)
    .digest();
  const passwordNumber = digest.readUInt32BE(0) % 10000;

  return String(passwordNumber).padStart(4, '0');
}

function getLevel12DailyPassword({ now = new Date() } = {}) {
  const dateKey = getDateKey(now);

  if (dateKey !== cachedDateKey) {
    cachedDateKey = dateKey;
    cachedPassword = buildLevel12DailyPassword(dateKey);
  }

  return cachedPassword;
}

function createLevel12Router({ appOrigin } = {}) {
  const router = express.Router();
  const origin = URL.canParse(appOrigin) ? new URL(appOrigin) : null;
  const publicHttps =
    origin?.protocol === 'https:' &&
    !['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname);
  let sessions = new Map();
  let expiresAt = 0;

  function cookieOptions(req) {
    return {
      path: '/api/12',
      httpOnly: true,
      sameSite: 'lax',
      secure:
        publicHttps || req.secure || req.get('X-Forwarded-Proto') === 'https',
    };
  }

  router.use((req, res, next) => {
    const now = new Date();
    const currentTime = now.getTime();
    if (currentTime >= expiresAt) {
      // 所有会话同时到期，替换整张表可避免逐个扫描过期记录。
      const midnight = new Date(`${getDateKey(now)}T00:00:00${BEIJING_OFFSET}`);
      expiresAt = midnight.setUTCDate(midnight.getUTCDate() + 1);
      sessions = new Map();
    }

    const sessionId = req.cookies[COOKIE_NAME];
    const session = sessions.get(sessionId);
    res.locals.level12 = { now, sessionId, session };
    next();
  });

  router.post('/login', (req, res) => {
    const { username, password } = req.body ?? {};
    if (
      typeof username !== 'string' ||
      !username ||
      typeof password !== 'string' ||
      !/^\d{4}$/.test(password)
    ) {
      return res.status(400).json({ message: '请输入用户名和四位数字密码。' });
    }

    if (username !== 'admin') {
      return res.status(401).json({ message: '用户不存在' });
    }

    const { now, sessionId } = res.locals.level12;
    if (password !== getLevel12DailyPassword({ now })) {
      return res.status(401).json({ message: '密码错误' });
    }

    const newSessionId = crypto.randomBytes(32).toString('hex');
    sessions.delete(sessionId);
    sessions.set(newSessionId, {
      username,
      createdAt: now.getTime(),
      expiresAt,
    });

    const options = cookieOptions(req);
    // 旧 Cookie 的路径更具体，必须清除以免房间请求优先发送旧值。
    res.clearCookie(COOKIE_NAME, { ...options, path: '/api/12/get_room_info' });
    res.cookie(COOKIE_NAME, newSessionId, {
      ...options,
      expires: new Date(expiresAt),
    });
    return res.json({ message: '登录成功' });
  });

  router.post('/logout', (req, res) => {
    sessions.delete(res.locals.level12.sessionId);
    const options = cookieOptions(req);
    res.clearCookie(COOKIE_NAME, options);
    res.clearCookie(COOKIE_NAME, { ...options, path: '/api/12/get_room_info' });
    return res.json({ message: '已退出登录' });
  });

  router.get('/session', (_req, res) => {
    const { session } = res.locals.level12;
    return res.json(
      session
        ? { authenticated: true, username: session.username }
        : { authenticated: false }
    );
  });

  router.get('/get_room_info', (req, res) => {
    if (!res.locals.level12.session) {
      return res.status(401).json({ message: '未授权的访问' });
    }

    const roomId = req.query.room_id;
    if (typeof roomId !== 'string' || !/^[1-9]\d?$/.test(roomId)) {
      return res.status(400).json({ message: '房间号必须为 1–99 的整数。' });
    }

    if (roomId !== '13') {
      return res.json({ message: '无此房间对应的信息。' });
    }

    return res.json({
      message:
        '配送备注：请将货品放在门口，不要按门铃。通往三楼的楼梯已封闭，请走屋外应急楼梯。收件人：flag，联系电话：13-k9c3x6n2tw',
    });
  });

  return router;
}

module.exports = { createLevel12Router, getLevel12DailyPassword };
