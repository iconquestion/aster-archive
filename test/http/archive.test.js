// 首页与部署时间注入测试：验证主入口可访问与 current 软链的 Last Build 渲染。
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const request = require('supertest');
const { deployedHome } = require('../../src/deployedHome');
const { createTestApp } = require('../helpers/createTestApp');

// 首页、起始页及核心静态资源均可正常访问
test('the home page serves entry links and static assets', async () => {
  const client = request(createTestApp());
  const home = (await client.get('/').expect(200)).text;
  expect(home).toContain('href="/00-letsstart/"');
  await client.get('/00-letsstart/').expect(200);
  await client.get('/css/archive.css').expect(200);
  await client.get('/archive.svg').expect(200);
});

// 生产目录存在 current 软链指向当前版本时，按 UTC+8 注入 Last Build 且不修改磁盘 HTML
test('Last Build reflects the active release link in UTC+8 and leaves static HTML untouched', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aa-site-'));
  try {
    const root = path.join(dir, 'releases', 'example');
    const link = path.join(dir, 'current');
    const file = path.join(root, 'public/index.html');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, '<!-- deployment-time -->');
    expect(deployedHome(root)).toBeNull();
    fs.symlinkSync(root, link, 'junction');
    const instant = new Date('2026-12-01T16:03:09Z');
    fs.lutimesSync(link, instant, instant);
    expect(deployedHome(root)).toContain('2026-12-02 00:03 (UTC+8)');
    expect(deployedHome(path.join(dir, 'releases', 'old'))).toBeNull();
    expect(fs.readFileSync(file, 'utf8')).toBe('<!-- deployment-time -->');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
