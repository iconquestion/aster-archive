/**
 * 构件：第 18 关 Range 分段读取路由
 * 作用：限制单次 Range 读取范围，引导玩家分段拼接完整文本线索。
 * 数据结构：使用 FULL_TEXT 保存 UTF-8 原始字节，MAX_RANGE_SIZE 控制分段宽度。
 * 控制：由 Express 应用装配模块挂载到 /api/18。
 */
const express = require('express');
const router = express.Router();

// Harry Dacre《Daisy Bell》的副歌，将 do 替换为下一关的 flag。
const FULL_TEXT = Buffer.from(
  [
    'Daisy, Daisy, give me your answer, 19-h9m4q2z8xc!',
    "I'm half crazy, all for the love of you!",
    "It won't be a stylish marriage,",
    "I can't afford a carriage,",
    "But you'll look sweet",
    'On the seat',
    'Of a bicycle built for two!',
  ].join('\n'),
  'utf8'
);
const MAX_RANGE_SIZE = 16;

function sendMessage(res, status, message) {
  const body = Buffer.from(JSON.stringify({ message }), 'utf8');
  return res
    .status(status)
    .set({
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': String(body.length),
    })
    .end(body);
}

function rejectRange(res, message) {
  res.set('Content-Range', `bytes */${FULL_TEXT.length}`);
  return sendMessage(res, 416, message);
}

router.get('/', (req, res) => {
  res.set({
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-store',
  });

  // 此资源存在，但没有 ETag 或 Last-Modified 可供匹配。
  const ifMatch = req.get('If-Match');
  if (ifMatch !== undefined && ifMatch !== '*') {
    return res.status(412).end();
  }
  if (req.get('If-None-Match') === '*') {
    return res.status(304).end();
  }

  const range = req.get('Range');
  const [, unit, spec] =
    /^([\w!#$%&'*+.^\x60|~-]+)=[ \t]*(.*)$/.exec(range ?? '') ?? [];
  if (
    req.method !== 'GET' ||
    range === undefined ||
    req.get('If-Range') !== undefined ||
    (unit && unit.toLowerCase() !== 'bytes')
  ) {
    return sendMessage(res, 200, 'One measure at a time.');
  }

  const [, first, last] = /^(\d*)-(\d*)$/.exec(spec ?? '') ?? [];
  if (!first && !last) {
    return rejectRange(res, 'Invalid range format');
  }
  if (!first || !last) {
    return rejectRange(res, 'Too greedy...');
  }

  const total = FULL_TEXT.length;
  const totalBytes = BigInt(total);
  const firstPos = BigInt(first);
  const lastPos = BigInt(last);
  if (firstPos >= totalBytes || lastPos < firstPos) {
    return rejectRange(res, 'Requested Range Not Satisfiable');
  }

  // 截到文本末尾后，偏移量才转换为 Number，避免大整数精度丢失。
  const start = Number(firstPos);
  const end = lastPos >= totalBytes ? total - 1 : Number(lastPos);
  const length = end - start + 1;
  if (length > MAX_RANGE_SIZE) {
    return rejectRange(res, `Range too large. Max ${MAX_RANGE_SIZE} bytes.`);
  }

  return res
    .status(206)
    .set({
      'Content-Range': `bytes ${start}-${end}/${total}`,
      'Content-Type': 'text/plain; charset=utf-8',
      'Content-Length': String(length),
    })
    .end(FULL_TEXT.subarray(start, end + 1));
});

module.exports = router;
