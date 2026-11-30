import assert from 'node:assert/strict';
import test from 'node:test';
import { createPortraitStorage, portraitObjectKey } from '../dist/providers/portrait-storage.js';

const projectId = '0db23a5d-8683-4982-998f-d861f22376ed';
const assetId = 'f10afc2b-d8ff-4910-92f3-ba10789450d1';
const config = { origin: 'https://project.example', bucket: 'private-portraits', serviceRoleKey: 'private-key' };

test('uses immutable scoped paths, authenticated reads, and exact object deletes', async () => {
  const calls = [];
  const bytes = Buffer.from([0, 128, 255]);
  const storage = createPortraitStorage(config, async (url, init) => {
    calls.push({ url, ...init });
    return new Response(bytes);
  });
  const key = portraitObjectKey(projectId, assetId);
  assert.equal(key, 'projects/' + projectId + '/portraits/' + assetId + '.webp');
  assert.throws(() => portraitObjectKey('../bad', assetId));
  await storage.put(key, bytes);
  assert.deepEqual(await storage.read(key, bytes.length), bytes);
  await storage.remove(key);
  assert.equal(calls[0].url, config.origin + '/storage/v1/object/private-portraits/' + key);
  assert.equal(calls[0].headers.get('x-upsert'), 'false');
  assert.deepEqual(Buffer.from(calls[0].body), bytes);
  assert.equal(calls[1].url, config.origin + '/storage/v1/object/authenticated/private-portraits/' + key);
  assert.deepEqual(JSON.parse(calls[2].body), { prefixes: [key] });
  for (const call of calls) {
    assert.equal(call.headers.get('authorization'), 'Bearer private-key');
    assert.equal(call.redirect, 'error');
  }
});

test('rejects incomplete or excess bytes and hides provider failures', async () => {
  const key = portraitObjectKey(projectId, assetId);
  const safeError = { code: 'PORTRAIT_STORAGE_UNAVAILABLE', message: 'Photo storage is temporarily unavailable. Try again.' };
  for (const count of [0, 3]) {
    const storage = createPortraitStorage(config, async () => new Response(new Uint8Array(count)));
    await assert.rejects(storage.read(key, 2), safeError);
  }
  for (const request of [
    async () => new Response('token and provider internals', { status: 500 }),
    async () => { throw new Error('private-key'); },
  ]) {
    await assert.rejects(createPortraitStorage(config, request).remove(key), safeError);
  }
});
