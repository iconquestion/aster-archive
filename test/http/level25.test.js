// 第 25 关（客户端脱敏档案）测试：API 加密响应、Service Worker 解密防篡改与可见性/Unicode 隐藏计数。
const { webcrypto } = require('node:crypto');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const request = require('supertest');
const { createTestApp } = require('../helpers/createTestApp');

const client = request(createTestApp());
const workerPath = path.join(__dirname, '../../public/25-v5f2b5h0e9/sw.js');
const { decryptRecord, redactRecord } = vm.runInNewContext(
  `${readFileSync(workerPath, 'utf8')}\n({ decryptRecord, redactRecord });`,
  {
    self: { addEventListener() {} },
    atob,
    TextDecoder,
    TextEncoder,
    crypto: webcrypto,
  },
  { filename: workerPath }
);

// Worker 能解密三条档案密文，绝密档案解出第 26 关入口
test.each([
  ['AR-018', false],
  ['AR-042', false],
  ['AR-079', true],
])('25 worker decrypts the API record %s', async (id, restricted) => {
  const { body } = await client.get('/api/25').query({ id }).expect(200);
  const record = await decryptRecord(body.data);
  expect(record).toEqual({
    id,
    name: expect.any(String),
    classification: restricted ? '绝密' : expect.any(String),
    data: expect.any(String),
  });
  if (restricted) {
    expect(record.data).toContain('26-h7m2q9x4pl');
  } else {
    expect(record.classification).not.toBe('绝密');
  }
});

// 同 ID 重复请求使用不同 IV，密文被改 1 bit 时解密抛错
test('25 encrypts with a fresh IV and the worker rejects an altered tag', async () => {
  const { body } = await client.get('/api/25?id=AR-079').expect(200);
  const repeat = await client.get('/api/25?id=AR-079').expect(200);
  const bytes = Buffer.from(body.data, 'base64');
  const repeatBytes = Buffer.from(repeat.body.data, 'base64');
  expect(bytes.subarray(0, 12)).not.toEqual(repeatBytes.subarray(0, 12));

  bytes[bytes.length - 1] ^= 1;
  await expect(decryptRecord(bytes.toString('base64'))).rejects.toThrow();
});

// 校验普通档案开关与绝密强制脱敏，且隐藏长度按 Unicode 码点计数（含代理对字符）
test('25 worker uses the visibility preference and counts hidden Unicode code points', () => {
  const record = { id: 'AR-018', classification: '公开', data: '档案𠮷' };
  const masked = { data: '***', hidden: true, hiddenLength: 3 };

  expect(redactRecord(record, [])).toEqual({ ...record, ...masked });
  expect(redactRecord(record, [record.id])).toEqual({
    ...record,
    hidden: false,
    hiddenLength: null,
  });

  const restricted = { ...record, id: 'AR-079', classification: '绝密' };
  expect(redactRecord(restricted, [restricted.id])).toEqual({
    ...restricted,
    ...masked,
  });
});
