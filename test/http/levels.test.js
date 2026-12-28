// 关卡常规 HTTP 与静态线索测试：覆盖第 01–09、13–14、16、18–19、22、24–25 关的核心通关载体与接口分支。
const express = require('express');
const cookieParser = require('cookie-parser');
const fs = require('fs');
const path = require('path');
const request = require('supertest');
const { createTestApp } = require('../helpers/createTestApp');
const level18Router = require('../../src/levels/18');
const level22Router = require('../../src/levels/22');
const level25Router = require('../../src/levels/25');

const publicDir = path.join(__dirname, '../../public');

function createIsolatedLevelsApp() {
  const app = express();

  app.use(express.urlencoded({ extended: true }));
  app.use(express.json());
  app.use(cookieParser());
  app.use(express.static(publicDir));
  app.use('/api/18', level18Router);
  app.use('/api/22', level22Router);
  app.use('/api/25', level25Router);

  return app;
}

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

  // 01 关：HTML 注释中隐藏下一关线索
  test('01 places a clue in an HTML comment', async () => {
    const page = await client.get(pagePath('01')).expect(200);
    expect(page.text.match(/<!--[\s\S]*?-->/g)?.join('\n')).toMatch(clue);
  });

  // 02 关：页面引用的 CSS 样式表中隐藏线索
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

  // 03 关：<head> 的 <meta> 标签中隐藏线索
  test('03 places a clue in the metadata of the document head', async () => {
    const page = await client.get(pagePath('03')).expect(200);
    const head = page.text.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i)?.[1];
    expect(head?.match(/<meta\b[^>]*>/gi)?.join('\n')).toMatch(clue);
  });

  // 04 关：/api/04 响应头 X-Archive-Next 返回线索
  test('04 exposes a clue in its response header', async () => {
    await client.get('/api/04').expect(200).expect('X-Archive-Next', clue);
  });

  // 05 关：仅允许 POST，其余方法返回 405 与 Allow 头
  test('05 rejects unsupported methods and accepts POST on the same route', async () => {
    await Promise.all(
      ['get', 'head', 'put', 'patch', 'delete'].map((method) =>
        client[method]('/api/05').expect(405).expect('Allow', 'POST, OPTIONS')
      )
    );
    const res = await client.post('/api/05').expect(200);
    expect(res.body.message).toMatch(clue);
  });

  // 06 / 07 关：按查询参数（level=manager / location=manager_office）决定是否返回线索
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

  // 08 关：robots.txt 披露的目录支持 serve-index 目录索引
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

  // 09 关：当前脚本存在更早的 .vN.js 归档版本，线索藏在旧版脚本中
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

  // 13 关：sitemap.xml 包含首页未链接的隐藏本地页面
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

  // 14 关：/api/14/login 下发混淆认证头，并接受大小写不敏感的 Basic 认证
  test('14 issues a challenge and accepts Basic authentication', async () => {
    const login = '/api/14/login';
    await client.post(login).expect(401).expect('VVVVVV-4uth3ntic4t3', /\S/);
    const credentials = Buffer.from('admin:admin').toString('base64');
    await client
      .post(login)
      .set('Authorization', `bAsIc ${credentials}`)
      .expect(200);
    const rejected = await client
      .post(login)
      .auth('admin', ':invalid')
      .expect(401);
    expect(rejected.body.message).toMatch(/\S/);
  });

  // 16 关：仅根据 Referer 里的 timepoint=2077 判定，忽略请求自身查询参数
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
  let app;

  beforeEach(() => {
    app = createIsolatedLevelsApp();
  });

  // 18 关：通过 16 字节 Range 206 分片拼接出第 19 关线索
  test('18 serves 16-byte slices that reconstruct the next level clue', async () => {
    const getChunk = (start) =>
      request(app)
        .get('/api/18')
        .set('Range', `bytes=${start}-${start + 15}`)
        .responseType('blob')
        .expect(206)
        .expect('Content-Type', 'text/plain; charset=utf-8')
        .expect('Accept-Ranges', 'bytes');

    const first = await getChunk(0);
    const total = Number(first.headers['content-range']?.split('/')[1]);
    expect(total).toBeGreaterThan(16);

    const chunks = [first.body];
    for (let start = 16; start < total; start += 16) {
      const res = await getChunk(start);
      chunks.push(res.body);
    }

    expect(Buffer.concat(chunks).toString('utf8')).toMatch(
      /\b19-[a-z0-9]{10}\b/
    );
  });

  // 18 关：无 Range 返回提示，超长或非法 Range 返回 416
  test('18 returns a hint without Range and rejects invalid byte ranges', async () => {
    const client = request(app);
    await client
      .get('/api/18')
      .expect(200)
      .expect('Accept-Ranges', 'bytes')
      .expect((res) => {
        expect(res.body.message).toMatch(/\S/);
        expect(res.headers['content-range']).toBeUndefined();
      });

    for (const range of ['bytes=0-16', 'bytes=1-0', 'bytes=99999-100000']) {
      await client
        .get('/api/18')
        .set('Range', range)
        .expect(416)
        .expect('Content-Range', /^bytes \*\/\d+$/);
    }
  });

  // 19 关：页面引用的两份 .woff2 字体有效，且页面不明文泄露第 20 关路径
  test('19 serves its webfonts without leaking the next entrance', async () => {
    const client = request(app);
    const levelPath = '/19-h9m4q2z8xc/';
    const page = await client.get(levelPath).expect(200);
    const fontUrls = Array.from(
      page.text.matchAll(/url\(\s*['"]?([^'")\s]+\.woff2)['"]?\s*\)/gi),
      (match) => new URL(match[1], `http://localhost${levelPath}`).pathname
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

    const nextLevel = '20-x2k8t5m9qw';
    expect(page.text).not.toContain(nextLevel);
    await client.get(`/${nextLevel}/`).expect(200);
  });

  // 22 关：Accept-Language 含 en 时返回第 23 关线索，默认语言不泄露
  test('22 returns different content for English and default language branches', async () => {
    const englishRes = await request(app)
      .get('/api/22')
      .set('Accept-Language', 'en-US,en;q=0.9');
    const defaultRes = await request(app).get('/api/22');

    expect(englishRes.status).toBe(200);
    expect(englishRes.body.message).toContain('23-f6y5v4v0k0');

    expect(defaultRes.status).toBe(200);
    expect(defaultRes.body.message).not.toContain('23-f6y5v4v0k0');
  });

  // 24 关：feed.xml 中包含第 25 关路径
  test('24 exposes the 25 clue inside feed.xml', async () => {
    const res = await request(app).get('/24-n2w0c9l1t8/feed.xml');

    expect(res.status).toBe(200);
    expect(res.text).toContain('25-v5f2b5h0e9');
  });

  // 25 关：/api/25 按档案 ID 返回无会话密文，缺参/重复参 400、不存在 404
  test('25 serves one encrypted record per ID without a session', async () => {
    const app = createTestApp();
    for (const id of ['AR-018', 'AR-042', 'AR-079']) {
      const response = await request(app)
        .get('/api/25')
        .query({ id })
        .expect('Cache-Control', 'no-store')
        .expect(200);
      expect(response.headers['set-cookie']).toBeUndefined();
      expect(Object.keys(response.body)).toEqual(['data']);
      expect(response.body.data).toEqual(expect.any(String));
      expect(response.text).not.toContain(id);
      expect(response.text).not.toContain('26-h7m2q9x4pl');
    }
    await request(app)
      .get('/api/25')
      .expect('Cache-Control', 'no-store')
      .expect(400);
    await request(app).get('/api/25?id=AR-018&id=AR-042').expect(400);
    await request(app).get('/api/25?id=nonexistent').expect(404);
    await request(app).get('/25-v5f2b5h0e9/').expect(200);
    await request(app).get('/25-v5f2b5h0e9/sw.js').expect(200);
    await request(app).get('/26-h7m2q9x4pl/').expect(200);
  });
});
