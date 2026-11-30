import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import test from 'node:test';
import sharp from 'sharp';
import { PrismaClient } from '@prisma/client';
import { createDeploymentWorkerRepository } from '../dist/modules/deployment/deployment-worker.repository.js';
import { createDeploymentProcessor } from '../dist/modules/deployment/deployment.processor.js';
import { readSnapshotPortraits } from '../dist/modules/deployment/deployment-portraits.js';
import { createDeploymentRepository } from '../dist/modules/deployment/deployment.repository.js';
import { createDeploymentRouter } from '../dist/modules/deployment/deployment.route.js';
import { createDeploymentService } from '../dist/modules/deployment/deployment.service.js';
import { createPortraitRepository } from '../dist/modules/project/portrait.repository.js';
import { createPortraitService } from '../dist/modules/project/portrait.service.js';
import { createProjectRepository } from '../dist/modules/project/project.repository.js';
import { createProjectRouter } from '../dist/modules/project/project.route.js';
import { createProjectService } from '../dist/modules/project/project.service.js';
import { createTemplateRepository } from '../dist/modules/template/template.repository.js';
import { seedTemplates, templateSeedData } from '../dist/modules/template/template.seed.js';
import { createGitHubDeploymentProvider } from '../dist/providers/github-deploy.js';
import { createPortraitStorage } from '../dist/providers/portrait-storage.js';
import { featureFixture } from './helpers/features.mjs';
import { fixture as githubFixture } from './helpers/github-deployment.mjs';

const url = process.env.GITFOLIO_TEST_PORTRAIT_DATABASE_URL;

