import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { before, after, test } from 'node:test';
import { projectFixtureData, projectsFixture } from './helpers/projects.mjs';

const { chromium } = await import(process.env.GITFOLIO_PLAYWRIGHT_MODULE ?? 'playwright');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/rKsAAAAASUVORK5CYII=', 'base64');
const file = { name: 'portrait.png', mimeType: 'image/png', buffer: png };
let browser;
before(async () => { browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined }); });
after(async () => { await browser?.close(); });

function receipt(route, assetId) {
  return route.fulfill({ status: 201, json: { success: true, data: { assetId, width: 1, height: 1 } } });
}

async function portraitFixture(t, layout, options = {}) {
  const project = projectFixtureData('Portrait workspace');
  project.themeConfig.layout = layout;
  const f = await projectsFixture(t, browser, { projects: [project], ...options });
  await f.page.route('**/api/health/features', (route) => route.fulfill({ json: { success: true, data: { portraitUploads: true } } }));
  await f.page.route('**/portrait-assets/*', (route) => route.fulfill({ contentType: 'image/png', body: png }));
  await f.goto('/projects/' + project.id + '/edit');
  const fields = f.page.getByRole('group', { name: 'Profile portrait' });
  return { ...f, project, fields, input: fields.locator('input[type="file"]') };
}

