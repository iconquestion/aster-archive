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

test.each([
  ['AR-018', '公开'],
  ['AR-042', '内部'],
  ['AR-079', '绝密'],
])('25 worker decrypts the API record %s', async (id, classification) => {
  const { body } = await client.get('/api/25').query({ id }).expect(200);
  const record = await decryptRecord(body.data);
  expect(record).toEqual({
    id,
    name: expect.any(String),
    classification,
    data: expect.any(String),
  });
  if (classification === '绝密') {
    expect(record.data).toContain('26-h7m2q9x4pl');
  }
});

test('25 encrypts with a fresh IV and the worker rejects an altered tag', async () => {
  const { body } = await client.get('/api/25?id=AR-079').expect(200);
  const repeat = await client.get('/api/25?id=AR-079').expect(200);
  const bytes = Buffer.from(body.data, 'base64');
  const repeatBytes = Buffer.from(repeat.body.data, 'base64');
  expect(bytes.subarray(0, 12)).not.toEqual(repeatBytes.subarray(0, 12));

  bytes[bytes.length - 1] ^= 1;
  await expect(decryptRecord(bytes.toString('base64'))).rejects.toThrow();
});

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

test('25 includes the shared analytics script', async () => {
  const response = await client.get('/25-v5f2b5h0e9/').expect(200);
  expect(response.text).toContain('<script src="/js/analytics.js"></script>');
});
