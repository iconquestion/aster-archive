const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const request = require('supertest');
const { deployedHome } = require('../../src/deployedHome');
const { createTestApp } = require('../helpers/createTestApp');

test('the home page links to the latest entry and all milestone targets exist', async () => {
  const client = request(createTestApp());
  const home = (await client.get('/').expect(200)).text;
  const log = (await client.get('/updates/').expect(200)).text;
  const anchors = [...log.matchAll(/id="(release-[^"]+)"/g)].map((m) => m[1]);
  expect(anchors.length).toBeGreaterThan(0);
  expect(new Set(anchors).size).toBe(anchors.length);
  expect(home).toContain(`href="/updates/#${anchors[0]}"`);
  expect(home).not.toContain('href="/status/"');
  expect(log).not.toContain('href="/status/"');
  for (const [, target] of log.matchAll(/href="#([^"]+)"/g)) {
    expect(anchors).toContain(target);
  }
  await client.get('/00-letsstart/').expect(200);
  await client.get('/css/archive.css').expect(200);
  await client.get('/archive.svg').expect(200);
});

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
