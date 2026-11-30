import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { A, B, D, fixture } from './helpers/github-deployment.mjs';

test('GitHub provider creates a public owned repository, commits a tree without force, and verifies the exact build', async () => {
  const f = fixture();
  const context = await f.provider.prepare('123', 'portfolio', f.projectId);
  const source = await f.provider.publish(context, f.deploymentId, [{ path: 'index.html', content: '<h1>Portfolio</h1>' }], 'static');
  assert.equal(source.commitSha, D); assert.ok(f.state.checks > 0);
  const tree = f.calls.find(call => call.route.endsWith('/git/trees') && call.route.startsWith('POST')).input;
  assert.equal(tree.base_tree, B); assert.ok(!tree.tree.some(file => file.path === 'README.md' && file.sha === null));
  assert.equal((await f.provider.check(source)).status, 'pending');
  f.state.status = 'built'; assert.equal((await f.provider.check(source)).pagesUrl, 'https://fixture-user.github.io/portfolio/');
  const resumed = await f.provider.prepare('123', 'portfolio', f.projectId);
  await f.provider.publish(resumed, f.deploymentId, [{ path: 'index.html', content: '<h1>Portfolio</h1>' }], 'static');
  assert.equal(f.calls.filter(call => call.route === 'POST /repos/{owner}/{repo}/git/commits').length, 1);
});
test('unmanaged, foreign-account, private, and other-project repositories are rejected before writes', async () => {
  for (const mode of ['unmanaged', 'private', 'other-project', 'wrong-account']) {
    const f = fixture();
    await f.provider.prepare('123', 'portfolio', f.projectId);
    f.calls.length = 0;
    if (mode === 'wrong-account') f.user.id = 999;
    else if (mode === 'private') f.state.repo.private = true;
    else if (mode === 'other-project') f.state.marker = { version: 1, projectId: randomUUID(), deploymentId: randomUUID(), format: 'static', files: [] };
    else f.state.repo.description = 'An unrelated project';
    await assert.rejects(f.provider.prepare('123', 'portfolio', f.projectId), { code: mode === 'wrong-account' ? 'GITHUB_ACCOUNT_MISMATCH' : 'GITHUB_REPO_CONFLICT' });
    assert.equal(f.calls.filter(call => !call.route.startsWith('GET ')).length, 0);
  }
});
test('a ref conflict preserves the branch and does not change Pages settings or expose provider errors', async () => {
  const f = fixture(), context = await f.provider.prepare('123', 'portfolio', f.projectId);
  f.state.failRef = true;
  await assert.rejects(f.provider.publish(context, f.deploymentId, [{ path: 'index.html', content: 'New' }], 'static'), error => error.code === 'GITHUB_WRITE_CONFLICT' && !error.message.includes('private-provider'));
  assert.equal(f.state.head, A); assert.equal(f.state.pages, null);
});
test('React publishing waits for the matching dispatched workflow and successful Pages deployment', async () => {
  const f = fixture(), context = await f.provider.prepare('123', 'portfolio', f.projectId);
  const source = await f.provider.publish(context, f.deploymentId, [{ path: 'index.html', content: 'React' }], 'react');
  assert.equal((await f.provider.check(source)).status, 'pending');
  assert.ok(f.calls.some(call => call.route.endsWith('/dispatches')));
  f.state.builds = [{ id: 1, head_sha: D, status: 'completed', conclusion: 'failure', html_url: 'https://github.com/fixture-user/portfolio/actions/runs/1' }];
  assert.equal((await f.provider.check(source)).status, 'failed');
  f.state.builds[0].conclusion = 'success'; assert.equal((await f.provider.check(source)).status, 'live');
  f.state.head = A; await assert.rejects(f.provider.check(source), { code: 'GITHUB_REPO_CONFLICT' });
});

test('binary publish, replacement, and removal update the project site and preserve unrelated repository files', async () => {
  for (const format of ['static', 'react']) {
    const f = fixture();
    const html = (content) => ({ path: 'index.html', content });
    const relativePath = (id) => 'assets/gitfolio-portraits/' + id + '.webp';
    const sourcePath = (id) => (format === 'react' ? 'public/' : '') + relativePath(id);
    const first = randomUUID(), next = randomUUID(), sibling = randomUUID();
    const bytes = Buffer.from([255, 0, 128, 20]);
    const newer = Buffer.from([0, 137, 255, 17]);
    const prepare = () => f.provider.prepare('123', 'portfolio', f.projectId);
    const initial = await prepare();
    const fileSet = (id, data) => [html('<img src="./' + relativePath(id) + '">'), { path: sourcePath(id), content: data }];
    await assert.rejects(f.provider.publish(initial, f.deploymentId,
      [{ path: 'README.md', content: bytes }], format), { code: 'GITHUB_REPO_CONFLICT' });
    const firstSource = await f.provider.publish(initial, f.deploymentId, fileSet(first, bytes), format);
    assert.deepEqual(f.state.files.get(sourcePath(first)), bytes);
    if (format === 'react') f.state.builds = [{ id: 1, head_sha: firstSource.commitSha, status: 'completed',
      conclusion: 'success', html_url: 'https://github.com/fixture-user/portfolio/actions/runs/1' }];
    else f.state.status = 'built';
    const { pagesUrl } = await f.provider.check(firstSource);
    assert.equal(new URL('./' + relativePath(first), pagesUrl).pathname, '/portfolio/' + relativePath(first));

    // Unrelated files include one sharing the portrait directory but absent from the manifest.
    f.state.files.set('unrelated.txt', 'Keep this file');
    f.state.files.set(sourcePath(sibling), Buffer.from([42]));
    const nextDeployment = randomUUID();
    const nextSource = await f.provider.publish(await prepare(), nextDeployment, fileSet(next, newer), format);
    if (format === 'react') f.state.builds[0].head_sha = nextSource.commitSha;
    assert.equal((await f.provider.check(nextSource)).pagesUrl, pagesUrl);
    assert.equal(f.state.files.has(sourcePath(first)), false);
    assert.deepEqual(f.state.files.get(sourcePath(next)), newer);
    const blobWrites = f.state.blobs.size;
    await f.provider.publish(await prepare(), nextDeployment, fileSet(next, newer), format);
    assert.equal(f.state.blobs.size, blobWrites);
    await f.provider.publish(await prepare(), randomUUID(), [html('<span>MP</span>')], format);
    assert.equal(f.state.files.has(sourcePath(next)), false);
    assert.equal(f.state.files.get('unrelated.txt'), 'Keep this file');
    assert.deepEqual(f.state.files.get(sourcePath(sibling)), Buffer.from([42]));
    assert.equal(f.state.files.get('README.md'), 'A repository README');
    assert.equal(f.state.files.get('index.html'), '<span>MP</span>');
  }
});
