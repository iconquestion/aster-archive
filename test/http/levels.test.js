const express = require('express');
const cookieParser = require('cookie-parser');
const csurf = require('csurf');
const fs = require('fs');
const os = require('os');
const path = require('path');
const request = require('supertest');
const {
  createTestApp,
  getDailyPassword,
  getTestRuntime,
} = require('../helpers/createTestApp');
const level18Router = require('../../src/levels/18');
const level20Router = require('../../src/levels/20');
const level22Router = require('../../src/levels/22');
const {
  createLevel25Router,
  constants: level25Constants,
} = require('../../src/levels/25');
const {
  createLevel26Router,
  constants: level26Constants,
} = require('../../src/levels/26');

const publicDir = path.join(__dirname, '../../public');

function createIsolatedLevelsApp({ level25Options, level26Options } = {}) {
  const app = express();

  app.use(express.urlencoded({ extended: true }));
  app.use(express.json());
  app.use(cookieParser());
  app.use(csurf({ cookie: true }));
  app.use((req, res, next) => {
    res.set('x-csrf-token', req.csrfToken());
    next();
  });
  app.get('/__csrf__', (req, res) => {
    res.status(200).json({ success: true });
  });
  app.use(express.static(publicDir));
  app.use('/api/18', level18Router);
  app.use('/api/20', level20Router);
  app.use('/api/22', level22Router);
  app.use('/api/25', createLevel25Router(level25Options));
  app.use('/api/26', createLevel26Router(level26Options));

  return app;
}

function findSetCookie(headers, cookieName) {
  return headers['set-cookie']?.find((cookie) =>
    cookie.startsWith(`${cookieName}=`)
  );
}

async function getCsrfContext({ app, agent }) {
  const primingResponse = agent
    ? await agent.get('/__csrf__')
    : await request(app).get('/__csrf__');

  return {
    csrfToken: primingResponse.headers['x-csrf-token'],
    setCookie: primingResponse.headers['set-cookie'] || [],
  };
}

async function createCsrfRequest({
  app,
  agent,
  method,
  url,
  cookies = [],
  headers = {},
}) {
  const { csrfToken, setCookie } = await getCsrfContext({ app, agent });
  const requestBuilder = agent ? agent[method](url) : request(app)[method](url);
  const mergedCookies = [...setCookie, ...cookies].map(
    (cookie) => cookie.split(';', 1)[0]
  );

  if (mergedCookies.length > 0) {
    requestBuilder.set('Cookie', mergedCookies.join('; '));
  }

  requestBuilder.set('x-csrf-token', csrfToken);

  for (const [headerName, headerValue] of Object.entries(headers)) {
    requestBuilder.set(headerName, headerValue);
  }

  return { requestBuilder };
}

async function sendCsrfRequest(options) {
  const { body, requestType, ...requestOptions } = options;
  const { requestBuilder } = await createCsrfRequest(requestOptions);

  if (requestType) {
    requestBuilder.type(requestType);
  }

  if (body !== undefined) {
    requestBuilder.send(body);
  }

  return requestBuilder;
}

function createEmptyLevel26Cells() {
  return Array.from({ length: level26Constants.BOARD_SIZE }, () =>
    Array.from({ length: level26Constants.BOARD_SIZE }, () => ({
      tileType: 'empty',
    }))
  );
}

function createControlledLevel26State() {
  const cells = createEmptyLevel26Cells();

  const source = { x: 1, y: 1 };
  const targets = [
    { x: 8, y: 1 },
    { x: 8, y: 3 },
    { x: 8, y: 5 },
  ];

  cells[source.y][source.x] = { tileType: 'source' };
  for (const target of targets) {
    cells[target.y][target.x] = { tileType: 'target' };
  }

  // 预放一个玩家管道，供 PATCH / DELETE 成功路径使用。
  cells[4][4] = {
    tileType: 'pipe',
    pipeType: 'straight',
    rotation: 0,
    locked: false,
  };

  // 预放一个锁定管道，覆盖只读设施分支。
  cells[2][2] = {
    tileType: 'pipe',
    pipeType: 'elbow',
    rotation: 90,
    locked: true,
  };

  // blocker 与玩家管道分开摆放，方便单测精确命中。
  cells[3][3] = { tileType: 'blocker' };

  return {
    width: level26Constants.BOARD_SIZE,
    height: level26Constants.BOARD_SIZE,
    source,
    targets,
    cells,
    inventory: {
      straight: 2,
      elbow: 1,
      tee: 1,
    },
    solved: false,
  };
}

function writeLevel26SessionState(storageDir, sessionId, state) {
  const filePath = path.join(storageDir, `${sessionId}.json`);
  fs.writeFileSync(filePath, JSON.stringify(state, null, 2), 'utf8');
  return filePath;
}

function readLevel26SessionState(storageDir, sessionId) {
  return JSON.parse(
    fs.readFileSync(path.join(storageDir, `${sessionId}.json`), 'utf8')
  );
}

describe('Config', () => {
  test('loads env and required local fixtures', () => {
    const { config } = getTestRuntime();

    expect(config.httpPort).toEqual(expect.any(Number));
    expect(config.httpsPort).toEqual(expect.any(Number));
    expect(config.http2Port).toEqual(expect.any(Number));
    expect(typeof config.appOrigin).toBe('string');
  });
});

