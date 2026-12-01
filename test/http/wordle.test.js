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

function createClient(options, appOrigin = 'https://localhost:8443') {
  const { app } = createApp({
    appOrigin,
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

function decodeSegment(segment) {
  return JSON.parse(Buffer.from(segment, 'base64url').toString('utf8'));
}

function claims(token) {
  return decodeSegment(token.split('.')[1]);
}

function useFixtureGameId() {
  jest
    .spyOn(crypto, 'randomBytes')
    .mockReturnValueOnce(Buffer.from(gameId, 'hex'));
}

test('Init issues an HS256 JWT in a scoped cookie and Guess scores mixed-case repeated letters', async () => {
  useFixtureGameId();
  const { client, init, guess } = createClient();
  await client.get('/20-x2k8t5m9qw/').expect(200);
  await client.post('/api/20').send({ guess: answer }).expect(404);

  const created = await init().expect('Cache-Control', 'no-store').expect(200);
  const token = issuedToken(created);
  const [header, payload, signature] = token.split('.');
  const exp = startTime / 1000 + 900;
  expect(created.body).toEqual({
    remainingAttempts: 6,
    status: 'active',
  });
  const [cookie] = created.headers['set-cookie'];
  expect(cookie).toMatch(/^wordle_game=/);
  expect(cookie).toContain('; Path=/api/20;');
  expect(cookie).toContain('; HttpOnly');
  expect(cookie).toContain('; SameSite=Lax');
  expect(cookie).not.toMatch(/; Secure(?:;|$)/);
  expect(cookie).toContain(`; Expires=${new Date(exp * 1000).toUTCString()}`);
  expect(decodeSegment(header)).toEqual({ alg: 'HS256', typ: 'JWT' });
  expect(claims(token)).toEqual({ game_id: gameId, attempts: 0, exp });
  expect(signature).toBe(
    crypto
      .createHmac('sha256', Buffer.from(jwtSecret, 'hex'))
      .update(`${header}.${payload}`)
      .digest('base64url')
  );

  const advanced = await guess(token, mixedGuess).expect(200);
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
  expect(claims(issuedToken(advanced))).toEqual({
    game_id: gameId,
    attempts: 1,
    exp,
  });
  expect(advanced.headers['set-cookie'][0]).toContain(
    `; Expires=${new Date(exp * 1000).toUTCString()}`
  );
});

test('rejects malformed guesses and missing or invalid game tokens', async () => {
  const { client, init, guess } = createClient();
  const token = issuedToken(await init().expect(200));
  const [header, payload, signature] = token.split('.');
  const changedPayload = Buffer.from(
    JSON.stringify({ ...claims(token), attempts: 5 })
  ).toString('base64url');

  for (const invalid of [
    undefined,
    null,
    'not-a-jwt',
    `${header}.${changedPayload}.${signature}`,
    `eyJhbGciOiJub25lIn0.${payload}.`,
  ]) {
    const result = await guess(invalid, answer).expect(401);
    expect(result.body).toEqual({ code: 'invalid_game_token' });
  }
  await client.post('/api/20/guess').send({ token, guess: answer }).expect(401);
  await createClient({ jwtSecret: 'c3'.repeat(32) })
    .guess(token, answer)
    .expect(401);

  await client
    .post('/api/20/guess')
    .set('Cookie', `wordle_game=${token}`)
    .expect(400, { code: 'invalid_guess' });
  for (const invalid of [
    undefined,
    '',
    'ABCDEFGH',
    'ABCDEFGHI',
    'ABCDEFGHIJK',
    'ABCDEFGHI1',
    'ABCDEFGH I',
    'ABCDEFG+HI',
    'ABCDEFGHß',
    'ＡBCDEFGHIJ',
    1234567890,
  ]) {
    const result = await guess(token, invalid).expect(400);
    expect(result.body).toEqual({ code: 'invalid_guess' });
    expect(result.headers['set-cookie']).toBeUndefined();
  }
  const valid = await guess(token, answer).expect(200);
  expect(valid.body.remainingAttempts).toBe(5);
});

test('the sixth miss exhausts the latest token while concurrent uses of its predecessor agree', async () => {
  useFixtureGameId();
  const { init, guess } = createClient();
  let token = issuedToken(await init().expect(200));
  for (let attempts = 1; attempts < 6; attempts += 1) {
    const result = await guess(token, miss).expect(200);
    expect(result.body).toMatchObject({
      status: 'active',
      remainingAttempts: 6 - attempts,
    });
    token = issuedToken(result);
    expect(claims(token).attempts).toBe(attempts);
  }

  const responses = await Promise.all([
    guess(token, miss).expect(200),
    guess(token, miss).expect(200),
  ]);
  const { body } = responses[0];
  expect(responses[1].body).toEqual(body);
  const exhaustedToken = issuedToken(responses[0]);
  expect(issuedToken(responses[1])).toBe(exhaustedToken);
  expect(body).toMatchObject({ status: 'lost', remainingAttempts: 0 });
  expect(body).not.toHaveProperty('flag');
  expect(body).not.toHaveProperty('message');
  expect(claims(exhaustedToken).attempts).toBe(6);
  const exhausted = await guess(exhaustedToken, answer).expect(409);
  expect(exhausted.body).toEqual({ code: 'round_finished' });
});

test.each([0, 5])(
  'returns the Flag for a lowercase winning guess after %i misses',
  async (misses) => {
    useFixtureGameId();
    const { client, init, guess } = createClient();
    let token = issuedToken(await init().expect(200));
    for (let i = 0; i < misses; i += 1) {
      token = issuedToken(await guess(token, miss).expect(200));
    }
    const winner = await guess(token, answer.toLowerCase()).expect(200);
    const { body } = winner;
    expect(body).toMatchObject({
      exact: 10,
      partial: 0,
      status: 'won',
      remainingAttempts: 5 - misses,
      flag: '21-t8d0v9c2c4',
      nextLevel: '/21-t8d0v9c2c4/',
    });
    expect(claims(issuedToken(winner)).attempts).toBe(misses + 1);
    expect(body).not.toHaveProperty('message');
    await client.get(body.nextLevel).expect(200);
  }
);

test('Reset starts a fresh game and existing tokens behave the same across instances', async () => {
  useFixtureGameId();
  let time = startTime;
  const options = { ttlSeconds: 2, now: () => time };
  const first = createClient(options);
  const token = issuedToken(await first.init().expect(200));
  const initial = await first.guess(token, mixedGuess).expect(200);
  const initialToken = issuedToken(initial);

  time += 1000;
  const second = createClient(options);
  const replacement = await second.reset().expect(200);
  expect(replacement.body).toMatchObject({
    status: 'active',
    remainingAttempts: 6,
  });
  const replacementToken = issuedToken(replacement);
  expect(claims(replacementToken)).toMatchObject({
    attempts: 0,
    exp: time / 1000 + 2,
  });
  expect(claims(replacementToken).game_id).not.toBe(gameId);
  const reused = await second.guess(token, mixedGuess).expect(200);
  expect(reused.body).toEqual(initial.body);
  expect(issuedToken(reused)).toBe(initialToken);
  const winner = await first.guess(initialToken, answer).expect(200);
  const afterWin = await second.guess(issuedToken(winner), miss).expect(200);
  expect(afterWin.body.remainingAttempts).toBe(3);

  time += 1000;
  await second.guess(token, answer).expect(401);
  await second.guess(initialToken, answer).expect(401);
  await second.guess(replacementToken, answer).expect(200);
});

test('a cookie jar automatically sends the latest game token and uses the new game after Reset', async () => {
  const { app } = createClient({ now: Date.now });
  const agent = request.agent(app);
  await agent.post('/api/20/init').expect(200);
  for (const remainingAttempts of [5, 4]) {
    const result = await agent
      .post('/api/20/guess')
      .send({ guess: miss })
      .expect(200);
    expect(result.body.remainingAttempts).toBe(remainingAttempts);
  }
  await agent.post('/api/20/reset').expect(200);
  const result = await agent
    .post('/api/20/guess')
    .send({ guess: miss })
    .expect(200);
  expect(result.body.remainingAttempts).toBe(5);
});

test('marks the game cookie Secure for HTTPS through a reverse proxy', async () => {
  const { client } = createClient();
  const result = await client
    .post('/api/20/init')
    .set('X-Forwarded-Proto', 'https')
    .expect(200);
  expect(result.headers['set-cookie'][0]).toMatch(/; Secure(?:;|$)/);
});

test('uses Secure cookies for a public HTTPS origin without the proxy protocol header', async () => {
  const { init, reset, guess } = createClient(
    undefined,
    'https://example.test'
  );
  const started = await init().expect(200);
  const advanced = await guess(issuedToken(started), miss).expect(200);
  const restarted = await reset().expect(200);

  for (const result of [started, advanced, restarted]) {
    expect(result.headers['set-cookie'][0]).toMatch(/; Secure(?:;|$)/);
  }
});

test.each([
  { jwtSecret: '' },
  { answerSecret: 'short' },
  { answerSecret: jwtSecret.toUpperCase() },
])('unavailable Wordle keys only disable the game API', async (options) => {
  const { client, init } = createClient(options);
  const result = await init().expect('Cache-Control', 'no-store').expect(503);
  expect(result.body).toEqual({ code: 'game_unavailable' });
  await client.get('/api/status').expect(200);
});
