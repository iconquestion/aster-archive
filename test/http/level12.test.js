// 第 12 关（售货机认证）测试：登录态 Cookie、13 号房线索、参数校验与北京时间零点过期。
const request = require('supertest');
const { createApp } = require('../../src/app');
const { getLevel12DailyPassword } = require('../../src/levels/12');
const { createSilentLogger } = require('../helpers/createTestApp');

const base = '/api/12';
const rooms = base + '/get_room_info';

function createClient() {
  const { app } = createApp({
    appOrigin: 'https://localhost:8443',
    logger: createSilentLogger(),
  });
  return { client: request(app), agent: request.agent(app) };
}

function login(client, password = getLevel12DailyPassword()) {
  return client
    .post(base + '/login')
    .type('form')
    .send({ username: 'admin', password });
}

function sessionCookie(response) {
  return response.headers['set-cookie']
    .find((cookie) => cookie.includes(`Path=${base};`))
    .split(';', 1)[0];
}

// 未登录拒绝；登录后查 13 号房得线索，登出后旧 Cookie 失效
test('requires login, unlocks room 13 clue, and revokes session on logout', async () => {
  const { client, agent } = createClient();
  await client.get(rooms + '?room_id=13').expect(401);

  const loggedIn = await login(agent)
    .expect('Cache-Control', 'no-store')
    .expect(200);
  const cookie = sessionCookie(loggedIn);

  await agent
    .get(base + '/session')
    .expect(200, { authenticated: true, username: 'admin' });
  const room = await agent.get(rooms + '?room_id=13').expect(200);
  expect(room.body.message).toMatch(/\b13-[a-z0-9]{10}\b/);

  await agent.post(base + '/logout').expect(200);
  await agent.get(base + '/session').expect(200, { authenticated: false });
  await client
    .get(rooms + '?room_id=13')
    .set('Cookie', cookie)
    .expect(401);
});

// 拦截空参数、错误口令与越界房间号；非 13 号房不泄露线索
test('rejects invalid credentials and invalid room IDs', async () => {
  const { client, agent } = createClient();
  await client
    .post(base + '/login')
    .send({})
    .expect(400);
  await login(client, '0000').expect(401);

  await login(agent).expect(200);
  await agent.get(rooms).expect(400);
  await agent.get(rooms + '?room_id=0').expect(400);
  await agent.get(rooms + '?room_id=100').expect(400);
  const missing = await agent.get(rooms + '?room_id=1').expect(200);
  expect(missing.body.message).not.toMatch(/\b13-[a-z0-9]{10}\b/);
});

// 跨北京时间 00:00 后旧会话与昨日口令同时失效，新口令可正常登录
test('expires sessions at Beijing midnight', async () => {
  jest.useFakeTimers({
    now: Date.parse('2026-12-31T15:59:59.000Z'),
    doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'clearTimeout'],
  });

  try {
    const { client } = createClient();
    const yesterdayPassword = getLevel12DailyPassword();
    const cookie = sessionCookie(await login(client).expect(200));

    await client
      .get(rooms + '?room_id=13')
      .set('Cookie', cookie)
      .expect(200);

    jest.setSystemTime(Date.parse('2026-12-31T16:00:00.000Z'));
    await client
      .get(rooms + '?room_id=13')
      .set('Cookie', cookie)
      .expect(401);
    await login(client, yesterdayPassword).expect(401);

    const fresh = sessionCookie(await login(client).expect(200));
    await client
      .get(rooms + '?room_id=13')
      .set('Cookie', fresh)
      .expect(200);
  } finally {
    jest.useRealTimers();
  }
});
