// 第 20 关（Wordle）测试：无状态 JWT 局内计分、6 次上限、重置、非法输入拦截与缺密钥 503 降级。
const crypto = require('node:crypto');
const request = require('supertest');
const { createApp } = require('../../src/app');

const jwtSecret = 'a1'.repeat(32);
const answerSecret = 'b2'.repeat(32);
const gameId = '00000000000000000000000000000015';
const answer = 'AHIKFYKKSW';
const mixedGuess = 'aHkiKkkkaa';
const miss = 'AAAAAAAAAA';
const startTime = 1_800_000_000_000;

function createClient(options) {
  const { app } = createApp({
    appOrigin: 'https://localhost:8443',
    logger: { error: jest.fn() },
    wordle: { jwtSecret, answerSecret, now: () => startTime, ...options },
  });
  const client = request(app);
  return {
    app,
    client,
    init: () => client.post('/api/20/init').send({}),
    reset: () => client.post('/api/20/reset').send({}),
    guess: (token, guess) => {
      const submission = client.post('/api/20/guess').send({ guess });
      return token === undefined
        ? submission
        : submission.set('Cookie', `wordle_game=${token}`);
    },
  };
}

function issuedToken(response) {
  return response.headers['set-cookie'][0]
    .split(';', 1)[0]
    .slice('wordle_game='.length);
}

function useFixtureGameId() {
  jest
    .spyOn(crypto, 'randomBytes')
    .mockReturnValueOnce(Buffer.from(gameId, 'hex'));
}

// 开局下发 6 次机会的 JWT Cookie，并正确计算大小写混合与重复字母的命中状态
test('init starts a round and guess scores mixed-case repeated letters', async () => {
  useFixtureGameId();
  const { client, init, guess } = createClient();
  await client.get('/20-x2k8t5m9qw/').expect(200);

  const created = await init().expect('Cache-Control', 'no-store').expect(200);
  expect(created.body).toEqual({ remainingAttempts: 6, status: 'active' });

  const advanced = await guess(issuedToken(created), mixedGuess).expect(200);
  expect(advanced.body).toEqual({
    feedback: [
      'exact',
      'exact',
      'partial',
      'partial',
      'absent',
      'absent',
      'exact',
      'exact',
      'absent',
      'absent',
    ],
    exact: 4,
    partial: 2,
    remainingAttempts: 5,
    status: 'active',
  });
});

// 猜中答案返回第 21 关 flag 与可访问入口
test('winning guess returns the next level flag and route', async () => {
  useFixtureGameId();
  const { client, init, guess } = createClient();
  const token = issuedToken(await init().expect(200));

  const winner = await guess(token, answer.toLowerCase()).expect(200);
  expect(winner.body).toMatchObject({
    exact: 10,
    partial: 0,
    status: 'won',
    remainingAttempts: 5,
    flag: '21-t8d0v9c2c4',
    nextLevel: '/21-t8d0v9c2c4/',
  });
  await client.get(winner.body.nextLevel).expect(200);
});

// 连续猜错 6 次结束本局且不给 flag，继续提交返回 409 round_finished
test('sixth miss finishes the round and rejects further guesses', async () => {
  useFixtureGameId();
  const { init, guess } = createClient();
  let token = issuedToken(await init().expect(200));

  let last;
  for (let i = 0; i < 6; i += 1) {
    last = await guess(token, miss).expect(200);
    token = issuedToken(last);
  }
  expect(last.body).toMatchObject({ status: 'lost', remainingAttempts: 0 });
  expect(last.body).not.toHaveProperty('flag');

  const exhausted = await guess(token, answer).expect(409);
  expect(exhausted.body).toEqual({ code: 'round_finished' });
});

// 拦截缺失/篡改 JWT（401）与非法猜测（400）；reset 可重开满次数新局
test('reset starts a fresh game and invalid tokens or guesses are rejected', async () => {
  const { app, init, guess } = createClient({ now: Date.now });
  const token = issuedToken(await init().expect(200));

  for (const invalidToken of [undefined, 'not-a-jwt', `${token}x`]) {
    const res = await guess(invalidToken, answer).expect(401);
    expect(res.body).toEqual({ code: 'invalid_game_token' });
  }
  for (const invalidGuess of ['', 'SHORT', 'ABCDEFGHI1']) {
    const res = await guess(token, invalidGuess).expect(400);
    expect(res.body).toEqual({ code: 'invalid_guess' });
  }

  const agent = request.agent(app);
  await agent.post('/api/20/init').expect(200);
  await agent.post('/api/20/guess').send({ guess: miss }).expect(200);
  await agent.post('/api/20/reset').expect(200);
  const afterReset = await agent
    .post('/api/20/guess')
    .send({ guess: miss })
    .expect(200);
  expect(afterReset.body.remainingAttempts).toBe(5);
});

// 服务端未配置密钥时仅第 20 关降级 503，不影响 /api/status
test('unavailable Wordle keys return 503 without affecting /api/status', async () => {
  const { client, init } = createClient({ jwtSecret: '' });
  const res = await init().expect('Cache-Control', 'no-store').expect(503);
  expect(res.body).toEqual({ code: 'game_unavailable' });
  await client.get('/api/status').expect(200);
});
