import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import sharp from 'sharp';
import { createDeploymentProcessor } from '../dist/modules/deployment/deployment.processor.js';
import { createDeploymentRepository } from '../dist/modules/deployment/deployment.repository.js';
import { readSnapshotPortraits } from '../dist/modules/deployment/deployment-portraits.js';
import { generateReactProject } from '../dist/generators/react.generator.js';
import { generateStaticSite } from '../dist/generators/static.generator.js';
import { ServiceError } from '../dist/utils/service-error.js';
import { generatorProject } from './helpers/portfolio.mjs';

const makeImage = (background) => sharp({ create: { width: 20, height: 20, channels: 3, background } }).webp().toBuffer();
const pathFor = (id) => 'assets/gitfolio-portraits/' + id + '.webp';

test('the worker reads the immutable portrait captured when the deployment was queued', async () => {
  const draft = generatorProject(), before = randomUUID(), after = randomUUID();
  const originalPhoto = await makeImage('blue');
  const replacement = await makeImage('red');
  draft.themeConfig.layout = 'kinetic';
  draft.sections[0].content = { ...draft.sections[0].content, portraitAssetId: before, portraitAlt: 'Original portrait' };
  const transaction = {
    project: { async updateMany() { return { count: 1 }; }, async findUniqueOrThrow() {
      return { ...draft, createdAt: new Date(draft.createdAt), updatedAt: new Date(draft.updatedAt),
        _count: { sections: draft.sections.length } };
    } },
    user: { async findUniqueOrThrow() { return { githubScopes: 'repo' }; } },
    deployment: { async findUnique() { return null; }, async findFirst() { return null; },
      async create({ data }) { return { ...data, source: null, user: { githubId: '123' } }; } },
  };
  const userId = randomUUID(), repositoryName = 'gitfolio-' + draft.slug;
  const record = await createDeploymentRepository({ async $transaction(run) { return run(transaction); } })
    .start(userId, draft.id, { requestId: randomUUID(), editorRevision: 0, repositoryName, format: 'static' });
  draft.sections[0].content.portraitAssetId = after;
  draft.sections[0].content.portraitAlt = 'New draft';

  const lookups = [], transitions = [];
  const objects = new Map([[before, originalPhoto], [after, replacement]]);
  const read = (project) => readSnapshotPortraits(project, { async ready(projectId, assetId) {
    lookups.push([projectId, assetId]);
    return { objectKey: assetId, mimeType: 'image/webp', byteSize: objects.get(assetId).length };
  } }, { async read(key, size) { assert.equal(size, objects.get(key).length); return objects.get(key); } });
  let published;
  const processor = createDeploymentProcessor({
    async claim() { return { record }; }, async assertActive() {},
    async transition(_id, _token, status) { transitions.push(status); },
  }, { async getAccessToken() { return 'fixture-token'; } }, () => ({
    async prepare() { return {}; }, async publish(_context, _id, files) {
      published = files;
      return { owner: 'fixture', repo: repositoryName, repositoryId: '123', commitSha: 'a'.repeat(40),
        repositoryUrl: 'https://github.com/fixture/' + repositoryName, format: 'static' };
    },
    async check() { return { status: 'live', pagesUrl: 'https://fixture.github.io/' + repositoryName + '/' }; },
  }), () => false, read);
  await processor(record.id);
  assert.deepEqual(lookups, [[draft.id, before]]);
  assert.deepEqual(transitions, ['BUILDING', 'PUSHING', 'DEPLOYING', 'LIVE']);
  const output = new Map(published.map(({ path, content }) => [path, content]));
  assert.deepEqual(output.get(pathFor(before)), originalPhoto);
  assert.equal(output.has(pathFor(after)), false);
  assert.ok(output.get('index.html').includes('src="./' + pathFor(before) + '" alt="Original portrait"'));
});

test('static and standalone React output include the selected asset at a project-site relative path', async () => {
  const bytes = await makeImage('green'), assetId = randomUUID();
  for (const layout of ['monochrome', 'kinetic', 'obsidian']) {
    const project = generatorProject();
    project.themeConfig.layout = layout;
    project.sections[0].content.portraitAssetId = assetId;
    const images = new Map([[assetId, bytes]]);
    const staticSite = generateStaticSite(project, images), react = generateReactProject(project, images);
    assert.deepEqual(staticSite.find(({ path }) => path === pathFor(assetId)).content, bytes);
    assert.deepEqual(react.find(({ path }) => path === 'public/' + pathFor(assetId)).content, bytes);
    const json = JSON.parse(react.find(({ path }) => path === 'src/portfolio.json').content);
    const relative = './' + pathFor(assetId);
    assert.equal(json.portraits[assetId], relative);
    assert.ok(react.find(({ path }) => path === 'src/App.jsx').content.includes('renderTemplate(portfolio, portfolio.portraits)'));
    assert.equal(new URL(relative, 'https://example.github.io/project/').pathname, '/project/' + pathFor(assetId));
    assert.ok(staticSite.find(({ path }) => path === 'index.html').content.includes('src="' + relative + '"'));
    assert.throws(() => generateStaticSite(project), { code: 'DEPLOYMENT_PORTRAIT_UNAVAILABLE' });
    project.sections[0].visible = false;
    assert.equal(generateStaticSite(project).some(({ content }) => Buffer.isBuffer(content)), false);
    assert.equal(generateReactProject(project).some(({ content }) => Buffer.isBuffer(content)), false);
  }
});

test('transient portrait storage failures leave the queued snapshot eligible for retry', async () => {
  const snapshot = generatorProject(), id = randomUUID(), transitions = [];
  let releases = 0;
  const record = { projectId: snapshot.id, snapshot, startedAt: new Date(), repositoryName: 'portfolio',
    format: 'static', source: null, user: { githubId: '123' } };
  const run = createDeploymentProcessor({
    async claim() { return { record }; }, async assertActive() {},
    async transition(_id, _token, status, code) { transitions.push([status, code]); },
    async release() { releases++; },
  }, { async getAccessToken() { return 'fixture-token'; } }, () => ({}), () => false, async () => {
    throw new ServiceError(503, 'PORTRAIT_STORAGE_UNAVAILABLE', 'Temporary outage');
  });
  assert.deepEqual(await run(id), { retryAfterMs: 15000 });
  assert.deepEqual(transitions, [['BUILDING', 'BUILDING']]);
  assert.equal(releases, 1);
  record.startedAt = new Date(Date.now() - 121000);
  await assert.rejects(run(id), { message: 'Deployment could not finish' });
  assert.deepEqual(transitions.at(-1), ['FAILED', 'DEPLOYMENT_PORTRAIT_UNAVAILABLE']);
});
