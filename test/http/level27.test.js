const request = require('supertest');
const { createTestApp } = require('../helpers/createTestApp');

const app = createTestApp();

async function followChain(matrix, start) {
  let path = `/api/27/${matrix}/${start}`;
  const visited = [];
  for (let steps = 0; steps < 10; steps += 1) {
    visited.push(path);
    const res = await request(app)
      .get(path)
      .redirects(0)
      .expect('Cache-Control', 'no-store');
    if (res.status !== 301) return { status: res.status, visited };
    path = res.headers.location;
  }
  throw new Error('Redirect chain did not terminate');
}

test('the level 26 receipt opens level 27 without disclosing the answer or next flag', async () => {
  const { headers } = await request(app)
    .post('/api/26')
    .send({ archiveId: 'AR-026' })
    .expect(200);
  const { text } = await request(app)
    .get(`/${headers['x-archive-receipt']}/`)
    .expect(200);
  expect(text).not.toMatch(/028516|28-[a-z0-9]{10}/);
});

test('matrix endpoints follow 301 chains to 200/410 and return 404 on empty or invalid cells', async () => {
  const live = await followChain(1, '4/2');
  expect(live.status).toBe(200);
  expect(live.visited.length).toBeGreaterThanOrEqual(3);

  const gone = await followChain(1, '1/4');
  expect(gone.status).toBe(410);
  expect(gone.visited.length).toBeGreaterThanOrEqual(3);

  await request(app).get('/api/27/1/9/9').expect(404);
  await request(app).get('/api/27/7/1/1').expect(404);
});

test('accepts the valid six-digit answer and rejects invalid or wrong answers', async () => {
  const solved = await request(app)
    .post('/api/27')
    .send({ answer: '028516' })
    .expect(200);
  expect(solved.body).toEqual({
    success: true,
    flag: expect.stringMatching(/^28-[a-z0-9]{10}$/),
  });

  for (const [answer, status] of [
    [28516, 400],
    ['28516', 400],
    ['123456', 200],
  ]) {
    const res = await request(app)
      .post('/api/27')
      .send({ answer })
      .expect(status);
    expect(res.body.success).toBe(false);
    expect(res.body.flag).toBeUndefined();
  }
});
