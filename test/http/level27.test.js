const request = require('supertest');
const { createTestApp } = require('../helpers/createTestApp');
const digits = require('../../src/levels/27-digits');

const app = createTestApp();

test('the transfer receipt opens the puzzle without disclosing the answer or next flag', async () => {
  const { headers } = await request(app)
    .post('/api/26')
    .send({ archiveId: 'AR-026' })
    .expect(200);
  const { text } = await request(app)
    .get(`/${headers['x-archive-receipt']}/`)
    .expect(200);
  expect(text).toContain('The Shape of Absence');
  expect(text).toContain('9 × 9');
  expect(text).toContain('/api/27/{matrix}/{x}/{y}');
  expect(text).not.toMatch(/028516|28-[a-z0-9]{10}/);
});

// Match a complete HTTP chain against a glyph, ignoring its translation.
function identify(path) {
  const points = path.map((point) => point.split('/').map(Number));
  const left = Math.min(...points.map(([x]) => x));
  const top = Math.min(...points.map(([, y]) => y));
  const shape = points.map(([x, y]) => [x - left, y - top]);
  return digits.findIndex(
    (glyph) => JSON.stringify(glyph) === JSON.stringify(shape)
  );
}

async function readMatrix(matrix) {
  const prefix = `/api/27/${matrix}/`;
  const nodes = new Map();
  const targets = new Set();
  for (let x = 1; x <= 9; x++) {
    for (let y = 1; y <= 9; y++) {
      const point = `${x}/${y}`;
      const { status, headers, text } = await request(app)
        .get(prefix + point)
        .redirects(0)
        .expect('Cache-Control', 'no-store');
      expect(text).toBe('');
      if (status === 301) {
        expect(headers.location).toMatch(new RegExp(`^${prefix}[1-9]/[1-9]$`));
        const next = headers.location.slice(prefix.length);
        expect(targets.has(next)).toBe(false);
        targets.add(next);
        nodes.set(point, next);
      } else {
        expect(headers.location).toBeUndefined();
        expect([200, 404, 410]).toContain(status);
        if (status !== 404) nodes.set(point, status);
      }
    }
  }

  const paths = [];
  const starts = [...nodes.keys()].filter((point) => !targets.has(point));
  for (let point of starts) {
    const path = [];
    while (typeof point === 'string') {
      path.push(point);
      const next = nodes.get(point);
      nodes.delete(point);
      point = next;
    }
    expect([200, 410]).toContain(point);
    expect(path.length).toBeGreaterThanOrEqual(3);
    const digit = identify(path);
    expect(digit).toBeGreaterThanOrEqual(0);
    paths.push({ digit, status: point });
  }
  expect(nodes.size).toBe(0); // A cycle would have no start.
  return paths;
}

test('all 486 cells form disjoint digits and the surviving string unlocks the next flag', async () => {
  const seen = new Set();
  let answer = '';
  for (let matrix = 1; matrix <= 6; matrix++) {
    const paths = await readMatrix(matrix);
    const live = paths.filter((p) => p.status === 200);
    const gone = paths.filter((p) => p.status === 410);
    expect(live).toHaveLength(1);
    expect(gone.length).toBeGreaterThanOrEqual(2);
    expect(gone.length).toBeLessThanOrEqual(4);
    for (const p of gone) expect(p.digit).not.toBe(live[0].digit);
    for (const p of paths) seen.add(p.digit);
    answer += live[0].digit;
  }
  expect(seen.size).toBe(10);
  expect(answer).toBe('028516');
  const { body } = await request(app)
    .post('/api/27')
    .send({ answer })
    .expect(200);
  expect(body).toEqual({
    success: true,
    flag: expect.stringMatching(/^28-[a-z0-9]{10}$/),
  });
});

test.each([
  [28516, 400],
  ['28516', 400],
  ['123456', 200],
])('rejects %p without revealing the flag', async (answer, status) => {
  const { body } = await request(app)
    .post('/api/27')
    .send({ answer })
    .expect(status);
  expect(body.success).toBe(false);
  expect(body.flag).toBeUndefined();
});