describe('Levels 01-16 HTTP and static clues', () => {
  const app = createTestApp();
  const client = request(app);
  const clue = /\b\d{2}-[a-z0-9]{10}\b/;

  function pagePath(number) {
    const directory = fs
      .readdirSync(publicDir, { withFileTypes: true })
      .find(
        (entry) => entry.isDirectory() && entry.name.startsWith(number + '-')
      );
    if (!directory)
      throw new Error('Missing public directory for level ' + number);
    return '/' + directory.name + '/';
  }

  test('01 places a clue in an HTML comment', async () => {
    const page = await client.get(pagePath('01')).expect(200);
    expect(page.text.match(/<!--[\s\S]*?-->/g)?.join('\n')).toMatch(clue);
  });

  test('02 serves a clue in a stylesheet referenced by the page', async () => {
    const page = await client.get(pagePath('02')).expect(200);
    const stylesheets = (page.text.match(/<link\b[^>]*>/gi) ?? [])
      .filter((tag) => /\brel=["']stylesheet["']/i.test(tag))
      .map((tag) => tag.match(/\bhref=["'](\/(?!\/)[^"']+)["']/i)?.[1])
      .filter(Boolean);
    const assets = await Promise.all(
      stylesheets.map((href) => client.get(href))
    );
    expect(
      assets.some(
        ({ status, type, text }) =>
          status === 200 && type === 'text/css' && clue.test(text)
      )
    ).toBe(true);
  });

  test('03 places a clue in the metadata of the document head', async () => {
    const page = await client.get(pagePath('03')).expect(200);
    const head = page.text.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i)?.[1];
    expect(head?.match(/<meta\b[^>]*>/gi)?.join('\n')).toMatch(clue);
  });

  test('04 exposes a clue in its response header', async () => {
    await client.get('/api/04').expect(200).expect('X-Archive-Next', clue);
  });

  test('05 rejects GET and accepts POST on the same route', async () => {
    await client
      .get('/api/05')
      .expect(405)
      .expect('Allow', /\bPOST\b/);
    const res = await client.post('/api/05').expect(200);
    expect(res.body.message).toMatch(clue);
  });

  test.each([
    ['06', 'level', 'manager'],
    ['07', 'location', 'manager_office'],
  ])(
    '%s switches clues based on the query parameter',
    async (number, key, value) => {
      const endpoint = '/api/' + number;
      const ordinary = await client
        .get(endpoint)
        .query({ [key]: 'unknown' })
        .expect(200);
      const selected = await client
        .get(endpoint)
        .query({ [key]: value })
        .expect(200);
      expect(ordinary.body.message).not.toMatch(clue);
      expect(selected.body.message).toMatch(clue);
    }
  );

  test('08 advertises a directory that serves an index', async () => {
    const root = pagePath('08');
    const robots = await client.get(root + 'robots.txt').expect(200);
    const directories = Array.from(
      robots.text.matchAll(/^Disallow:[ \t]*\/([\w-]+)\/?[ \t]*$/gm),
      ([, directory]) => root + directory + '/'
    );
    const indexes = await Promise.all(
      directories.map(async (directory) => {
        const res = await client.get(directory);
        return res.status === 200 && res.text.includes('href="' + directory);
      })
    );
    expect(indexes).toContain(true);
  });

  test('09 exposes a clue in the archived script', async () => {
    const page = await client.get(pagePath('09')).expect(200);
    const current = page.text.match(
      /<script\b[^>]*\bsrc=["'](\/(?!\/)[^"']+)\.v(\d+)\.js["']/i
    );
    expect(current).not.toBeNull();
    const [, stem, version] = current;
    const { dir, base } = path.posix.parse(stem);
    const archives = fs
      .readdirSync(path.join(publicDir, dir))
      .filter((file) => {
        const match = file.match(/^(.*)\.v(\d+)\.js$/i);
        return match?.[1] === base && Number(match[2]) < Number(version);
      });
    const assets = await Promise.all(
      archives.map((file) => client.get(path.posix.join(dir, file)))
    );
    expect(
      assets.some(({ status, text }) => status === 200 && clue.test(text))
    ).toBe(true);
  });

  test('12 gates the room API with a login cookie', async () => {
    const rooms = '/api/12/get_room_info';
    await client.get(rooms).expect(401);

    const agent = request.agent(app);
    await agent
      .post('/api/12/login')
      .type('form')
      .send({ username: 'admin', password: getDailyPassword() })
      .expect(200)
      .expect('Set-Cookie', /\bHttpOnly\b/i);
    await agent.get(rooms).expect(200);
  });

  test('13 lists an unlinked local page in the sitemap', async () => {
    const root = pagePath('13');
    const [page, sitemap] = await Promise.all([
      client.get(root).expect(200),
      client.get(root + 'sitemap.xml').expect(200),
    ]);

    const base = 'http://localhost' + root;
    const links = new Set(
      Array.from(
        page.text.matchAll(/<a\b[^>]*\bhref=["']([^"']+)["']/gi),
        ([, href]) => new URL(href, base).pathname
      )
    );
    const extra = Array.from(
      sitemap.text.matchAll(/<loc>\s*(.*?)\s*<\/loc>/g),
      ([, url]) => new URL(url).pathname
    ).find((url) => url !== root && url.startsWith(root) && !links.has(url));
    expect(extra).toBeDefined();
    await client.get(extra).expect(200);
  });

  test('14 issues a challenge and accepts Basic authentication', async () => {
    const login = '/api/14/login';
    await client.post(login).expect(401).expect('VVVVVV-4uth3ntic4t3', /\S/);
    await client.post(login).auth('admin', 'admin').expect(200);
  });

  test('16 reads the year from Referer instead of the request URL', async () => {
    const endpoint = '/api/16';
    const exhibit = 'http://localhost/exhibit?timepoint=';
    const targetYear = '2077';
    const earlier = '2000';
    await client.get(endpoint).query({ timepoint: targetYear }).expect(400);

    const before = await client
      .get(endpoint)
      .query({ timepoint: targetYear })
      .set('Referer', exhibit + earlier)
      .expect(200);
    expect(before.body.message).toContain(earlier);
    expect(before.body.message).not.toMatch(clue);

    const target = await client
      .get(endpoint)
      .query({ timepoint: earlier })
      .set('Referer', exhibit + targetYear)
      .expect(200);
    expect(target.body.message).toMatch(clue);
    await client
      .get(endpoint)
      .set('Referer', exhibit + targetYear + '&timepoint=' + earlier)
      .expect(400);
  });
});

describe('Levels 18-25', () => {
  const tempDirs = [];
  let app;

  beforeEach(() => {
    const level25StorageDir = fs.mkdtempSync(
      path.join(os.tmpdir(), 'iconquestion-level25-test-')
    );
    tempDirs.push(level25StorageDir);
    app = createIsolatedLevelsApp({
      level25Options: {
        storageDir: level25StorageDir,
      },
    });
  });

  afterEach(() => {
    for (const tempDir of tempDirs.splice(0)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  test('18 reconstructs the complete chorus from raw byte ranges', async () => {
    const expected = Buffer.from(
      `Daisy, Daisy, give me your answer, 19-h9m4q2z8xc!
I'm half crazy, all for the love of you!
It won't be a stylish marriage,
I can't afford a carriage,
But you'll look sweet
On the seat
Of a bicycle built for two!`,
      'utf8'
    );
    const getChunk = (start) =>
      request(app)
        .get('/api/18')
        .set('Range', `bytes=${start}-${start + 15}`)
        .responseType('blob')
        .expect(206)
        .expect('Content-Type', 'text/plain; charset=utf-8')
        .expect('Accept-Ranges', 'bytes')
        .expect('Cache-Control', 'no-store');

    const first = await getChunk(0);
    const total = Number(first.headers['content-range']?.split('/')[1]);
    expect(total).toBe(expected.length);

    const chunks = [];
    for (let start = 0; start < total; start += 16) {
      const res = start === 0 ? first : await getChunk(start);
      const end = Math.min(start + 15, total - 1);
      expect(res.headers['content-range']).toBe(
        `bytes ${start}-${end}/${total}`
      );
      expect(res.headers['content-length']).toBe(String(end - start + 1));
      expect(res.headers['x-puzzle-range-format']).toBeUndefined();
      expect(res.headers.etag).toBeUndefined();
      chunks.push(res.body);
    }

    expect(Buffer.concat(chunks)).toEqual(expected);
  });

  test('18 clips large end positions and rejects invalid byte ranges', async () => {
    const getRange = (range) => request(app).get('/api/18').set('Range', range);
    const first = await getRange('ByTeS= 0000-0000').expect(206, 'D');
    const total = Number(first.headers['content-range']?.split('/')[1]);
    expect(total).toBeGreaterThan(16);
    expect(first.headers['content-range']).toBe(`bytes 0-0/${total}`);
    const huge = '9'.repeat(400);

    await getRange(`bytes=${total - 16}-${huge}`)
      .expect(206, 'e built for two!')
      .expect('Content-Range', `bytes ${total - 16}-${total - 1}/${total}`)
      .expect('Content-Length', '16');

    await getRange(`bytes=${total - 1}-${total}`)
      .expect(206, '!')
      .expect('Content-Range', `bytes ${total - 1}-${total - 1}/${total}`)
      .expect('Content-Length', '1');

    const invalidRanges = [
      ['', 'Invalid range format'],
      ['bytes=-', 'Invalid range format'],
      ['bytes=-16', 'Too greedy...'],
      [`bytes=${total - 1}-`, 'Too greedy...'],
      ['bytes=0-0,2-2', 'Invalid range format'],
      ['bytes=-1-2', 'Invalid range format'],
      ['bytes=+0-1', 'Invalid range format'],
      ['bytes=0-1.5', 'Invalid range format'],
      ['bytes=0-1e2', 'Invalid range format'],
      ['bytes=1-0', 'Requested Range Not Satisfiable'],
      [`bytes=${total}-${total + 1}`, 'Requested Range Not Satisfiable'],
      [`bytes=${huge}-${huge}`, 'Requested Range Not Satisfiable'],
      ['bytes=0-16', 'Range too large. Max 16 bytes.'],
      [`bytes=${total - 17}-${huge}`, 'Range too large. Max 16 bytes.'],
    ];
    for (const [range, message] of invalidRanges) {
      await getRange(range)
        .expect(416, { message })
        .expect('Content-Range', `bytes */${total}`)
        .expect('Accept-Ranges', 'bytes')
        .expect('Cache-Control', 'no-store');
    }
  });

  test('18 returns the hint when Range is absent or ignored', async () => {
    const client = request(app);
    const requestHeaders = [
      {},
      { Range: 'items=0-15' },
      { Range: 'bytes=0-15', 'If-Range': '"unmatched"' },
    ];

    for (const headers of requestHeaders) {
      const res = await client
        .get('/api/18')
        .set(headers)
        .expect(200, { message: 'One measure at a time.' })
        .expect('Accept-Ranges', 'bytes')
        .expect('Cache-Control', 'no-store');
      expect(res.headers['content-range']).toBeUndefined();
      expect(res.headers.etag).toBeUndefined();
    }

    const head = await client
      .head('/api/18')
      .set('Range', 'bytes=0-15')
      .expect(200);
    expect(head.headers['content-range']).toBeUndefined();
    expect(head.text).toBeUndefined();
  });

  test('18 evaluates HTTP preconditions before Range', async () => {
    const getRange = () =>
      request(app).get('/api/18').set('Range', 'bytes=0-0');

    await getRange().set('If-Match', '"unmatched"').expect(412);
    await getRange().set('If-None-Match', '*').expect(304);
    await getRange().set('If-Match', '*').expect(206, 'D');
    await getRange().set('If-None-Match', '"unmatched"').expect(206, 'D');
  });

  test('19 serves its webfonts and provides reference letters for the next entrance', async () => {
    const client = request(app);
    const page = await client.get('/19-h9m4q2z8xc/').expect(200);
    const fontUrls = Array.from(
      page.text.matchAll(/url\('([^']+)'\) format\('woff2'\)/g),
      (match) => match[1]
    );
    expect(new Set(fontUrls).size).toBe(2);
    await Promise.all(
      fontUrls.map(async (fontUrl) => {
        const font = await client
          .get(fontUrl)
          .responseType('blob')
          .expect(200)
          .expect('Content-Type', 'font/woff2');
        expect(font.body.toString('ascii', 0, 4)).toBe('wOF2');
      })
    );

    const reference = page.text
      .match(/<div class="poem-reference">([\s\S]*?)<\/div>/)?.[1]
      .replace(/<[^>]+>/g, '');
    expect(reference).toBeDefined();
    const clue = page.text.match(
      /<span class="poem-clue">([^<]+)<\/span>/
    )?.[1];
    expect(clue).toMatch(/^[a-z]{4}-20-[a-z0-9]{10}$/);

    const nextLevel = '20-x2k8t5m9qw';
    const requiredLetters = new Set(`flag-${nextLevel}`.match(/[a-z]/g));
    expect(
      [...requiredLetters].filter((letter) => !reference.includes(letter))
    ).toEqual([]);
    expect(page.text).not.toContain(nextLevel);
    await client.get(`/${nextLevel}/`).expect(200);
  });

  // 测试方式：同一个接口分别验证“答案正确”与“缺少输入”两条主分支。
  // 通过标准：正确答案时返回命中信息和 exact=10；空输入时返回 400 和明确报错。
  test('20 validates both the correct guess flow and empty input handling', async () => {
    const correctRes = await sendCsrfRequest({
      app,
      method: 'post',
      url: '/api/20',
      body: { guess: 't8d0v9c2c4' },
    });

    expect(correctRes.status).toBe(200);
    expect(correctRes.body.isCorrect).toBe(true);
    expect(correctRes.body.exact).toBe(10);
    expect(correctRes.body.message).toContain('t8d0v9c2c4');

    const emptyRes = await sendCsrfRequest({
      app,
      method: 'post',
      url: '/api/20',
      body: {},
    });

    expect(emptyRes.status).toBe(400);
    expect(emptyRes.body.message).toBe('请输入要猜测的 flag。');
  });

  // 21 依赖 HTTP/2 Early Hints 场景，当前测试环境暂不覆盖，先显式跳过。
  test.skip('21 skips the HTTP/2 Early Hints challenge', () => {});

  // 测试方式：分别用英文 Accept-Language 和默认语言请求，比较接口分支行为。
  // 通过标准：英文分支必须出现 23 线索；默认分支只返回中文提示且不能泄露线索。
  test('22 returns different content for English and default language branches', async () => {
    const englishRes = await request(app)
      .get('/api/22')
      .set('Accept-Language', 'en-US,en;q=0.9');
    const defaultRes = await request(app).get('/api/22');

    expect(englishRes.status).toBe(200);
    expect(englishRes.body.message).toContain('23-f6y5v4v0k0');

    expect(defaultRes.status).toBe(200);
    expect(defaultRes.body.message).toContain('国际宾客厅');
    expect(defaultRes.body.message).not.toContain('23-f6y5v4v0k0');
  });

  // 23 依赖浏览器反调试与 localStorage，当前保留为跳过状态。
  test.skip('23 skips the browser anti-debug / localStorage challenge', () => {});

  // 测试方式：直接读取 feed.xml，验证 RSS/Feed 文件是否承担了藏线索的职责。
  // 通过标准：返回 200，XML 内容中出现 25 的路径。
  test('24 exposes the 25 clue inside feed.xml', async () => {
    const res = await request(app).get('/24-n2w0c9l1t8/feed.xml');

    expect(res.status).toBe(200);
    expect(res.text).toContain('25-v5f2b5h0e9');
  });

  // 测试方式：同时请求关卡主页和同目录下的 service worker，确认提示链路完整。
  // 通过标准：主页必须展示终端和 sw 注册代码，sw 文件本身必须成功返回核心缓存脚本。
  test('25 serves the terminal page and the scoped service worker asset', async () => {
    const pageRes = await request(app).get('/25-v5f2b5h0e9/');
    const swRes = await request(app).get('/25-v5f2b5h0e9/sw.js');

    expect(pageRes.status).toBe(200);
    expect(pageRes.text).toContain('运维恢复终端');
    expect(pageRes.text).toContain(
      "navigator.serviceWorker.register('./sw.js'"
    );

    expect(swRes.status).toBe(200);
    expect(swRes.text).toContain("const CACHE_NAME = 'level-25-terminal-v1'");
  });

  // 测试方式：创建两个独立会话，用相同账号登录后分别提交不同值，验证状态是否按会话隔离。
  // 通过标准：两个会话都能登录，但各自读取 `/state` 时只能看到自己提交的值。
  test('25 stores per-session state behind a shared admin/admin login', async () => {
    const agentA = request.agent(app);
    const agentB = request.agent(app);

    const loginA = await sendCsrfRequest({
      agent: agentA,
      method: 'post',
      url: '/api/25/login',
      body: {
        username: 'admin',
        password: 'admin',
      },
    });
    const loginB = await sendCsrfRequest({
      agent: agentB,
      method: 'post',
      url: '/api/25/login',
      body: {
        username: 'admin',
        password: 'admin',
      },
    });

    expect(loginA.status).toBe(200);
    expect(
      findSetCookie(loginA.headers, level25Constants.SESSION_COOKIE_NAME)
    ).toContain(`${level25Constants.SESSION_COOKIE_NAME}=`);
    expect(loginB.status).toBe(200);

    await sendCsrfRequest({
      agent: agentA,
      method: 'post',
      url: '/api/25/commit',
      body: {
        new_value: 'edge-node-7',
      },
    });
    await sendCsrfRequest({
      agent: agentB,
      method: 'post',
      url: '/api/25/commit',
      body: {
        new_value: 'edge-node-8',
      },
    });

    const stateA = await agentA.get('/api/25/state');
    const stateB = await agentB.get('/api/25/state');

    expect(stateA.status).toBe(200);
    expect(stateA.body.field).toBe(level25Constants.DEFAULT_FIELD);
    expect(stateA.body.current_value).toBe('edge-node-7');

    expect(stateB.status).toBe(200);
    expect(stateB.body.current_value).toBe('edge-node-8');
  });

  // 测试方式：先拉取快照模板拿到合法 snapshot_id，再提交 recover 覆盖当前值。
  // 通过标准：recover 响应和随后 `/state` 查询都必须显示新值已经落盘生效。
  test('25 recovery overwrites the stored value with the snapshot payload', async () => {
    const agent = request.agent(app);

    await sendCsrfRequest({
      agent,
      method: 'post',
      url: '/api/25/login',
      body: {
        username: 'admin',
        password: 'admin',
      },
    });

    const templateRes = await agent.get('/api/25/snapshot-template');

    expect(templateRes.status).toBe(200);
    expect(templateRes.body.snapshot_id).toBe(level25Constants.NEXT_LEVEL_FLAG);

    const recoverRes = await sendCsrfRequest({
      agent,
      method: 'post',
      url: '/api/25/recover',
      body: {
        field: level25Constants.DEFAULT_FIELD,
        old_value: level25Constants.DEFAULT_VALUE,
        new_value: 'edge-node-9',
        modified_at: '2026-04-07T12:34:56.000Z',
        snapshot_id: level25Constants.NEXT_LEVEL_FLAG,
      },
    });

    expect(recoverRes.status).toBe(200);
    expect(recoverRes.body.snapshot_id).toBe(level25Constants.NEXT_LEVEL_FLAG);
    expect(recoverRes.body.current_value).toBe('edge-node-9');

    const stateRes = await agent.get('/api/25/state');

    expect(stateRes.status).toBe(200);
    expect(stateRes.body.current_value).toBe('edge-node-9');
  });
});

describe('Level 26 HTTP API', () => {
  const tempDirs = [];
  const validSessionId = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
  let storageDir;
  let app;

  beforeEach(() => {
    storageDir = fs.mkdtempSync(
      path.join(os.tmpdir(), 'iconquestion-level26-test-')
    );
    tempDirs.push(storageDir);
    app = createIsolatedLevelsApp({
      level26Options: {
        storageDir,
      },
    });
  });

  afterEach(() => {
    for (const tempDir of tempDirs.splice(0)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  // 测试方式：首次访问真实新局，确认接口返回结构完整，并且下发了合法 session cookie。
  // 通过标准：返回 200，棋盘尺寸和 tiles/inventory 存在，且 set-cookie 中带有 32 位十六进制 sid。
  test('GET /api/26/board returns the board payload and creates a valid session cookie', async () => {
    const res = await request(app).get('/api/26/board');

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.message).toBe('ok');
    expect(res.body.board.width).toBe(level26Constants.BOARD_SIZE);
    expect(res.body.board.height).toBe(level26Constants.BOARD_SIZE);
    expect(res.body.board.tiles).toHaveLength(
      level26Constants.BOARD_SIZE * level26Constants.BOARD_SIZE
    );
    expect(res.body.inventory).toEqual(
      expect.objectContaining({
        straight: expect.any(Number),
        elbow: expect.any(Number),
        tee: expect.any(Number),
      })
    );
    expect(
      findSetCookie(res.headers, level26Constants.SESSION_COOKIE_NAME)
    ).toMatch(
      new RegExp(`${level26Constants.SESSION_COOKIE_NAME}=[a-f0-9]{32}`)
    );
  });

  // 测试方式：使用同一个 agent 连续读取两次 /board，验证会话状态不会被重复初始化。
  // 通过标准：两次响应中的棋盘和库存保持一致，说明第二次读取的是同一局状态。
  test('GET /api/26/board reuses the same session state for repeated agent requests', async () => {
    const agent = request.agent(app);

    const firstRes = await agent.get('/api/26/board');
    const secondRes = await agent.get('/api/26/board');

    expect(firstRes.status).toBe(200);
    expect(secondRes.status).toBe(200);
    expect(secondRes.body.board).toEqual(firstRes.body.board);
    expect(secondRes.body.inventory).toEqual(firstRes.body.inventory);
    expect(secondRes.body.solved).toBe(firstRes.body.solved);
  });

  // 测试方式：直接检查随机新局的关键生成约束，不依赖某个具体坐标。
  // 通过标准：source/target/blocker 数量正确、所有 locked pipe 都为只读、坐标合法、库存键集合固定、初始 solved 为 false。
  test('GET /api/26/board satisfies the initial board generation constraints', async () => {
    const res = await request(app).get('/api/26/board');
    const { board, inventory, solved } = res.body;
    const tileTypes = new Set(['source', 'target', 'empty', 'blocker', 'pipe']);
    const sourceTiles = board.tiles.filter(
      (tile) => tile.tileType === 'source'
    );
    const targetTiles = board.tiles.filter(
      (tile) => tile.tileType === 'target'
    );
    const blockerTiles = board.tiles.filter(
      (tile) => tile.tileType === 'blocker'
    );
    const pipeTiles = board.tiles.filter((tile) => tile.tileType === 'pipe');

    expect(res.status).toBe(200);
    expect(solved).toBe(false);
    expect(sourceTiles).toHaveLength(1);
    expect(targetTiles).toHaveLength(3);
    expect(blockerTiles).toHaveLength(10);
    expect(Object.keys(inventory).sort()).toEqual(['elbow', 'straight', 'tee']);

    for (const tile of board.tiles) {
      expect(tile.x).toBeGreaterThanOrEqual(0);
      expect(tile.x).toBeLessThan(level26Constants.BOARD_SIZE);
      expect(tile.y).toBeGreaterThanOrEqual(0);
      expect(tile.y).toBeLessThan(level26Constants.BOARD_SIZE);
      expect(tileTypes.has(tile.tileType)).toBe(true);
    }

    for (const pipe of pipeTiles) {
      expect(pipe.locked).toBe(true);
      expect(level26Constants.PIPE_TYPES).toContain(pipe.pipeType);
      expect(level26Constants.ROTATIONS).toContain(pipe.rotation);
    }
  });

  // 测试方式：不带 cookie 直接访问 flag 接口，验证它不会隐式创建新会话。
  // 通过标准：返回 403，且消息明确表示尚未完成解密。
  test('GET /api/26/flag returns 403 without a valid session cookie', async () => {
    const res = await request(app).get('/api/26/flag');

    expect(res.status).toBe(403);
    expect(res.body).toEqual({
      success: false,
      message: '尚未完成解密',
    });
  });

  // 测试方式：预写一个未解谜存档，再带合法 cookie 访问 flag。
  // 通过标准：即使 session 存在，只要 solved 仍为 false，就必须返回 403。
  test('GET /api/26/flag returns 403 for an existing but unsolved session', async () => {
    writeLevel26SessionState(
      storageDir,
      validSessionId,
      createControlledLevel26State()
    );

    const res = await request(app)
      .get('/api/26/flag')
      .set(
        'Cookie',
        `${level26Constants.SESSION_COOKIE_NAME}=${validSessionId}`
      );

    expect(res.status).toBe(403);
    expect(res.body.message).toBe('尚未完成解密');
  });

  // 测试方式：预写一个 solved=true 的合法存档，验证 flag 只依赖持久化状态。
  // 通过标准：返回 200，消息即下一关 flag，并沿用原 session cookie。
  test('GET /api/26/flag returns the next level flag for a solved session', async () => {
    const solvedState = {
      ...createControlledLevel26State(),
      solved: true,
    };
    writeLevel26SessionState(storageDir, validSessionId, solvedState);

    const res = await request(app)
      .get('/api/26/flag')
      .set(
        'Cookie',
        `${level26Constants.SESSION_COOKIE_NAME}=${validSessionId}`
      );

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      success: true,
      message: level26Constants.NEXT_LEVEL_FLAG,
    });
    expect(
      findSetCookie(res.headers, level26Constants.SESSION_COOKIE_NAME)
    ).toContain(`${level26Constants.SESSION_COOKIE_NAME}=${validSessionId}`);
  });

  // 测试方式：先写入一个固定存档，再调用 reset，确认它复用原文件路径但改写为新局。
  // 通过标准：session 文件仍存在于原路径，文件内容发生变化，且响应中的 solved 与落盘状态一致。
  test('POST /api/26/reset rewrites the current session file with a fresh board', async () => {
    const initialState = createControlledLevel26State();
    const filePath = writeLevel26SessionState(
      storageDir,
      validSessionId,
      initialState
    );

    const res = await sendCsrfRequest({
      app,
      method: 'post',
      url: '/api/26/reset',
      cookies: [`${level26Constants.SESSION_COOKIE_NAME}=${validSessionId}`],
    });

    const nextState = readLevel26SessionState(storageDir, validSessionId);

    expect(res.status).toBe(200);
    expect(fs.existsSync(filePath)).toBe(true);
    expect(nextState).not.toEqual(initialState);
    expect(res.body).toEqual({
      success: true,
      message: '操作成功',
      solved: nextState.solved,
    });
  });

  // 测试方式：对固定空白格执行 PUT，验证成功落盘、库存扣减以及新管道属性。
  // 通过标准：返回成功，目标格变成 unlocked pipe，且对应库存减 1。
  test('PUT /api/26/tiles/:x/:y places a pipe on an empty tile and decreases inventory', async () => {
    writeLevel26SessionState(
      storageDir,
      validSessionId,
      createControlledLevel26State()
    );

    const res = await sendCsrfRequest({
      app,
      method: 'put',
      url: '/api/26/tiles/5/5',
      cookies: [`${level26Constants.SESSION_COOKIE_NAME}=${validSessionId}`],
      body: {
        pipeType: 'tee',
        rotation: 270,
      },
    });

    const nextState = readLevel26SessionState(storageDir, validSessionId);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      success: true,
      message: '操作成功',
      solved: nextState.solved,
    });
    expect(nextState.cells[5][5]).toEqual({
      tileType: 'pipe',
      pipeType: 'tee',
      rotation: 270,
      locked: false,
    });
    expect(nextState.inventory.tee).toBe(0);
  });

  // 测试方式：分别覆盖非法坐标、非法 pipeType、非法 rotation 三个参数校验分支。
  // 通过标准：三类无效输入都返回 400，并给出对应错误消息。
  test('PUT /api/26/tiles/:x/:y validates coordinates, pipeType and rotation', async () => {
    const invalidCoordinateRes = await sendCsrfRequest({
      app,
      method: 'put',
      url: '/api/26/tiles/10/0',
      body: { pipeType: 'straight', rotation: 0 },
    });
    const invalidTypeRes = await sendCsrfRequest({
      app,
      method: 'put',
      url: '/api/26/tiles/1/1',
      body: { pipeType: 'cross', rotation: 0 },
    });
    const invalidRotationRes = await sendCsrfRequest({
      app,
      method: 'put',
      url: '/api/26/tiles/1/1',
      body: { pipeType: 'straight', rotation: 45 },
    });

    expect(invalidCoordinateRes.status).toBe(400);
    expect(invalidCoordinateRes.body.message).toBe('坐标不合法');

    expect(invalidTypeRes.status).toBe(400);
    expect(invalidTypeRes.body.message).toBe('水管类型不合法');

    expect(invalidRotationRes.status).toBe(400);
    expect(invalidRotationRes.body.message).toBe('方向不合法');
  });

  // 测试方式：命中 blocker、locked、source、target、玩家已有管道和库存不足六种业务失败路径。
  // 通过标准：这些场景都返回 200，但 success=false，且消息分别符合当前实现。
  test('PUT /api/26/tiles/:x/:y returns business failures for non-empty or unavailable targets', async () => {
    const state = createControlledLevel26State();
    state.inventory.elbow = 0;
    writeLevel26SessionState(storageDir, validSessionId, state);

    const sessionCookies = [
      `${level26Constants.SESSION_COOKIE_NAME}=${validSessionId}`,
    ];
    const blockerRes = await sendCsrfRequest({
      app,
      method: 'put',
      url: '/api/26/tiles/3/3',
      cookies: sessionCookies,
      body: { pipeType: 'straight', rotation: 0 },
    });
    const lockedRes = await sendCsrfRequest({
      app,
      method: 'put',
      url: '/api/26/tiles/2/2',
      cookies: sessionCookies,
      body: { pipeType: 'straight', rotation: 0 },
    });
    const sourceRes = await sendCsrfRequest({
      app,
      method: 'put',
      url: '/api/26/tiles/1/1',
      cookies: sessionCookies,
      body: { pipeType: 'straight', rotation: 0 },
    });
    const targetRes = await sendCsrfRequest({
      app,
      method: 'put',
      url: '/api/26/tiles/8/1',
      cookies: sessionCookies,
      body: { pipeType: 'straight', rotation: 0 },
    });
    const occupiedPipeRes = await sendCsrfRequest({
      app,
      method: 'put',
      url: '/api/26/tiles/4/4',
      cookies: sessionCookies,
      body: { pipeType: 'straight', rotation: 0 },
    });
    const outOfStockRes = await sendCsrfRequest({
      app,
      method: 'put',
      url: '/api/26/tiles/5/5',
      cookies: sessionCookies,
      body: { pipeType: 'elbow', rotation: 90 },
    });

    expect(blockerRes.status).toBe(200);
    expect(blockerRes.body).toEqual({
      success: false,
      message: '该格不可操作',
      solved: false,
    });

    expect(lockedRes.status).toBe(200);
    expect(lockedRes.body).toEqual({
      success: false,
      message: '该格为只读设施',
      solved: false,
    });

    expect(sourceRes.status).toBe(200);
    expect(sourceRes.body.message).toBe('目标格不是空位');

    expect(targetRes.status).toBe(200);
    expect(targetRes.body.message).toBe('目标格不是空位');

    expect(occupiedPipeRes.status).toBe(200);
    expect(occupiedPipeRes.body.message).toBe('目标格不是空位');

    expect(outOfStockRes.status).toBe(200);
    expect(outOfStockRes.body).toEqual({
      success: false,
      message: '库存不足',
      solved: false,
    });
  });

  // 测试方式：对玩家管道执行 PATCH，并额外带入 pipeType 等无关字段，验证只更新 rotation。
  // 通过标准：rotation 被改写，但 pipeType 与 inventory 保持不变。
  test('PATCH /api/26/tiles/:x/:y only updates rotation and ignores extra fields', async () => {
    writeLevel26SessionState(
      storageDir,
      validSessionId,
      createControlledLevel26State()
    );

    const res = await sendCsrfRequest({
      app,
      method: 'patch',
      url: '/api/26/tiles/4/4',
      cookies: [`${level26Constants.SESSION_COOKIE_NAME}=${validSessionId}`],
      body: {
        rotation: 180,
        pipeType: 'tee',
        locked: true,
      },
    });

    const nextState = readLevel26SessionState(storageDir, validSessionId);

    expect(res.status).toBe(200);
    expect(nextState.cells[4][4]).toEqual({
      tileType: 'pipe',
      pipeType: 'straight',
      rotation: 180,
      locked: false,
    });
    expect(nextState.inventory).toEqual({
      straight: 2,
      elbow: 1,
      tee: 1,
    });
  });

  // 测试方式：分别覆盖 PATCH 的非法 rotation 和非法坐标分支。
  // 通过标准：非法 rotation 返回 400/方向不合法，非法坐标返回 400/坐标不合法。
  test('PATCH /api/26/tiles/:x/:y validates rotation and coordinates', async () => {
    const invalidRotationRes = await sendCsrfRequest({
      app,
      method: 'patch',
      url: '/api/26/tiles/4/4',
      body: { rotation: 45 },
    });
    const invalidCoordinateRes = await sendCsrfRequest({
      app,
      method: 'patch',
      url: '/api/26/tiles/a/4',
      body: { rotation: 90 },
    });

    expect(invalidRotationRes.status).toBe(400);
    expect(invalidRotationRes.body.message).toBe('方向不合法');

    expect(invalidCoordinateRes.status).toBe(400);
    expect(invalidCoordinateRes.body.message).toBe('坐标不合法');
  });

  // 测试方式：覆盖 PATCH 对 empty、blocker、locked、source、target 的业务返回。
  // 通过标准：empty 返回“目标格为空”，blocker/locked 返回对应只读或不可操作消息，source/target 也视为空目标。
  test('PATCH /api/26/tiles/:x/:y returns expected business failures for non-player tiles', async () => {
    writeLevel26SessionState(
      storageDir,
      validSessionId,
      createControlledLevel26State()
    );

    const sessionCookies = [
      `${level26Constants.SESSION_COOKIE_NAME}=${validSessionId}`,
    ];
    const emptyRes = await sendCsrfRequest({
      app,
      method: 'patch',
      url: '/api/26/tiles/5/5',
      cookies: sessionCookies,
      body: { rotation: 90 },
    });
    const blockerRes = await sendCsrfRequest({
      app,
      method: 'patch',
      url: '/api/26/tiles/3/3',
      cookies: sessionCookies,
      body: { rotation: 90 },
    });
    const lockedRes = await sendCsrfRequest({
      app,
      method: 'patch',
      url: '/api/26/tiles/2/2',
      cookies: sessionCookies,
      body: { rotation: 90 },
    });
    const sourceRes = await sendCsrfRequest({
      app,
      method: 'patch',
      url: '/api/26/tiles/1/1',
      cookies: sessionCookies,
      body: { rotation: 90 },
    });
    const targetRes = await sendCsrfRequest({
      app,
      method: 'patch',
      url: '/api/26/tiles/8/1',
      cookies: sessionCookies,
      body: { rotation: 90 },
    });

    expect(emptyRes.status).toBe(200);
    expect(emptyRes.body).toEqual({
      success: false,
      message: '目标格为空',
      solved: false,
    });

    expect(blockerRes.status).toBe(200);
    expect(blockerRes.body.message).toBe('该格不可操作');

    expect(lockedRes.status).toBe(200);
    expect(lockedRes.body.message).toBe('该格为只读设施');

    expect(sourceRes.status).toBe(200);
    expect(sourceRes.body.message).toBe('目标格为空');

    expect(targetRes.status).toBe(200);
    expect(targetRes.body.message).toBe('目标格为空');
  });

  // 测试方式：删除预放的玩家管道，验证格子恢复 empty 且库存返还。
  // 通过标准：返回成功，落盘后该格为 empty，straight 库存加 1。
  test('DELETE /api/26/tiles/:x/:y removes a player pipe and refunds inventory', async () => {
    writeLevel26SessionState(
      storageDir,
      validSessionId,
      createControlledLevel26State()
    );

    const res = await sendCsrfRequest({
      app,
      method: 'delete',
      url: '/api/26/tiles/4/4',
      cookies: [`${level26Constants.SESSION_COOKIE_NAME}=${validSessionId}`],
    });

    const nextState = readLevel26SessionState(storageDir, validSessionId);

    expect(res.status).toBe(200);
    expect(nextState.cells[4][4]).toEqual({ tileType: 'empty' });
    expect(nextState.inventory.straight).toBe(3);
    expect(res.body).toEqual({
      success: true,
      message: '操作成功',
      solved: nextState.solved,
    });
  });

  // 测试方式：分别覆盖 DELETE 的非法坐标和五类不可删除目标。
  // 通过标准：非法坐标返回 400，其余业务失败保持 200，并按当前实现返回对应消息。
  test('DELETE /api/26/tiles/:x/:y validates coordinates and rejects non-player targets', async () => {
    writeLevel26SessionState(
      storageDir,
      validSessionId,
      createControlledLevel26State()
    );

    const sessionCookies = [
      `${level26Constants.SESSION_COOKIE_NAME}=${validSessionId}`,
    ];
    const invalidCoordinateRes = await sendCsrfRequest({
      app,
      method: 'delete',
      url: '/api/26/tiles/-1/4',
    });
    const emptyRes = await sendCsrfRequest({
      app,
      method: 'delete',
      url: '/api/26/tiles/5/5',
      cookies: sessionCookies,
    });
    const blockerRes = await sendCsrfRequest({
      app,
      method: 'delete',
      url: '/api/26/tiles/3/3',
      cookies: sessionCookies,
    });
    const lockedRes = await sendCsrfRequest({
      app,
      method: 'delete',
      url: '/api/26/tiles/2/2',
      cookies: sessionCookies,
    });
    const sourceRes = await sendCsrfRequest({
      app,
      method: 'delete',
      url: '/api/26/tiles/1/1',
      cookies: sessionCookies,
    });
    const targetRes = await sendCsrfRequest({
      app,
      method: 'delete',
      url: '/api/26/tiles/8/1',
      cookies: sessionCookies,
    });

    expect(invalidCoordinateRes.status).toBe(400);
    expect(invalidCoordinateRes.body.message).toBe('坐标不合法');

    expect(emptyRes.status).toBe(200);
    expect(emptyRes.body.message).toBe('目标格为空');

    expect(blockerRes.status).toBe(200);
    expect(blockerRes.body.message).toBe('该格不可操作');

    expect(lockedRes.status).toBe(200);
    expect(lockedRes.body.message).toBe('该格为只读设施');

    expect(sourceRes.status).toBe(200);
    expect(sourceRes.body.message).toBe('目标格为空');

    expect(targetRes.status).toBe(200);
    expect(targetRes.body.message).toBe('目标格为空');
  });
});
