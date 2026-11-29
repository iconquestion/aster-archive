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
    await runtime.close();
  });

  test('15 initializes a local view and updates position after a move', async () => {
    const ws = new WebSocket(
      `ws://127.0.0.1:${runtime.httpPort}/api/15/challenge`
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
  });

  test('17 sends a declared clue trailer after the HTTPS response body', async () => {
    const res = await httpsRequest({
      port: runtime.httpsPort,
      path: '/api/17',
      headers: { Connection: 'TE', TE: 'trailers' },
    });

    const clue = /\b18-[a-z0-9]{10}\b/;
    const declared = res.headers.trailer?.toLowerCase().split(/\s*,\s*/) ?? [];
    expect(res.status).toBe(200);
    expect(res.bodyText).not.toMatch(clue);
    const clueTrailer = declared.find((name) =>
      clue.test(decodeURIComponent(res.trailers[name] ?? ''))
    );
    expect(clueTrailer).toBeDefined();
    expect(res.headers[clueTrailer]).toBeUndefined();
  });
});

function httpsRequest({ port, path, headers }) {
  return new Promise((resolve, reject) => {
    const req = https.request(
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
            trailers: res.trailers,
            bodyText: data,
          });
        });
      }
    );

    req.on('error', reject);
    req.end();
  });
}
