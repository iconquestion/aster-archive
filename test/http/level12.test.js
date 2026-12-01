const request = require('supertest');
const { createApp } = require('../../src/app');
const { getLevel12DailyPassword } = require('../../src/levels/12');
const { createSilentLogger } = require('../helpers/createTestApp');

const base = '/api/12';
const rooms = base + '/get_room_info';

function createClient(appOrigin = 'https://localhost:8443') {
  const { app } = createApp({ appOrigin, logger: createSilentLogger() });
  return { client: request(app), agent: request.agent(app) };
}

function login(client) {
  return client
    .post(base + '/login')
    .type('form')
    .send({ username: 'admin', password: getLevel12DailyPassword() });
}

function cookieAttributes(cookie) {
  return cookie.split(';').map((part) => part.trim());
}

function cookieAtPath(response, path) {
  return response.headers['set-cookie'].find((cookie) =>
    cookieAttributes(cookie).includes(`Path=${path}`)
  );
}

function sessionCookie(response) {
  return cookieAtPath(response, base).split(';', 1)[0];
}

test('issues an opaque level-scoped Cookie and uses the session for status and rooms', async () => {
  const { client, agent } = createClient();
  const password = getLevel12DailyPassword();
  await client
    .get(base + '/session')
    .expect('Cache-Control', 'no-store')
    .expect(200, { authenticated: false });
  await client
    .get(rooms + '?room_id=13')
    .set('Cookie', 'bibilabu=' + password)
    .expect('Cache-Control', 'no-store')
    .expect(401);

  const response = await login(agent)
    .expect('Cache-Control', 'no-store')
    .expect(200);
  const cookie = cookieAtPath(response, base);
  const legacy = cookieAtPath(response, rooms);
  expect(cookieAttributes(cookie)).toEqual(
    expect.arrayContaining([
      expect.stringMatching(/^bibilabu=[a-f0-9]{64}$/),
      `Path=${base}`,
      expect.stringMatching(/^Expires=.+$/),
      'HttpOnly',
      'SameSite=Lax',
    ])
  );
  expect(cookieAttributes(legacy)).toEqual(
    expect.arrayContaining([
      'bibilabu=',
      `Path=${rooms}`,
      expect.stringMatching(/^Expires=Thu, 01 Jan 1970/),
    ])
  );

  await agent
    .get(base + '/session')
    .expect(200, { authenticated: true, username: 'admin' });
  await agent
    .get(rooms + '?room_id=13')
    .expect('Cache-Control', 'no-store')
    .expect(200);
  await createClient()
    .client.get(base + '/session')
    .set('Cookie', sessionCookie(response))
    .expect(200, { authenticated: false });
});

test('rotates a client session on re-login and idempotently revokes it on logout without affecting another client', async () => {
  const { client, agent } = createClient();
  const first = sessionCookie(await login(agent).expect(200));
  const other = sessionCookie(await login(client).expect(200));
  const replacement = sessionCookie(await login(agent).expect(200));
  expect(new Set([first, other, replacement]).size).toBe(3);

  await client
    .get(rooms + '?room_id=13')
    .set('Cookie', first)
    .expect(401);
  await agent
    .get(base + '/session')
    .expect(200, { authenticated: true, username: 'admin' });

  const logout = await agent
    .post(base + '/logout')
    .expect('Cache-Control', 'no-store')
    .expect(200, { message: '已退出登录' });
  expect(cookieAttributes(cookieAtPath(logout, base))).toEqual(
    expect.arrayContaining([
      'bibilabu=',
      `Path=${base}`,
      'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
      'HttpOnly',
      'SameSite=Lax',
    ])
  );
  await agent.post(base + '/logout').expect(200);
  await agent.get(base + '/session').expect(200, { authenticated: false });
  await client
    .get(rooms + '?room_id=13')
    .set('Cookie', replacement)
    .expect(401);
  await client
    .get(rooms + '?room_id=13')
    .set('Cookie', other)
    .expect(200);
});