test('upload, private preview, revision save, reload, publish, replace, and remove through the real API and worker', {
  skip: url ? false : 'Set GITFOLIO_TEST_PORTRAIT_DATABASE_URL to a migrated disposable database',
}, async (t) => {
  assert.match(new URL(url).pathname.slice(1), /^gitfolio_phase1_test_portrait[a-z0-9_]*$/);
  const db = new PrismaClient({ datasources: { db: { url } } });
  const assets = [], objects = new Map(), github = githubFixture();
  const storage = createPortraitStorage({ origin: 'https://storage.example', bucket: 'private', serviceRoleKey: 'fixture-storage-key' },
    async (address, options) => {
      assert.equal(options.headers.get('authorization'), 'Bearer fixture-storage-key');
      const path = new URL(address).pathname;
      if (options.method === 'POST') {
        const key = path.split('/private/')[1];
        assert.equal(options.headers.get('x-upsert'), 'false');
        assert.equal(objects.has(key), false);
        objects.set(key, Buffer.from(options.body));
        return new Response(null, { status: 201 });
      }
      assert.ok(path.startsWith('/storage/v1/object/authenticated/private/'));
      const bytes = objects.get(path.split('/private/')[1]);
      return bytes ? new Response(bytes) : new Response(null, { status: 404 });
    });
  const portraits = createPortraitRepository(db);
  const projects = createProjectService(createProjectRepository(db), createTemplateRepository(db));
  const enqueued = [];
  const deployments = createDeploymentService(createDeploymentRepository(db), {
    async enqueue(id) { enqueued.push(id); },
  });
  const f = await featureFixture(t, (guard) => ({
    projectRouter: createProjectRouter(projects, guard, createPortraitService(portraits, storage)),
    deploymentRouter: createDeploymentRouter(deployments, guard),
  }));
  const processDeployment = createDeploymentProcessor(createDeploymentWorkerRepository(db), { async getAccessToken() { return 'fixture-github-token'; } },
    (token, active) => createGitHubDeploymentProvider(token, github.request, active), () => false,
    (snapshot) => readSnapshotPortraits(snapshot, portraits, storage));
  const site = createServer((request, response) => {
    if (!request.url.startsWith('/portfolio/')) { response.writeHead(404).end(); return; }
    const path = request.url.slice('/portfolio/'.length) || 'index.html';
    const body = github.state.files.get(path);
    if (body === undefined) { response.writeHead(404).end(); return; }
    response.setHeader('Content-Type', path.endsWith('.webp') ? 'image/webp' : 'text/html');
    response.end(body);
  }).listen(0, '127.0.0.1');
  t.after(() => { site.closeAllConnections(); site.close(); });
  await once(site, 'listening');
  const siteUrl = 'http://127.0.0.1:' + site.address().port + '/portfolio/';
  const pathFor = (id) => 'assets/gitfolio-portraits/' + id + '.webp';
  const getData = async (path, init, expected = 200) => {
    const response = await f.request(path, init);
    const body = await response.json();
    assert.equal(response.status, expected, JSON.stringify(body.error));
    return body.data;
  };

  try {
    await seedTemplates(db);
    await db.user.create({ data: { id: f.ownerId, githubId: String(github.user.id), login: github.user.login,
      encryptedAccessToken: 'fixture', githubScopes: 'repo' } });
    const template = templateSeedData.find(({ defaultConfig }) => defaultConfig.theme.layout === 'monochrome');
    const project = await getData('/projects', { method: 'POST', body: JSON.stringify({
      name: 'Photo portfolio', slug: 'photo-portfolio', templateId: template.id, repoName: 'portfolio',
    }) }, 201);
    const route = '/projects/' + project.id;
    const hero = (draft) => draft.sections.find(({ type }) => type === 'hero');
    const reload = () => getData(route);
    async function upload(background) {
      const input = await sharp({ create: { width: 1800, height: 900, channels: 3, background } }).jpeg().toBuffer();
      const receipt = await getData(route + '/portrait-assets', {
        method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: input,
      }, 201);
      assets.push(receipt.assetId);
      const preview = await f.request(route + '/portrait-assets/' + receipt.assetId);
      assert.equal(preview.status, 200);
      assert.equal(preview.headers.get('content-type'), 'image/webp');
      assert.equal(preview.headers.get('cache-control'), 'private, no-store');
      const bytes = Buffer.from(await preview.arrayBuffer());
      assert.deepEqual([receipt.width, receipt.height], [1200, 600]);
      return { id: receipt.assetId, bytes };
    }
    const savePhoto = (draft, photo, alt) => getData(route + '/editor', { method: 'PATCH', body: JSON.stringify({
      baseRevision: draft.editorRevision, themeConfig: draft.themeConfig,
      sections: draft.sections.map(({ sortOrder: _order, ...section }) => {
        if (section.type !== 'hero') return section;
        const { portraitAssetId: _asset, portraitUrl: _url, ...content } = section.content;
        return { ...section, content: { ...content, portraitAlt: alt, ...(photo ? { portraitAssetId: photo.id } : {}) } };
      }),
    }) });
    const queue = (draft) => getData(route + '/deploy', { method: 'POST', body: JSON.stringify({ requestId: randomUUID(),
      editorRevision: draft.editorRevision, repositoryName: 'portfolio', format: 'static',
    }) }, 202);
    async function publish(deployment) {
      assert.equal(enqueued.at(-1), deployment.id);
      github.state.status = 'built';
      await processDeployment(deployment.id);
      const published = await getData('/deployments/' + deployment.id + '/status');
      assert.equal(published.status, 'LIVE');
      assert.equal(published.pagesUrl, 'https://fixture-user.github.io/portfolio/');
      return (await fetch(siteUrl)).text();
    }
    async function checkPhoto(html, portrait, alt) {
      assert.ok(html.includes('src="./' + pathFor(portrait.id) + '" alt="' + alt + '"'));
      const photo = await fetch(new URL('./' + pathFor(portrait.id), siteUrl));
      assert.equal(photo.status, 200);
      assert.deepEqual(Buffer.from(await photo.arrayBuffer()), portrait.bytes);
    }

    const original = await upload('blue');
    const originalSaved = await savePhoto(project, original, 'Blue portrait');
    assert.equal(hero(await reload()).content.portraitAssetId, original.id);
    const originalDeploy = await queue(originalSaved);

    const replacement = await upload('red');
    const replacementSaved = await savePhoto(originalSaved, replacement, 'Red portrait');
    assert.equal(hero(await reload()).content.portraitAssetId, replacement.id);
    await checkPhoto(await publish(originalDeploy), original, 'Blue portrait');
    assert.equal((await fetch(siteUrl + pathFor(replacement.id))).status, 404);

    github.state.files.set('unrelated.txt', 'Keep');
    await checkPhoto(await publish(await queue(replacementSaved)), replacement, 'Red portrait');
    assert.equal((await fetch(siteUrl + pathFor(original.id))).status, 404);
    const removed = await savePhoto(replacementSaved, null, '');
    assert.equal(hero(await reload()).content.portraitAssetId, undefined);
    const initials = await publish(await queue(removed));
    assert.match(initials, /pf-monochrome-initials/);
    assert.equal((await fetch(siteUrl + pathFor(replacement.id))).status, 404);
    assert.equal(github.state.files.get('unrelated.txt'), 'Keep');
  } finally {
    await db.portraitAsset.deleteMany({ where: { id: { in: assets } } });
    await db.user.deleteMany({ where: { id: f.ownerId } });
    await db.$disconnect();
  }
});
