const { createDecipheriv } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const request = require('supertest');
const level25Router = require('../../src/levels/25');

const publicDir = path.join(__dirname, '../../public');
const levelDir = path.join(publicDir, '25-v5f2b5h0e9');
const dataKey = Buffer.from('aster-archive-level25-view-key!!');

function createApp() {
  const app = express();
  app.use(express.static(publicDir));
  app.use('/api/25', level25Router);
  return app;
}

function decryptRecord(data) {
  const payload = Buffer.from(data, 'base64');
  const decipher = createDecipheriv(
    'aes-256-gcm',
    dataKey,
    payload.subarray(0, 12)
  );
  decipher.setAuthTag(payload.subarray(-16));
  return JSON.parse(
    Buffer.concat([
      decipher.update(payload.subarray(12, -16)),
      decipher.final(),
    ]).toString('utf8')
  );
}

const app = createApp();

test.each(['AR-018', 'AR-042', 'AR-079'])(
  'returns one authenticated encrypted record for %s',
  async (id) => {
    const response = await request(app)
      .get('/api/25')
      .query({ id })
      .expect('Cache-Control', 'no-store')
      .expect(200);

    expect(response.body).toEqual({ data: expect.any(String) });
    expect(response.headers['set-cookie']).toBeUndefined();
    const record = decryptRecord(response.body.data);
    expect(record).toMatchObject({
      id,
      name: expect.any(String),
      classification: expect.any(String),
      data: expect.any(String),
    });
    expect(record.data).not.toBe('***');
    expect(response.text).not.toContain(record.data);
  }
);

test('uses a fresh ciphertext and rejects a tampered authentication tag', async () => {
  const first = await request(app).get('/api/25?id=AR-079').expect(200);
  const second = await request(app).get('/api/25?id=AR-079').expect(200);
  expect(second.body.data).not.toBe(first.body.data);
  expect(decryptRecord(first.body.data).data).toContain('26-h7m2q9x4pl');

  const tampered = Buffer.from(first.body.data, 'base64');
  tampered[tampered.length - 1] ^= 1;
  expect(() => decryptRecord(tampered.toString('base64'))).toThrow();
});

test('rejects missing, repeated, unknown, and legacy API parameters', async () => {
  await request(app)
    .get('/api/25')
    .expect('Cache-Control', 'no-store')
    .expect(400);
  await request(app).get('/api/25?id=AR-018&id=AR-042').expect(400);
  await request(app).get('/api/25?id=unknown').expect(404);
  await request(app).get('/api/25/AR-018').expect(404);
  await request(app).post('/api/25/login').expect(404);
  await request(app).get('/api/25/state').expect(404);
});

test('keeps the page and worker on the current client protocol', async () => {
  const html = fs.readFileSync(path.join(levelDir, 'index.html'), 'utf8');
  const worker = fs.readFileSync(path.join(levelDir, 'sw.js'), 'utf8');

  await request(app).get('/25-v5f2b5h0e9/').expect(200);
  await request(app).get('/25-v5f2b5h0e9/sw.js').expect(200);
  expect(html).toContain('<script src="/js/analytics.js"></script>');
  expect(html).toMatch(/navigator\.serviceWorker\.register\(\s*['"]\.\/sw\.js/);
  expect(html).toContain("type: 'set-visibility'");
  expect(html).toContain('result.protocol !== 5');
  expect(worker).toContain('const STATE_TTL = 7 * 24 * 60 * 60 * 1000');
  expect(worker).toContain('let pendingState = Promise.resolve()');
  expect(worker).toContain('current.encryptedRecords =');
  expect(worker).toContain(
    'return { ok: true, tabId: state.tabId, protocol: 5 }'
  );
});

test('changes visibility from cached ciphertext without another API fetch', () => {
  const worker = fs.readFileSync(path.join(levelDir, 'sw.js'), 'utf8');
  const start = worker.indexOf('async function updatePreference');
  const end = worker.indexOf("self.addEventListener('install'", start);
  const updatePreference = worker.slice(start, end);

  expect(updatePreference).toContain('state.encryptedRecords?.[id]');
  expect(updatePreference).toContain('decryptRecord(encrypted)');
  expect(updatePreference).not.toContain('fetch(');
});
