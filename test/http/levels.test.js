const express = require('express');
const cookieParser = require('cookie-parser');
const fs = require('fs');
const path = require('path');
const request = require('supertest');
const { createTestApp, getDailyPassword } = require('../helpers/createTestApp');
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

  test('05 rejects unsupported methods and accepts POST on the same route', async () => {
    await Promise.all(
      ['get', 'head', 'put', 'patch', 'delete'].map((method) =>
        client[method]('/api/05').expect(405).expect('Allow', 'POST, OPTIONS')
      )
    );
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

  test('12 returns the delivery clue for room 13 after vending machine login', async () => {
    const rooms = '/api/12/get_room_info?room_id=13';
    await client.get(rooms).expect(401);

    const login = await client
      .post('/api/12/login')
      .type('form')
      .send({ username: 'admin', password: getDailyPassword() })
      .expect(200);
    // The local HTTP client cannot automatically send a Secure cookie.
    const cookie = login.headers['set-cookie']
      .find((value) => value.includes('Path=/api/12;'))
      .split(';', 1)[0];
    const res = await client.get(rooms).set('Cookie', cookie).expect(200);
    expect(res.body.message).toMatch(clue);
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
  let app;

  beforeEach(() => {
    app = createIsolatedLevelsApp();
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
      'bytes=-',
      'bytes=-16',
      `bytes=${total - 1}-`,
      'bytes=0-0,2-2',
      'bytes=-1-2',
      'bytes=0-1.5',
      'bytes=1-0',
      `bytes=${total}-${total + 1}`,
      `bytes=${huge}-${huge}`,
      'bytes=0-16',
      `bytes=${total - 17}-${huge}`,
    ];
    for (const range of invalidRanges) {
      const res = await getRange(range)
        .expect(416)
        .expect('Content-Range', `bytes */${total}`)
        .expect('Accept-Ranges', 'bytes')
        .expect('Cache-Control', 'no-store');
      expect(res.body.message).toMatch(/\S/);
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
    expect(defaultRes.body.message).toMatch(/[\u4e00-\u9fff]/);
    expect(defaultRes.body.message).not.toContain('23-f6y5v4v0k0');
  });

  // 测试方式：直接读取 feed.xml，验证 RSS/Feed 文件是否承担了藏线索的职责。
  // 通过标准：返回 200，XML 内容中出现 25 的路径。
  test('24 exposes the 25 clue inside feed.xml', async () => {
    const res = await request(app).get('/24-n2w0c9l1t8/feed.xml');

    expect(res.status).toBe(200);
    expect(res.text).toContain('25-v5f2b5h0e9');
  });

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
    await request(app).get('/api/25/AR-018').expect(404);
    await request(app).get('/25-v5f2b5h0e9/').expect(200);
    await request(app).get('/25-v5f2b5h0e9/sw.js').expect(200);
    await request(app).get('/26-h7m2q9x4pl/').expect(200);
    await request(app).post('/api/25/login').expect(404);
    await request(app).get('/api/25/state').expect(404);
  });
});
