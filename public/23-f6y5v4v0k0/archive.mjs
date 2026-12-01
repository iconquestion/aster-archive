let modulePromise;

function decodeHex(value) {
  if (typeof value !== 'string' || !/^(?:[\da-f]{2})+$/i.test(value)) {
    throw new Error('档案数据格式不正确');
  }
  return Uint8Array.from(value.match(/../g), (byte) => parseInt(byte, 16));
}

function loadModule() {
  modulePromise ??= fetch(new URL('./archive.wasm', import.meta.url))
    .then((response) => {
      if (!response.ok) throw new Error('无法加载档案解密模块');
      return response.arrayBuffer();
    })
    .then((bytes) => WebAssembly.instantiate(bytes))
    .then(({ instance }) => instance.exports);
  return modulePromise;
}

export async function decryptArchive(archive) {
  const key = decodeHex(archive.key);
  const iv = decodeHex(archive.iv);
  const tag = decodeHex(archive.tag);
  const ciphertext = decodeHex(archive.ciphertext);
  if (key.length !== 32 || iv.length !== 12 || tag.length !== 16) {
    throw new Error('档案解密材料不正确');
  }

  const wasm = await loadModule();
  const length = key.length + iv.length + tag.length + ciphertext.length;
  const pointer = wasm.allocate(length);
  try {
    const buffer = new Uint8Array(wasm.memory.buffer, pointer, length);
    buffer.set(key, 0);
    buffer.set(iv, 32);
    buffer.set(tag, 44);
    buffer.set(ciphertext, 60);
    if (wasm.decrypt(pointer, ciphertext.length) !== 1) {
      throw new Error('档案完整性校验失败');
    }
    return new TextDecoder('utf-8', { fatal: true }).decode(
      new Uint8Array(wasm.memory.buffer, pointer + 60, ciphertext.length)
    );
  } finally {
    new Uint8Array(wasm.memory.buffer, pointer, length).fill(0);
    wasm.release(pointer, length);
  }
}
