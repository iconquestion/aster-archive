const request = require('supertest');
const { createTestApp } = require('../helpers/createTestApp');

const app = createTestApp();
const origin = 'https://archive.example';
const archiveId = 'AR-026';
const receipt = '27-q8v6j6d6d4';

test('preflight permits the origin and POST but does not allow the JSON content type', async () => {
  const response = await request(app)
    .options('/api/26')
    .set('Origin', origin)
    .set('Access-Control-Request-Method', 'POST')
    .set('Access-Control-Request-Headers', 'content-type')
    .expect(204)
    .expect('Allow', 'POST, OPTIONS')
    .expect('Access-Control-Allow-Origin', '*')
    .expect('Access-Control-Allow-Methods', 'POST');

  expect(response.headers['access-control-allow-headers']).toBeUndefined();
  expect(response.headers['access-control-expose-headers']).toBeUndefined();
});

test.each(['json', 'form'])(
  'accepts a %s transfer and sends a receipt without exposing it to scripts',
  async (type) => {
    const response = await request(app)
      .post('/api/26')
      .set('Origin', origin)
      .type(type)
      .send({ archiveId })
      .expect(200)
      .expect('Access-Control-Allow-Origin', '*')
      .expect('X-Archive-Receipt', receipt);

    expect(response.body).toEqual({
      success: true,
      archiveId,
      message: expect.any(String),
    });
    expect(JSON.stringify(response.body)).not.toContain(receipt);
    expect(response.headers['access-control-expose-headers']).toBeUndefined();
    expect(response.headers['set-cookie']).toBeUndefined();
  }
);

test('rejects an unknown archive without issuing a receipt', async () => {
  const response = await request(app)
    .post('/api/26')
    .type('form')
    .send({ archiveId: 'unknown' })
    .expect(400)
    .expect('Access-Control-Allow-Origin', '*');
  expect(response.body.success).toBe(false);
  expect(response.headers['x-archive-receipt']).toBeUndefined();
});
