import assert from 'node:assert/strict';
import test from 'node:test';
import { SectionContentSchema } from '@gitfolio/shared';

const hero = { heading: 'Your name', description: '' };
const portraitAssetId = '90d16bb5-d259-4614-9a12-b7a8edcdd44d';
const portraitUrl = 'https://example.com/photo.jpg';

test('portrait content accepts legacy URLs, initials, and durable asset IDs', () => {
  for (const content of [hero, { ...hero, portraitUrl }, { ...hero, portraitAssetId, portraitUrl: '' }]) {
    assert.deepEqual(SectionContentSchema.parse(content), content);
  }
  assert.equal(SectionContentSchema.safeParse({ ...hero, portraitAssetId, portraitUrl }).success, false);
  assert.equal(SectionContentSchema.safeParse({ ...hero, portraitAssetId: 'blob:temporary' }).success, false);
});
