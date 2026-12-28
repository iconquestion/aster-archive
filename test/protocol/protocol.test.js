// 特殊协议关卡测试：启动真实随机端口 HTTP/HTTPS 服务，验证第 15 关 WS、第 17 关 Trailer、第 21 关 Early Hints。
const http = require('http');
const https = require('https');
const { once } = require('node:events');
const WebSocket = require('ws');
const { createStartedTestServers } = require('../helpers/createTestApp');

describe('Protocol-specific levels', () => {
  let runtime;

  beforeAll(async () => {
    runtime = await createStartedTestServers();
  });

  afterAll(async () => {
    await runtime?.close();
  });

  // 15 关：同时在 ws 与 wss 上验证迷宫初始化、3×3 视野返回与一步合法移动
  test.each(['ws', 'wss'])(
    '15 initializes a local view and moves over %s',
    async (scheme) => {
      const port = scheme === 'ws' ? runtime.httpPort : runtime.httpsPort;
      const ws = new WebSocket(
        `${scheme}://127.0.0.1:${port}/api/15/challenge`,
        { rejectUnauthorized: false }
      );
      const read = async () => JSON.parse((await once(ws, 'message'))[0]);
      const send = (data) => {
        const response = read();
        ws.send(JSON.stringify(data));
        return response;
      };

      try {
        expect(await read()).toHaveProperty('message', expect.any(String));
        expect(await send({ action: 'move', direction: 'up' })).toHaveProperty(
          'error',
          expect.any(String)
        );

        const start = await send({ action: 'init' });
        expect(start.view.map((row) => row.length)).toEqual([3, 3, 3]);
        const openNeighbor = [
          { direction: 'up', dx: 0, dy: -1 },
          { direction: 'down', dx: 0, dy: 1 },
          { direction: 'left', dx: -1, dy: 0 },
          { direction: 'right', dx: 1, dy: 0 },
        ].find(({ dx, dy }) => start.view[1 + dy][1 + dx] === 0);
        expect(openNeighbor).toBeDefined();

        const { direction, dx, dy } = openNeighbor;
        const { x, y } = start.current_location;
        const moved = await send({ action: 'move', direction });
        expect(moved).toMatchObject({
          success: true,
          current_location: { x: x + dx, y: y + dy },
        });
        expect(moved.view.map((row) => row.length)).toEqual([3, 3, 3]);
      } finally {
        ws.terminate();
      }
    }
  );

  // 17 关：HTTPS 响应头声明 Trailer 并在响应体末尾附带第 18 关线索，正文不泄线索
  test('17 sends a declared clue trailer after the HTTPS response body', async () => {
    const res = await request(https, {
      port: runtime.httpsPort,
      path: '/api/17',
      headers: {
        Connection: 'TE',
        TE: 'trailers',
        Origin: runtime.config.appOrigin,
      },
    });

    const clue = /\b18-[a-z0-9]{10}\b/;
    const declared = res.headers.trailer?.toLowerCase().split(/\s*,\s*/) ?? [];
    expect(res.status).toBe(200);
    expect(res.headers['access-control-allow-origin']).toBe(
      runtime.config.appOrigin
    );
    expect(res.headers.vary).toBe('Origin');
    expect(res.bodyText).not.toMatch(clue);
    const clueTrailer = declared.find((name) =>
      clue.test(decodeURIComponent(res.trailers[name] ?? ''))
    );
    expect(clueTrailer).toBeDefined();
    expect(res.headers[clueTrailer]).toBeUndefined();
  });

  // 21 关：先发 103 Early Hints（Link 指向序曲文本）再返 200，且序曲静态文件可访问
  test('21 sends the overture as Early Hints on the same-origin route', async () => {
    const res = await request(http, {
      port: runtime.httpPort,
      path: '/api/21',
    });
    expect(res.informational).toEqual([
      expect.objectContaining({
        statusCode: 103,
        headers: expect.objectContaining({
          link: '</21-t8d0v9c2c4/overture.txt>; rel=preload; as=fetch',
        }),
      }),
    ]);
    expect(res.status).toBe(200);
    expect(res.headers.link).toBeUndefined();
    expect(JSON.parse(res.bodyText)).toEqual({
      message: expect.any(String),
    });

    const [, target] = res.informational[0].headers.link.match(/<([^>]+)>/);
    const overturePath = new URL(target, 'https://localhost/api/21').pathname;
    const overture = await request(http, {
      port: runtime.httpPort,
      path: overturePath,
    });
    expect(overture.status).toBe(200);
    expect(overture.headers['content-type']).toBe('text/plain; charset=utf-8');
    expect(overture.bodyText).toContain('/22-j4l4a7u8n2/');
  });
});

function request(client, { port, path, headers }) {
  return new Promise((resolve, reject) => {
    const informational = [];
    const req = client.request(
      {
        hostname: '127.0.0.1',
        port,
        path,
        headers,
        method: 'GET',
        rejectUnauthorized: false,
      },
      (res) => {
        let data = '';
        res.on('data', (chunk) => {
          data += chunk;
        });
        res.on('end', () => {
          resolve({
            status: res.statusCode,
            headers: res.headers,
            informational,
            trailers: res.trailers,
            bodyText: data,
          });
        });
      }
    );

    req.on('error', reject);
    req.on('information', (response) => informational.push(response));
    req.end();
  });
}
