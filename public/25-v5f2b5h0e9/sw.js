/* global Headers, Response, TextDecoder, TextEncoder, URL, atob, caches, crypto, fetch, self */
const STATE_CACHE = 'level-25-redacted-v1';
const LEGACY_CACHE = 'level-25-terminal-v1';
const LEVEL_PREFIX = '/25-v5f2b5h0e9/';
const API_PATH = '/api/25';
const DATA_KEY = 'aster-archive-level25-view-key!!';
const STATE_TTL = 7 * 24 * 60 * 60 * 1000;

// Serialize tab claims, cleanup, and updates that read and then write state.
let pendingState = Promise.resolve();

function withState(operation) {
  const task = pendingState.then(operation);
  pendingState = task.catch(() => {});
  return task;
}

async function decryptRecord(data) {
  const bytes = Uint8Array.from(atob(data), (character) =>
    character.charCodeAt(0)
  );
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(DATA_KEY),
    'AES-GCM',
    false,
    ['decrypt']
  );
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: bytes.subarray(0, 12) },
    key,
    bytes.subarray(12)
  );
  return JSON.parse(new TextDecoder().decode(plaintext));
}

function redactRecord(record, visible) {
  const hidden =
    record.classification === '绝密' || !visible.includes(record.id);
  return {
    ...record,
    data: hidden ? '***' : record.data,
    hidden,
    hiddenLength: hidden ? Array.from(record.data).length : null,
  };
}

function stateKey(tabId) {
  return new URL(`__redacted_state__/${tabId}`, self.registration.scope).href;
}

async function readState(cache, key) {
  const response = await cache.match(key);
  return response ? response.json() : null;
}

async function writeState(cache, state) {
  await cache.put(
    stateKey(state.tabId),
    new Response(JSON.stringify(state), {
      headers: { 'Content-Type': 'application/json' },
    })
  );
}

async function findClientState(cache, clientId) {
  if (!clientId) return null;

  // Cache keys use tab IDs because browser client IDs change on navigation.
  for (const key of await cache.keys()) {
    const state = await readState(cache, key);
    if (state?.clientId === clientId) return state;
  }
  return null;
}

async function initialize(clientId, requestedTabId) {
  const cache = await caches.open(STATE_CACHE);
  const liveClients = await self.clients.matchAll({
    type: 'window',
    includeUncontrolled: true,
  });
  const liveIds = new Set(liveClients.map((client) => client.id));

  for (const key of await cache.keys()) {
    const state = await readState(cache, key);
    if (
      state &&
      !liveIds.has(state.clientId) &&
      Date.now() - state.updatedAt > STATE_TTL
    ) {
      await cache.delete(key);
    }
  }

  const validId =
    typeof requestedTabId === 'string' &&
    /^[0-9a-f-]{36}$/i.test(requestedTabId);
  let state = validId ? await readState(cache, stateKey(requestedTabId)) : null;

  // sessionStorage may be copied by Duplicate Tab or window.open. A live
  // owner keeps its state; the new tab receives a separate, hidden-by-default one.
  if (state && state.clientId !== clientId && liveIds.has(state.clientId)) {
    state = null;
  }
  if (!state) {
    state = { tabId: crypto.randomUUID(), visible: [] };
  }

  state.clientId = clientId;
  state.updatedAt = Date.now();
  await writeState(cache, state);
  return { ok: true, tabId: state.tabId, protocol: 5 };
}

async function updatePreference(clientId, id, visible) {
  const cache = await caches.open(STATE_CACHE);
  const state = await findClientState(cache, clientId);
  if (!state || typeof id !== 'string' || typeof visible !== 'boolean') {
    throw new Error('档案视图尚未准备好，请刷新页面。');
  }

  const encrypted = state.encryptedRecords?.[id];
  if (!encrypted) throw new Error('档案视图已失效，请刷新页面。');
  const record = await decryptRecord(encrypted);
  if (visible && record.classification === '绝密') {
    return { ok: false, message: '安全策略拒绝公开该档案' };
  }

  const preferences = new Set(state.visible);
  if (visible) preferences.add(id);
  else preferences.delete(id);
  state.visible = [...preferences];
  state.updatedAt = Date.now();
  await writeState(cache, state);
  return { ok: true, record: redactRecord(record, state.visible) };
}

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.delete(LEGACY_CACHE).then(() => self.clients.claim()));
});

self.addEventListener('message', (event) => {
  const client = event.source;
  const port = event.ports[0];
  if (!client?.id || !port || !client.url) return;

  const url = new URL(client.url);
  if (
    url.origin !== self.location.origin ||
    !url.pathname.startsWith(LEVEL_PREFIX)
  ) {
    return;
  }

  const task = withState(async () => {
    try {
      let result;
      if (event.data?.type === 'initialize') {
        result = await initialize(client.id, event.data.tabId);
      } else if (event.data?.type === 'set-visibility') {
        result = await updatePreference(
          client.id,
          event.data.id,
          event.data.visible
        );
      } else {
        throw new Error('无法处理此操作。');
      }
      port.postMessage(result);
    } catch (error) {
      port.postMessage({ ok: false, message: error.message });
    }
  });
  event.waitUntil(task);
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (
    event.request.method !== 'GET' ||
    url.origin !== self.location.origin ||
    url.pathname !== API_PATH
  ) {
    return;
  }

  event.respondWith(
    (async () => {
      const response = await fetch(event.request);
      if (!response.ok) return response;

      const { data } = await response.json();
      const record = await decryptRecord(data);
      const body = {};
      const state = await withState(async () => {
        const cache = await caches.open(STATE_CACHE);
        const current = await findClientState(cache, event.clientId);
        if (!current) return null;

        current.encryptedRecords ??= {};
        current.encryptedRecords[record.id] = data;
        if (
          record.classification === '绝密' &&
          current.visible.includes(record.id)
        ) {
          current.visible = current.visible.filter((id) => id !== record.id);
          body.message = '安全策略拒绝公开该档案';
        }
        await writeState(cache, current);
        return current;
      });
      body.record = redactRecord(record, state?.visible ?? []);

      const headers = new Headers(response.headers);
      headers.delete('Content-Length');
      headers.delete('Content-Encoding');
      headers.delete('ETag');
      headers.set('Cache-Control', 'no-store');
      return new Response(JSON.stringify(body), {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
    })()
  );
});
