import assert from 'node:assert/strict';
import test from 'node:test';
import sharp from 'sharp';
import { PORTRAIT_UPLOAD_LIMIT, processPortrait } from '../dist/modules/project/portrait-image.js';

const image = (width, height) => sharp({ create: { width, height, channels: 3, background: 'blue' } });

test('accepts actual JPG, PNG, and WebP bytes and does not upscale', async () => {
  for (const format of ['jpeg', 'png', 'webp']) {
    const result = await processPortrait(await image(15, 20).toFormat(format).toBuffer());
    assert.equal(result.mimeType, 'image/webp');
    assert.equal(result.byteSize, result.bytes.length);
    const metadata = await sharp(result.bytes).metadata();
    assert.deepEqual([metadata.format, metadata.width, metadata.height], ['webp', 15, 20]);
  }
});

test('applies orientation, bounds the longest edge, and strips metadata', async () => {
  const input = await image(1600, 800).jpeg().withMetadata({ orientation: 6 }).toBuffer();
  const result = await processPortrait(input);
  const metadata = await sharp(result.bytes).metadata();
  assert.deepEqual([result.width, result.height], [600, 1200]);
  assert.equal(metadata.exif, undefined);
  assert.equal(metadata.icc, undefined);
  assert.equal(metadata.orientation, undefined);
});

test('rejects unsupported, truncated, oversized, and excessive-dimension inputs', async () => {
  const jpg = await image(50, 50).jpeg().toBuffer();
  await assert.rejects(processPortrait(jpg.subarray(0, 20)), { code: 'PORTRAIT_INVALID' });
  await assert.rejects(processPortrait(Buffer.from('<svg/>')), { code: 'PORTRAIT_UNSUPPORTED' });
  await assert.rejects(processPortrait(Buffer.alloc(PORTRAIT_UPLOAD_LIMIT + 1)), { code: 'PORTRAIT_TOO_LARGE' });
  const immense = await image(6000, 5000).jpeg().toBuffer();
  assert.ok(immense.length < PORTRAIT_UPLOAD_LIMIT);
  await assert.rejects(processPortrait(immense), { code: 'PORTRAIT_DIMENSIONS' });
});