test('portrait controls work by keyboard on mobile and a late upload cannot overwrite a newer photo', async (t) => {
  const f = await portraitFixture(t, 'kinetic', { viewport: { width: 375, height: 900 } });
  const earlier = randomUUID(), later = randomUUID();
  let count = 0, release;
  const blocked = new Promise((resolve) => { release = resolve; });
  t.after(release);
  await f.page.route('**/portrait-assets', async (route) => {
    if (++count === 1) {
      await blocked;
      await receipt(route, earlier).catch(() => {});
    } else await receipt(route, later);
  });
  const upload = f.fields.getByRole('button', { name: 'Upload photo', exact: true });
  await upload.focus();
  const chooser = f.page.waitForEvent('filechooser');
  await upload.press('Enter');
  await (await chooser).setFiles(file);
  await f.fields.getByText('Uploading photo…', { exact: true }).waitFor();
  await f.input.setInputFiles({ ...file, name: 'newer.png' });
  await f.fields.getByRole('button', { name: 'Replace', exact: true }).waitFor();
  release();
  await f.page.getByText('All changes saved', { exact: true }).waitFor();
  assert.equal(f.state.editorSaves, 1);
  assert.equal(f.project.sections[0].content.portraitAssetId, later);
  assert.match(await f.fields.locator('img').getAttribute('src'), new RegExp(later + '$'));
  assert.ok(await f.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

  await f.page.unroute('**/portrait-assets');
  await f.page.route('**/portrait-assets', (route) => route.fulfill({ status: 415,
    json: { success: false, error: { code: 'PORTRAIT_UNSUPPORTED', message: 'Invalid photo' } } }));
  await f.input.setInputFiles(file);
  await f.fields.getByRole('alert').getByText('Choose a still JPG, PNG, or WebP photo.').waitFor();
  assert.equal(f.project.sections[0].content.portraitAssetId, later);
  await f.fields.getByRole('button', { name: 'Remove', exact: true }).press('Enter');
  await upload.waitFor();
  assert.equal(await upload.evaluate((button) => document.activeElement === button), true);
  await f.page.getByText('All changes saved', { exact: true }).waitFor();
  assert.equal(f.project.sections[0].content.portraitAssetId, undefined);
});

for (const [layout, frame] of [['monochrome', '.pf-monochrome-portrait'], ['kinetic', '.pf-kinetic-avatar'], ['obsidian', '.pf-obsidian-portrait']]) {
  test(layout + ' renders uploaded and legacy portraits on desktop and mobile, and restores initials', async (t) => {
    const f = await portraitFixture(t, layout);
    const assetId = randomUUID(), alt = 'A profile photo';
    const external = 'https://example.com/portrait.png';
    await f.page.route(external, (route) => route.fulfill({ contentType: 'image/png', body: png }));
    await f.page.route('**/portrait-assets', (route) => receipt(route, assetId));
    await f.input.setInputFiles(file);
    const altField = f.fields.getByLabel('Portrait description');
    await altField.fill(alt);
    const preview = f.page.getByRole('region', { name: 'Portfolio preview' });
    const portrait = preview.getByRole('img', { name: alt, exact: true });
    await portrait.waitFor();
    await portrait.evaluate((img) => img.decode());
    assert.ok((await portrait.boundingBox()).width > 0);
    assert.equal(await portrait.getAttribute('src'), '/api/projects/' + f.project.id + '/portrait-assets/' + assetId);
    await f.page.getByRole('button', { name: 'Preview', exact: true }).click();
    await f.page.getByRole('button', { name: 'mobile preview width', exact: true }).click();
    assert.ok((await f.page.getByTestId('preview-viewport').boundingBox()).width <= 375);
    assert.ok((await portrait.boundingBox()).width > 0);
    await f.page.getByText('All changes saved', { exact: true }).waitFor();
    await f.page.reload();
    await portrait.evaluate((img) => img.decode());
    await f.fields.getByLabel('Portrait image URL').fill(external);
    await f.page.waitForFunction(({ frame, external }) => document.querySelector(frame + ' img')?.getAttribute('src') === external, { frame, external });
    assert.equal(await portrait.getAttribute('src'), external);
    await f.page.getByText('All changes saved', { exact: true }).waitFor();
    assert.equal(f.project.sections[0].content.portraitAssetId, undefined);
    await f.fields.getByRole('button', { name: 'Remove', exact: true }).click();
    await portrait.waitFor({ state: 'detached' });
    assert.equal((await preview.locator(frame).textContent()).trim(), 'Yn');
    await f.page.getByText('All changes saved', { exact: true }).waitFor();
    assert.equal(f.project.sections[0].content.portraitUrl, undefined);
  });
}

test('leaving a project during upload leaves both editor documents unchanged', async (t) => {
  const project = projectFixtureData('First portfolio');
  const next = projectFixtureData('Second portfolio');
  project.themeConfig.layout = next.themeConfig.layout = 'kinetic';
  const f = await projectsFixture(t, browser, { projects: [project, next] });
  await f.page.route('**/api/health/features', (route) => route.fulfill({ json: { success: true, data: { portraitUploads: true } } }));
  let release;
  const blocked = new Promise((resolve) => { release = resolve; });
  t.after(release);
  await f.page.route('**/portrait-assets', async (route) => {
    await blocked;
    await receipt(route, randomUUID()).catch(() => {});
  });
  await f.goto('/dashboard');
  await f.page.getByRole('link', { name: 'Edit First portfolio', exact: true }).click();
  const upload = f.page.getByRole('button', { name: 'Upload photo', exact: true });
  const chooser = f.page.waitForEvent('filechooser');
  await upload.click();
  await (await chooser).setFiles(file);
  await f.page.getByText('Uploading photo…', { exact: true }).waitFor();
  await f.page.getByRole('link', { name: 'All projects', exact: true }).click();
  release();
  await f.page.getByRole('link', { name: 'Edit Second portfolio', exact: true }).click();
  await upload.waitFor();
  await f.page.getByText('All changes saved', { exact: true }).waitFor();
  await f.page.getByRole('link', { name: 'All projects', exact: true }).click();
  await f.page.getByRole('link', { name: 'Edit First portfolio', exact: true }).click();
  await upload.waitFor();
  assert.equal(f.state.editorSaves, 0);
  assert.equal(project.sections[0].content.portraitAssetId, undefined);
  assert.equal(next.sections[0].content.portraitAssetId, undefined);
});
