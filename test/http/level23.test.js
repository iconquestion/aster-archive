const { createDecipheriv, createHash } = require('node:crypto');
const { readFileSync, readdirSync } = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const request = require('supertest');
const { createApp } = require('../../src/app');
const { createSilentLogger } = require('../helpers/createTestApp');

const levelDir = path.join(__dirname, '../../public/23-f6y5v4v0k0');
const flag = 'flag-24-n2w0c9l1t8';

function createClient() {
  const { app } = createApp({
    appOrigin: 'https://localhost:8443',
    logger: createSilentLogger(),
  });
  return request(app);
}

test('23 returns fresh authenticated ciphertext and no plaintext flag', async () => {
  const client = createClient();
  const first = await client
    .get('/api/23')
    .expect('Cache-Control', 'no-store')
    .expect(200);
  const second = await client.get('/api/23').expect(200);
  expect(first.text).not.toContain(flag);
  expect(first.body.key).toMatch(/^[a-f0-9]{64}$/);
  expect(first.body.iv).toMatch(/^[a-f0-9]{24}$/);
  expect(first.body.tag).toMatch(/^[a-f0-9]{32}$/);
  expect(first.body.ciphertext).toMatch(/^(?:[a-f0-9]{2})+$/);
  expect(first.body.key).not.toBe(second.body.key);
  expect(first.body.iv).not.toBe(second.body.iv);

  const decipher = createDecipheriv(
    'aes-256-gcm',
    Buffer.from(first.body.key, 'hex'),
    Buffer.from(first.body.iv, 'hex')
  );
  decipher.setAuthTag(Buffer.from(first.body.tag, 'hex'));
  const plaintext = Buffer.concat([
    decipher.update(Buffer.from(first.body.ciphertext, 'hex')),
    decipher.final(),
  ]).toString('utf8');
  expect(plaintext).toBe(flag);
  await client.get('/24-n2w0c9l1t8/').expect(200);
});

test('23 decryptArchive uses the WASM module and rejects an altered tag', async () => {
  const { body } = await createClient().get('/api/23').expect(200);
  const glueUrl = pathToFileURL(path.join(levelDir, 'archive.mjs')).href;
  const runner = `
    import assert from 'node:assert/strict';
    import { readFile } from 'node:fs/promises';
    globalThis.fetch = async url => new Response(await readFile(url));
    const { decryptArchive } = await import(process.argv[1]);
    const archive = JSON.parse(process.argv[2]);
    assert.equal(await decryptArchive(archive), process.argv[3]);
    const changedTag = (archive.tag[0] === '0' ? '1' : '0') + archive.tag.slice(1);
    await assert.rejects(() => decryptArchive({ ...archive, tag: changedTag }), /完整性校验失败/);
  `;
  const child = spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '--eval',
      runner,
      glueUrl,
      JSON.stringify(body),
      flag,
    ],
    { encoding: 'utf8' }
  );
  expect({ status: child.status, stderr: child.stderr }).toEqual({
    status: 0,
    stderr: '',
  });
});

test('23 security module matches its SRI declaration and static files contain no flag', () => {
  const html = readFileSync(path.join(levelDir, 'index.html'), 'utf8');
  const tag = html.match(/<script\b[^>]*\bsrc="\.\/security\.mjs"[^>]*>/s)?.[0];
  const integrity = tag?.match(/\bintegrity="([^"]+)"/)?.[1];
  const digest = createHash('sha384')
    .update(readFileSync(path.join(levelDir, 'security.mjs')))
    .digest('base64');
  expect(tag).toMatch(/\btype="module"/);
  expect(integrity).toBe(`sha384-${digest}`);
  for (const name of readdirSync(levelDir)) {
    expect(
      readFileSync(path.join(levelDir, name)).includes(Buffer.from(flag))
    ).toBe(false);
  }
});
