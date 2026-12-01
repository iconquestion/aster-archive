const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { webcrypto } = require('crypto');
const express = require('express');
const request = require('supertest');
const level25Router = require('../../src/levels/25');

const levelDir = path.join(__dirname, '../../public/25-v5f2b5h0e9');
const origin = 'http://localhost';
const pageUrl = `${origin}/25-v5f2b5h0e9/`;

class Element {
  constructor(tag) {
    this.tag = tag;
    this.children = [];
    this.dataset = {};
    this.attributes = {};
    this.classList = { toggle() {} };
  }

  append(...elements) {
    for (const element of elements) element.parent = this;
    this.children.push(...elements);
  }

  replaceChildren(...elements) {
    this.children = [];
    this.append(...elements);
  }

  replaceWith(element) {
    const index = this.parent.children.indexOf(this);
    element.parent = this.parent;
    this.parent.children[index] = element;
  }

  querySelectorAll(tag) {
    return this.children.flatMap((element) => [
      ...(element.tag === tag ? [element] : []),
      ...element.querySelectorAll(tag),
    ]);
  }

  setAttribute(name, value) {
    this.attributes[name] = value;
  }

  addEventListener() {}
}

// Exercise the actual page and worker scripts together without a browser UI.
function createLevelHarness() {
  const app = express();
  app.use('/api/25', level25Router);

  const networkRequests = [];
  const networkBodies = [];
  const pageRequests = [];
  const workerListeners = {};
  const containerListeners = {};
  const cacheEntries = new Map();
  const cache = {
    async match(key) {
      return cacheEntries.get(String(key))?.clone();
    },
    async put(key, response) {
      cacheEntries.set(String(key), response.clone());
    },
    async keys() {
      return [...cacheEntries.keys()];
    },
    async delete(key) {
      return cacheEntries.delete(String(key));
    },
  };
  const client = { id: 'client-1', url: pageUrl };
  const registration = { scope: pageUrl, async update() {} };
  const elements = {
    records: new Element('div'),
    message: new Element('p'),
    retry: new Element('button'),
  };
  const session = new Map();
  let afterNetworkRequest = () => {};

  async function serverFetch(input) {
    const url = new URL(typeof input === 'string' ? input : input.url, origin);
    networkRequests.push(url.pathname + url.search);
    const response = await request(app).get(url.pathname + url.search);
    networkBodies.push(response.body);
    afterNetworkRequest();
    return new Response(JSON.stringify(response.body), {
      status: response.status,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  function createWorkerContext() {
    const context = vm.createContext({
      Headers,
      Response,
      TextDecoder,
      TextEncoder,
      URL,
      atob,
      crypto: webcrypto,
      fetch: serverFetch,
      caches: {
        async open() {
          return cache;
        },
        async delete() {
          return true;
        },
      },
      self: {
        location: { origin },
        registration,
        clients: {
          async matchAll() {
            return [client];
          },
        },
        addEventListener(type, handler) {
          workerListeners[type] = handler;
        },
      },
    });
    vm.runInContext(
      fs.readFileSync(path.join(levelDir, 'sw.js'), 'utf8'),
      context
    );
    return context;
  }
  let workerContext = createWorkerContext();

  function newController() {
    return {
      postMessage(data, ports) {
        workerListeners.message({
          data,
          source: client,
          ports,
          waitUntil(promise) {
            void promise;
          },
        });
      },
    };
  }

  const serviceWorker = {
    controller: newController(),
    ready: Promise.resolve(registration),
    async register() {
      return registration;
    },
    addEventListener(type, handler) {
      (containerListeners[type] ??= new Set()).add(handler);
    },
    removeEventListener(type, handler) {
      containerListeners[type]?.delete(handler);
    },
  };

  function switchController() {
    serviceWorker.controller = newController();
    for (const listener of containerListeners.controllerchange ?? [])
      listener();
  }

  async function fetchAs(clientId, input) {
    const url = new URL(input, origin);
    let response;
    workerListeners.fetch({
      clientId,
      request: { url: url.href, method: 'GET' },
      respondWith(value) {
        response = value;
      },
    });
    return response ?? serverFetch(url.href);
  }

  async function pageFetch(input) {
    const url = new URL(input, origin);
    pageRequests.push(url.pathname + url.search);
    return fetchAs(client.id, url.href);
  }

  class MessageChannel {
    constructor() {
      this.port1 = { close() {} };
      this.port2 = {
        postMessage: (data) => this.port1.onmessage({ data }),
      };
    }
  }

  const pageContext = vm.createContext({
    document: {
      getElementById(id) {
        return elements[id];
      },
      createElement(tag) {
        return new Element(tag);
      },
    },
    navigator: { serviceWorker },
    sessionStorage: {
      getItem(key) {
        return session.get(key) ?? null;
      },
      setItem(key, value) {
        session.set(key, value);
      },
    },
    localStorage: { removeItem() {} },
    MessageChannel,
    fetch: pageFetch,
    setTimeout,
    clearTimeout,
  });
  const html = fs.readFileSync(path.join(levelDir, 'index.html'), 'utf8');
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  vm.runInContext(script, pageContext);

  return {
    elements,
    networkRequests,
    networkBodies,
    pageRequests,
    pageContext,
    fetchAs,
    get workerContext() {
      return workerContext;
    },
    switchController,
    restartWorker() {
      workerContext = createWorkerContext();
    },
    useOlderController() {
      serviceWorker.controller = {
        postMessage(_data, ports) {
          ports[0].postMessage({ ok: true, tabId: 'old-tab', protocol: 4 });
          setImmediate(switchController);
        },
      };
    },
    async storedState() {
      const key = cacheEntries.keys().next().value;
      return cacheEntries.get(key).clone().json();
    },
    async removeEncryptedRecord(id) {
      const key = cacheEntries.keys().next().value;
      const state = await cacheEntries.get(key).clone().json();
      delete state.encryptedRecords[id];
      cacheEntries.set(key, new Response(JSON.stringify(state)));
    },
    afterNetwork(callback) {
      afterNetworkRequest = callback;
    },
    evaluate(source) {
      return vm.runInContext(source, pageContext);
    },
  };
}

test('25 loads three encrypted records and redacts them in the worker', async () => {
  const level = createLevelHarness();
  await level.evaluate('connecting');

  const initialRequests = [
    '/api/25?id=AR-018',
    '/api/25?id=AR-042',
    '/api/25?id=AR-079',
  ];
  expect(level.evaluate('connected')).toBe(true);
  expect(level.pageRequests).toEqual(initialRequests);
  expect(level.networkRequests).toEqual(initialRequests);
  expect(
    level.elements.records.children.map((record) => record.dataset.id)
  ).toEqual(['AR-018', 'AR-042', 'AR-079']);
  expect(
    level.elements.records.children.map(
      (record) => record.children[1].textContent
    )
  ).toEqual(['***', '***', '***']);

  expect(level.networkBodies.map((body) => Object.keys(body))).toEqual([
    ['data'],
    ['data'],
    ['data'],
  ]);
  expect(JSON.stringify(level.networkBodies)).not.toContain('AR-079');
  expect(JSON.stringify(level.networkBodies)).not.toContain('封存设施通行记录');
  expect(JSON.stringify(level.networkBodies)).not.toContain('绝密');
  expect(JSON.stringify(level.networkBodies)).not.toContain('26-h7m2q9x4pl');
  expect(JSON.stringify(level.networkBodies)).not.toContain('阅览室每日开放');
  const savedState = await level.storedState();
  expect(savedState.encryptedRecords['AR-079']).toBe(
    level.networkBodies[2].data
  );
  expect(JSON.stringify(savedState)).not.toContain('26-h7m2q9x4pl');
  expect(JSON.stringify(savedState)).not.toContain('封存设施通行记录');
  level.workerContext.encryptedData = level.networkBodies[2].data;
  const secret = await vm.runInContext(
    'decryptRecord(encryptedData)',
    level.workerContext
  );
  expect(secret.id).toBe('AR-079');
  expect(secret.classification).toBe('绝密');
  expect(secret.data).toContain('26-h7m2q9x4pl');
  const secretLength =
    level.elements.records.children[2].children[2].textContent;
  expect(secretLength).toBe(`已隐藏 ${Array.from(secret.data).length} 个字符`);

  const tampered = Buffer.from(level.networkBodies[2].data, 'base64');
  tampered[tampered.length - 1] ^= 1;
  level.workerContext.tamperedData = tampered.toString('base64');
  await expect(
    vm.runInContext('decryptRecord(tamperedData)', level.workerContext)
  ).rejects.toThrow();

  await level.evaluate("changeVisibility('AR-018', true)");
  expect(level.elements.records.children[0].children[1].textContent).toBe(
    '阅览室每日开放，访客须在离开前归还借阅的卷宗。'
  );
  expect(level.pageRequests).toEqual(initialRequests);
  expect(level.networkRequests).toEqual(initialRequests);

  const opened = await level.pageContext.fetch('/api/25?id=AR-018');
  expect((await opened.json()).record.data).toBe(
    '阅览室每日开放，访客须在离开前归还借阅的卷宗。'
  );

  await level.evaluate("changeVisibility('AR-018', false)");
  expect(level.elements.records.children[0].children[1].textContent).toBe(
    '***'
  );
  expect(level.networkRequests).toHaveLength(4);
  expect(level.pageRequests).toHaveLength(4);

  const closed = await level.pageContext.fetch('/api/25?id=AR-018');
  expect((await closed.json()).record.data).toBe('***');
  await level.evaluate("changeVisibility('AR-079', true)");
  expect(level.elements.message.textContent).toBe('安全策略拒绝公开该档案');
  expect(level.networkRequests.slice(3)).toEqual([
    '/api/25?id=AR-018',
    '/api/25?id=AR-018',
  ]);

  level.switchController();
  await level.evaluate('connecting');
  expect(level.evaluate('connected')).toBe(true);
  expect(level.networkRequests).toHaveLength(5);

  const intercepted = await level.pageContext.fetch('/api/25?id=AR-079');
  const interceptedBody = await intercepted.json();
  expect(interceptedBody.record).toMatchObject({ data: '***', hidden: true });
  expect(JSON.stringify(interceptedBody)).not.toContain('26-h7m2q9x4pl');
  expect(JSON.stringify(level.networkBodies.at(-1))).not.toContain(
    '26-h7m2q9x4pl'
  );
  expect(level.networkBodies.at(-1).data).not.toBe(level.networkBodies[2].data);
});

test('25 restores encrypted records after a worker restart without more requests', async () => {
  const level = createLevelHarness();
  await level.evaluate('connecting');
  level.restartWorker();

  await level.evaluate("changeVisibility('AR-018', true)");
  expect(level.elements.records.children[0].children[1].textContent).toBe(
    '阅览室每日开放，访客须在离开前归还借阅的卷宗。'
  );
  await level.evaluate("changeVisibility('AR-079', true)");
  expect(level.elements.message.textContent).toBe('安全策略拒绝公开该档案');
  expect(level.networkRequests).toHaveLength(3);
  expect(level.elements.records.children[2].children[1].textContent).toBe(
    '***'
  );
});

test('25 keeps duplicated tabs and their cached records isolated', async () => {
  const level = createLevelHarness();
  await level.evaluate('connecting');
  await level.evaluate("changeVisibility('AR-018', true)");
  const original = await level.storedState();
  level.workerContext.copiedTabId = original.tabId;
  const duplicate = await vm.runInContext(
    "initialize('client-2', copiedTabId)",
    level.workerContext
  );
  expect(duplicate.tabId).not.toBe(original.tabId);

  const response = await level.fetchAs('client-2', '/api/25?id=AR-018');
  expect((await response.json()).record).toMatchObject({
    data: '***',
    hidden: true,
  });
  const opened = await vm.runInContext(
    "updatePreference('client-2', 'AR-018', true)",
    level.workerContext
  );
  expect(opened.record.hidden).toBe(false);
  await level.evaluate("changeVisibility('AR-018', false)");
  const stillOpen = await vm.runInContext(
    "updatePreference('client-2', 'AR-018', true)",
    level.workerContext
  );
  expect(stillOpen.record.hidden).toBe(false);
  expect(level.networkRequests).toHaveLength(4);
});

test('25 asks for a refresh if the encrypted cache is missing', async () => {
  const level = createLevelHarness();
  await level.evaluate('connecting');
  await level.removeEncryptedRecord('AR-018');

  await level.evaluate("changeVisibility('AR-018', true)");
  expect(level.elements.message.textContent).toBe(
    '档案视图已失效，请刷新页面。'
  );
  expect(level.networkRequests).toHaveLength(3);
  expect(level.elements.records.children[0].children[1].textContent).toBe(
    '***'
  );
});

test('25 waits for an older worker to be replaced before loading records', async () => {
  const level = createLevelHarness();
  level.useOlderController();
  await level.evaluate('connecting');

  expect(level.evaluate('connected')).toBe(true);
  expect(level.networkRequests).toEqual([
    '/api/25?id=AR-018',
    '/api/25?id=AR-042',
    '/api/25?id=AR-079',
  ]);
  expect(level.elements.records.children).toHaveLength(3);
});

test('25 does not repeat startup requests automatically when the worker changes mid-load', async () => {
  const level = createLevelHarness();
  level.afterNetwork(() => {
    level.afterNetwork(() => {});
    level.switchController();
  });
  await level.evaluate('connecting');

  expect(level.evaluate('connected')).toBe(false);
  expect(level.networkRequests).toEqual(['/api/25?id=AR-018']);
  expect(level.elements.records.children).toHaveLength(0);
  expect(level.elements.retry.hidden).toBe(false);

  await level.evaluate('connect()');
  expect(level.evaluate('connected')).toBe(true);
  expect(level.networkRequests.slice(1)).toEqual([
    '/api/25?id=AR-018',
    '/api/25?id=AR-042',
    '/api/25?id=AR-079',
  ]);
});
