const request = require('supertest');
const { createStartedTestServers } = require('../helpers/createTestApp');

describe('GET /api/status', () => {
  let runtime;

  beforeAll(async () => {
    runtime = await createStartedTestServers();
  });

  afterAll(async () => {
    await runtime?.close();
  });

  test('returns ok response', async () => {
    const res = await request(`http://127.0.0.1:${runtime.httpPort}`).get(
      '/api/status'
    );

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ message: 'ok' });
  });
});
