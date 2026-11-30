import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import sharp from 'sharp';
import { createProjectRouter } from '../dist/modules/project/project.route.js';
import { createPortraitRepository } from '../dist/modules/project/portrait.repository.js';
import { createPortraitService } from '../dist/modules/project/portrait.service.js';
import { PORTRAIT_UPLOAD_LIMIT } from '../dist/modules/project/portrait-image.js';
import { featureFixture } from './helpers/features.mjs';

async function fixture(t, configured = true) {
  const project = randomUUID(), sibling = randomUUID(), archived = randomUUID();
  const assets = new Map(), objects = new Map();
  const auth = await featureFixture(t, (guard, ownerId) => {
    const repository = createPortraitRepository({
      project: { async findUnique({ where: { id_userId: key } }) {
        if (key.userId !== ownerId || ![project, sibling, archived].includes(key.id)) return null;
        return { status: key.id === archived ? 'ARCHIVED' : 'DRAFT' };
      } },
      portraitAsset: {
        async create({ data }) { assets.set(data.id, { ...data, status: 'PENDING' }); },
        async updateMany({ where, data }) {
          const row = assets.get(where.id);
          if (row?.projectId !== where.projectId || row?.status !== where.status) return { count: 0 };
          Object.assign(row, data);
          return { count: 1 };
        },
        async findFirst({ where }) {
          const row = assets.get(where.id);
          return row?.projectId === where.projectId && row?.status === where.status ? row : null;
        },
      },
    });
    const storage = {
      async put(key, bytes) { objects.set(key, bytes); },
      async read(key) { return objects.get(key); },
    };
    return { projectRouter: createProjectRouter({}, guard, createPortraitService(repository, configured ? storage : null)) };
  });
  const path = (id = project) => '/projects/' + id + '/portrait-assets';
  const upload = (body, id, headers) => auth.request(path(id), {
    method: 'POST', headers: { 'Content-Type': 'application/octet-stream', ...headers }, body,
  });
  const png = await sharp({ create: { width: 2, height: 3, channels: 3, background: 'blue' } }).png().toBuffer();
  return { ...auth, assets, objects, path, upload, png, project, sibling, archived };
}

test('session and project ownership guard uploads and reads, including same-owner sibling projects', async (t) => {
  const f = await fixture(t);
  const path = f.path();
  const options = { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: f.png };
  assert.equal((await fetch(f.url + path, options)).status, 401);
  const cookie = { ...options, headers: { ...options.headers, Cookie: 'gitfolio_session=' + f.token } };
  assert.equal((await fetch(f.url + path, cookie)).status, 403);
  assert.equal((await f.upload(f.png, f.project, { Authorization: 'Bearer ' + f.otherToken })).status, 404);
  assert.equal((await f.upload(f.png, f.archived)).status, 409);
  const stored = await fetch(f.url + path, { ...cookie, headers: { ...cookie.headers, Origin: 'http://localhost:5173' } });
  assert.equal(stored.status, 201);
  const { data } = await stored.json();
  assert.deepEqual([data.width, data.height], [2, 3]);
  assert.ok(!('objectKey' in data));
  const preview = path + '/' + data.assetId;
  assert.equal((await fetch(f.url + preview)).status, 401);
  assert.equal((await f.request(preview, { headers: { Authorization: 'Bearer ' + f.otherToken } })).status, 404);
  assert.equal((await f.request(f.path(f.sibling) + '/' + data.assetId)).status, 404);
  const response = await fetch(f.url + preview, { headers: { Cookie: 'gitfolio_session=' + f.token } });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'image/webp');
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.equal((await sharp(Buffer.from(await response.arrayBuffer())).metadata()).height, 3);
  assert.equal(f.assets.size, 1);
});

test('disabled storage, invalid formats, and oversized HTTP bodies return safe errors', async (t) => {
  const disabled = await fixture(t, false);
  assert.equal((await (await disabled.upload(disabled.png)).json()).error.code, 'PORTRAIT_UPLOADS_DISABLED');
  const f = await fixture(t);
  for (const [bytes, status, code] of [
    [Buffer.from('not an image'), 415, 'PORTRAIT_UNSUPPORTED'],
    [Buffer.alloc(PORTRAIT_UPLOAD_LIMIT + 1), 413, 'PORTRAIT_TOO_LARGE'],
  ]) {
    const response = await f.upload(bytes);
    assert.equal(response.status, status);
    assert.equal((await response.json()).error.code, code);
  }
  assert.equal(f.assets.size, 0);
});