test('expires server-side at Beijing midnight and issues a fresh session using the next daily password', async () => {
  jest.useFakeTimers({
    now: Date.parse('2026-12-31T15:59:59.000Z'),
    doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'clearTimeout'],
  });

  try {
    const { client } = createClient();
    const yesterdayPassword = getLevel12DailyPassword();
    const beforeMidnight = await login(client).expect(200);
    const expiredCookie = sessionCookie(beforeMidnight);
    expect(beforeMidnight.headers['set-cookie']).toEqual(
      expect.arrayContaining([
        expect.stringContaining('Expires=Thu, 31 Dec 2026 16:00:00 GMT'),
      ])
    );
    await client
      .get(rooms + '?room_id=13')
      .set('Cookie', expiredCookie)
      .expect(200);

    jest.setSystemTime(Date.parse('2026-12-31T16:00:00.000Z'));
    await client
      .get(base + '/session')
      .set('Cookie', expiredCookie)
      .expect(200, { authenticated: false });
    await client
      .get(rooms + '?room_id=13')
      .set('Cookie', expiredCookie)
      .expect(401);
    await client
      .post(base + '/login')
      .send({ username: 'admin', password: yesterdayPassword })
      .expect(401);

    const afterMidnight = await login(client).expect(200);
    expect(afterMidnight.headers['set-cookie']).toEqual(
      expect.arrayContaining([
        expect.stringContaining('Expires=Fri, 01 Jan 2027 16:00:00 GMT'),
      ])
    );
    await client
      .get(rooms + '?room_id=13')
      .set('Cookie', sessionCookie(afterMidnight))
      .expect(200);
  } finally {
    jest.useRealTimers();
  }
});

test('rejects malformed login parameters and strictly validates room numbers after authorization', async () => {
  const { client, agent } = createClient();
  const password = getLevel12DailyPassword();

  for (const body of [
    {},
    { username: ['admin'], password },
    { username: 'admin', password: [password] },
    { username: 'admin', password: 1234 },
    { username: 'admin', password: password + ' ' },
    { username: 'admin', password: '123' },
  ]) {
    await client
      .post(base + '/login')
      .send(body)
      .expect('Cache-Control', 'no-store')
      .expect(400);
  }

  await client
    .post(base + '/login')
    .type('json')
    .send('{"username":')
    .expect('Cache-Control', 'no-store')
    .expect(400);
  await client
    .post(base + '/login')
    .send({ username: 'guest', password })
    .expect(401);
  await login(agent).expect(200);

  for (const query of [
    '',
    '?room_id=0',
    '?room_id=100',
    '?room_id=013',
    '?room_id=13.0',
    '?room_id=13%0A',
    '?room_id=13&room_id=1',
  ]) {
    await agent.get(rooms + query).expect(400);
  }

  for (const roomId of ['1', '99']) {
    await agent.get(rooms).query({ room_id: roomId }).expect(200, {
      message: '无此房间对应的信息。',
    });
  }
});

test.each([
  ['https://www.iconquestion.com', undefined],
  ['http://localhost:8080', 'https'],
])(
  'sets Secure on issued and cleared cookies for HTTPS origin %s / proxy scheme %s',
  async (appOrigin, scheme) => {
    const { client } = createClient(appOrigin);
    const response = await login(client)
      .set(scheme ? { 'X-Forwarded-Proto': scheme } : {})
      .expect(200);
    const logout = await client
      .post(base + '/logout')
      .set(scheme ? { 'X-Forwarded-Proto': scheme } : {})
      .set('Cookie', sessionCookie(response))
      .expect(200);

    for (const cookie of [
      ...response.headers['set-cookie'],
      ...logout.headers['set-cookie'],
    ]) {
      expect(cookieAttributes(cookie)).toEqual(
        expect.arrayContaining(['Secure', 'SameSite=Lax'])
      );
    }
  }
);
