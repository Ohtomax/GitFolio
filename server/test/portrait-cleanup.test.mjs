import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { PrismaClient } from '@prisma/client';
import { createDeploymentRepository } from '../dist/modules/deployment/deployment.repository.js';
import { createProjectRepository } from '../dist/modules/project/project.repository.js';
import { createProjectService } from '../dist/modules/project/project.service.js';
import { createPortraitService } from '../dist/modules/project/portrait.service.js';
import { sweepUnusedPortraits } from '../dist/modules/project/portrait-cleanup.js';
import { createTemplateRepository } from '../dist/modules/template/template.repository.js';
import { seedTemplates, templateSeedData } from '../dist/modules/template/template.seed.js';
import { portraitObjectKey } from '../dist/providers/portrait-storage.js';
import sharp from 'sharp';

const url = process.env.GITFOLIO_TEST_PORTRAIT_DATABASE_URL;
const day = 86400000;
const skip = !url && 'Set GITFOLIO_TEST_PORTRAIT_DATABASE_URL to a migrated disposable database';

test('cleaner preserves a saved portrait and a queued snapshot, reclaims abandoned uploads, and retries partial deletes', { skip }, async () => {
  assert.match(new URL(url).pathname.slice(1), /^gitfolio_phase1_test_portrait[a-z0-9_]*$/);
  const db = new PrismaClient({ datasources: { db: { url } } });
  const owner = randomUUID();
  const ids = [];
  const projects = createProjectService(createProjectRepository(db), createTemplateRepository(db));
  const templateId = templateSeedData.find(({ defaultConfig }) => defaultConfig.theme.layout === 'kinetic').id;
  const create = (slug) => projects.create(owner, { slug, name: slug, templateId });
  const now = Date.now();
  try {
    await seedTemplates(db);
    await db.user.create({ data: { id: owner, githubId: owner, login: 'portrait-owner', encryptedAccessToken: 'fixture', githubScopes: 'repo' } });
    const project = await create('cleanup-fixture');
    const another = await create('deleted-fixture');
    const withinGrace = await create('recent-fixture');
    async function asset(projectId, status) {
      const id = randomUUID(); ids.push(id);
      return db.portraitAsset.create({ data: { id, projectId, status, objectKey: portraitObjectKey(projectId, id),
        width: 100, height: 100, mimeType: 'image/webp', byteSize: 100 } });
    }
    const old = await asset(project.id, 'READY'), next = await asset(project.id, 'READY');
    const abandoned = await asset(project.id, 'PENDING'), deleted = await asset(another.id, 'READY');
    const flaky = await asset(project.id, 'PENDING'), recent = await asset(withinGrace.id, 'READY');
    const save = (base, id) => projects.saveEditor(owner, base.id, { baseRevision: base.editorRevision,
      themeConfig: base.themeConfig, sections: base.sections.map(({ sortOrder: _order, ...section }) =>
        section.type === 'hero' ? { ...section, content: { ...section.content, portraitAssetId: id } } : section),
    });
    const saved = await save(project, old.id);
    const job = await createDeploymentRepository(db).start(owner, project.id, { requestId: randomUUID(),
      editorRevision: saved.editorRevision, repositoryName: 'gitfolio-' + project.slug, format: 'static' });
    await save(saved, next.id);
    assert.ok((await db.portraitAsset.findUnique({ where: { id: old.id } })).updatedAt.getTime() >= now);
    await projects.delete(owner, another.id);
    assert.equal((await db.portraitAsset.findUnique({ where: { id: deleted.id } })).projectId, null);
    await db.portraitAsset.updateMany({ where: { id: { in: ids.filter((id) => id !== recent.id) } },
      data: { updatedAt: new Date(now - 8 * day) } });

    const storageObjects = new Set([old, next, deleted, flaky, recent].map(({ objectKey }) => objectKey));
    let failOnce = true;
    const storage = { async remove(key) {
      storageObjects.delete(key);
      if (key === flaky.objectKey && failOnce) { failOnce = false; throw new Error('Lost storage acknowledgment'); }
    } };
    assert.deepEqual(await sweepUnusedPortraits(db, storage, undefined, () => now), { removed: 2, failed: 1 });
    assert.equal((await db.portraitAsset.findUnique({ where: { id: flaky.id } })).status, 'DELETING');
    assert.equal(storageObjects.has(old.objectKey), true);
    assert.equal(storageObjects.has(next.objectKey), true);
    assert.equal(storageObjects.has(recent.objectKey), true);
    assert.equal(await db.portraitAsset.findUnique({ where: { id: abandoned.id } }), null);
    assert.equal(await db.portraitAsset.findUnique({ where: { id: deleted.id } }), null);
    await db.deployment.update({ where: { id: job.id }, data: { status: 'FAILED' } });
    assert.deepEqual(await sweepUnusedPortraits(db, storage, undefined, () => now + 8 * day), { removed: 3, failed: 0 });
    assert.deepEqual([...storageObjects], [next.objectKey]);
    assert.equal((await db.portraitAsset.findUnique({ where: { id: next.id } })).status, 'READY');

    const contender = await asset(project.id, 'READY');
    await db.portraitAsset.update({ where: { id: contender.id }, data: { updatedAt: new Date(now - 8 * day) } });
    let releaseDelete, startDelete;
    const deletionStarted = new Promise((resolve) => { startDelete = resolve; });
    const allowDelete = new Promise((resolve) => { releaseDelete = resolve; });
    const sweep = sweepUnusedPortraits(db, { async remove(key) {
      assert.equal(key, contender.objectKey);
      startDelete();
      await allowDelete;
    } }, undefined, () => now);
    try {
      await Promise.race([deletionStarted, sweep.then(() => { throw new Error('The cleaner did not claim the contender'); })]);
      const current = await projects.get(owner, project.id);
      await assert.rejects(save(current, contender.id), { code: 'INVALID_PORTRAIT_REFERENCE' });
      const persisted = await projects.get(owner, project.id);
      assert.equal(persisted.editorRevision, current.editorRevision);
      assert.equal(persisted.sections.find(({ type }) => type === 'hero').content.portraitAssetId, next.id);
    } finally {
      releaseDelete();
      assert.deepEqual(await sweep, { removed: 1, failed: 0 });
    }
  } finally {
    await db.portraitAsset.deleteMany({ where: { id: { in: ids } } });
    await db.user.deleteMany({ where: { id: owner } });
    await db.$disconnect();
  }
});

test('an upload with a storage or database failure has a durable cleanup record before writing the object', async () => {
  const png = await sharp({ create: { width: 2, height: 2, channels: 3, background: 'red' } }).png().toBuffer();
  const projectId = randomUUID();
  for (const failure of ['reserve', 'put', 'markReady']) {
    const reservations = new Map(), calls = [];
    const step = (name) => { calls.push(name); if (failure === name) throw new Error(name); };
    const service = createPortraitService({
      async reserve(project, id, key) { step('reserve'); reservations.set(key, { project, id, status: 'PENDING' }); },
      async markReady() { step('markReady'); return true; },
    }, { async put(key) { assert.equal(reservations.get(key).project, projectId); step('put'); } });
    await assert.rejects(service.upload(projectId, png), { message: failure });
    assert.deepEqual(calls, ['reserve', 'put', 'markReady'].slice(0, ['reserve', 'put', 'markReady'].indexOf(failure) + 1));
    assert.equal(reservations.size, failure === 'reserve' ? 0 : 1);
  }
});
