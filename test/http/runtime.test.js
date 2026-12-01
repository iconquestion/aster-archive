const fs = require('node:fs');
const http = require('node:http');
const { PassThrough } = require('node:stream');
const request = require('supertest');
const {
  createSilentLogger,
  createStartedTestServers,
} = require('../helpers/createTestApp');

const bootstrapCss = '/bootstrap/dist/css/bootstrap.css';
const origin = 'https://archive.example';
const otherOrigin = 'https://other.example';
const letter = '/api/17';

let runtime;
let client;
const logger = { ...createSilentLogger(), error: jest.fn() };

beforeAll(async () => {
  runtime = await createStartedTestServers({
    config: { appOrigin: origin },
    logger,
  });
  client = request(`http://127.0.0.1:${runtime.httpPort}`);
});

afterAll(async () => {
  await runtime?.close();
});

test('preserves parser and static errors as 4xx without logging internal errors', async () => {
  await client
    .post('/api/14/login')
    .type('json')
    .send('{')
    .expect(400, { error: 'invalid request body' });

  await client
    .post('/api/14/login')
    .set('Content-Type', 'application/json; charset=iso-8859-1')
    .send('{}')
    .expect(415, { error: 'Unsupported Media Type' });

  await client.get('/bootstrap/no-such-file').expect(404);
  await client
    .get(bootstrapCss)
    .set('Range', 'bytes=99999999-')
    .expect(416)
    .expect('Content-Range', /^bytes \*\/\d+$/);
  expect(logger.error).not.toHaveBeenCalled();
});

test('logs a server error and returns a generic JSON response', async () => {
  const error = new Error('internal fixture details');
  const stream = new PassThrough();
  jest.spyOn(fs, 'createReadStream').mockImplementationOnce(() => {
    queueMicrotask(() => stream.destroy(error));
    return stream;
  });

  await client
    .get(bootstrapCss)
    .expect('Content-Type', /application\/json/)
    .expect(500, { error: 'internal server error' });
  expect(logger.error).toHaveBeenCalledWith(error.stack);
});

test('delegates an error after sending headers so Express closes the response', async () => {
  const stream = new PassThrough();
  jest.spyOn(fs, 'createReadStream').mockReturnValueOnce(stream);
  stream.write('partial stylesheet');

  const response = await new Promise((resolve, reject) => {
    const req = http.get(
      { hostname: '127.0.0.1', port: runtime.httpPort, path: bootstrapCss },
      (res) => {
        res.once('error', reject);
        res.once('end', () =>
          reject(new Error('Expected the response to abort'))
        );
        res.once('aborted', () => resolve(res.statusCode));
        res.once('data', () => stream.destroy(new Error('late read failure')));
      }
    );
    req.once('error', reject);
  });

  expect(response).toBe(200);
  expect(logger.error).not.toHaveBeenCalled();
});

test('ordinary OPTIONS and CORS preflights advertise different permissions', async () => {
  await client.options('/missing').expect(404);
  await client.options('/api/05').expect(204).expect('Allow', 'POST, OPTIONS');
  const ordinary = await client
    .options(letter)
    .set('Origin', origin)
    .expect(204)
    .expect('Allow', 'GET, HEAD, OPTIONS');
  expect(ordinary.headers).not.toHaveProperty('access-control-allow-methods');

  const preflight = await client
    .options(letter)
    .set('Origin', origin)
    .set('Access-Control-Request-Method', 'GET')
    .expect(204)
    .expect('Access-Control-Allow-Origin', origin)
    .expect('Access-Control-Allow-Methods', 'GET, HEAD');
  expect(preflight.headers).not.toHaveProperty('allow');
  expect(preflight.headers.vary).toBe(
    'Origin, Access-Control-Request-Method, Access-Control-Request-Headers'
  );
});

test('CORS stays scoped to the permitted origin and the level 17 route', async () => {
  const denied = await client
    .get(letter)
    .set('Origin', otherOrigin)
    .expect(200)
    .expect('Vary', 'Origin');
  const noOrigin = await client
    .get(letter)
    .expect(200)
    .expect('Vary', 'Origin');
  const otherRoute = await client
    .get('/api/status')
    .set('Origin', origin)
    .expect(200);
  for (const response of [denied, noOrigin, otherRoute]) {
    expect(response.headers).not.toHaveProperty('access-control-allow-origin');
  }

  const deniedPreflight = await client
    .options(letter)
    .set('Origin', origin)
    .set('Access-Control-Request-Method', 'POST')
    .expect(403);
  expect(deniedPreflight.headers).not.toHaveProperty(
    'access-control-allow-methods'
  );
});
