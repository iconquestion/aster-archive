// 全局运行时行为测试：验证 4xx/5xx 错误处理策略与第 17 关 CORS 作用域隔离。
const fs = require('node:fs');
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

// 非法 JSON（400）与缺失静态资源（404）不记入 error 日志
test('preserves malformed JSON and missing static files as 4xx without logging errors', async () => {
  await client
    .post('/api/14/login')
    .type('json')
    .send('{')
    .expect(400, { error: 'invalid request body' });
  await client.get('/bootstrap/no-such-file').expect(404);
  expect(logger.error).not.toHaveBeenCalled();
});

// 未知服务端异常记入 error 日志并返回通用 JSON 500，不泄露内部堆栈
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

// 第 17 关 CORS 仅放行配置的 APP_ORIGIN 与 GET/HEAD，不扩散到其他路由或 POST
test('level 17 CORS stays scoped to its permitted origin and route', async () => {
  await client
    .options(letter)
    .set('Origin', origin)
    .set('Access-Control-Request-Method', 'GET')
    .expect(204)
    .expect('Access-Control-Allow-Origin', origin);

  const denied = await client
    .get(letter)
    .set('Origin', otherOrigin)
    .expect(200);
  const otherRoute = await client
    .get('/api/status')
    .set('Origin', origin)
    .expect(200);
  for (const response of [denied, otherRoute]) {
    expect(response.headers).not.toHaveProperty('access-control-allow-origin');
  }

  await client
    .options(letter)
    .set('Origin', origin)
    .set('Access-Control-Request-Method', 'POST')
    .expect(403);
});
