import sharp from 'sharp';
import { ServiceError } from '../../utils/service-error.js';

export const PORTRAIT_UPLOAD_LIMIT = 5 * 1024 * 1024;
const MAX_INPUT_EDGE = 12000;
const MAX_INPUT_PIXELS = 25_000_000;
const MAX_OUTPUT_EDGE = 1200;
const MAX_OUTPUT_BYTES = 2_000_000;
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

export function portraitTooLarge() {
  return new ServiceError(413, 'PORTRAIT_TOO_LARGE', 'Choose a photo that is 5 MB or smaller.');
}

function imageFormat(bytes: Buffer) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  if (bytes.subarray(0, 8).equals(pngSignature)) return 'png';
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  throw new ServiceError(415, 'PORTRAIT_UNSUPPORTED', 'Choose a JPG, PNG, or WebP photo.');
}

export async function processPortrait(bytes: Buffer) {
  if (bytes.length > PORTRAIT_UPLOAD_LIMIT) throw portraitTooLarge();
  if (!bytes.length) throw new ServiceError(400, 'PORTRAIT_INVALID', 'Choose a photo to upload.');
  const expectedFormat = imageFormat(bytes);

  try {
    const photo = sharp(bytes, { failOn: 'warning', limitInputPixels: MAX_INPUT_PIXELS });
    const info = await photo.metadata();
    if (info.format !== expectedFormat || !info.width || !info.height) throw new Error('Invalid image');
    if (info.width > MAX_INPUT_EDGE || info.height > MAX_INPUT_EDGE || info.width * info.height > MAX_INPUT_PIXELS) {
      throw new ServiceError(413, 'PORTRAIT_DIMENSIONS', 'Choose a photo with smaller pixel dimensions.');
    }
    if ((info.pages ?? 1) > 1) {
      throw new ServiceError(415, 'PORTRAIT_UNSUPPORTED', 'Choose a still JPG, PNG, or WebP photo.');
    }

    // Sharp drops metadata unless explicitly requested, including EXIF and ICC.
    const { data, info: output } = await photo.autoOrient().resize({
      width: MAX_OUTPUT_EDGE, height: MAX_OUTPUT_EDGE, fit: 'inside', withoutEnlargement: true,
    }).webp({ quality: 82 }).toBuffer({ resolveWithObject: true });
    if (data.length > MAX_OUTPUT_BYTES) {
      throw new ServiceError(413, 'PORTRAIT_TOO_LARGE', 'Choose a smaller photo.');
    }
    return { bytes: data, mimeType: 'image/webp' as const, width: output.width, height: output.height, byteSize: data.length };
  } catch (error) {
    if (error instanceof ServiceError) throw error;
    if (error instanceof Error && error.message.includes('pixel limit')) {
      throw new ServiceError(413, 'PORTRAIT_DIMENSIONS', 'Choose a photo with smaller pixel dimensions.');
    }
    throw new ServiceError(400, 'PORTRAIT_INVALID', 'This photo could not be read. Choose a different file.');
  }
}
