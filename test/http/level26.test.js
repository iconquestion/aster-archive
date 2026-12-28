// 第 26 关（远程档案移交）测试：CORS 预检限制、表单/JSON 回执响应头与未知档案拒绝。
const request = require('supertest');
const { createTestApp } = require('../helpers/createTestApp');

const app = createTestApp();
const origin = 'https://archive.example';
const archiveId = 'AR-026';
const receipt = '27-q8v6j6d6d4';

// OPTIONS 预检放行 POST 但不放行自定义 content-type，迫使浏览器走简单表单请求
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

// 合法提交通过 X-Archive-Receipt 下发第 27 关回执，但不通过 Expose-Headers 暴露给 JS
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

// 未知档案 ID 返回 400 且不签发回执头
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
