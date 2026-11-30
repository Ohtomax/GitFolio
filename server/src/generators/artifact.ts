import { z } from 'zod';
import { ServiceError } from '../utils/service-error.js';

export const GENERATED_ARTIFACT_MAX_BYTES = 4_000_000;

export const GeneratedFileSchema = z.object({ path: z.string().max(160).regex(/^(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))[A-Za-z0-9._/-]+$/),
  content: z.union([z.string().max(2_000_000), z.instanceof(Buffer).refine((bytes) => bytes.length > 0 && bytes.length <= 2_000_000)]) }).strict();
export type GeneratedFile = z.infer<typeof GeneratedFileSchema>;
export function validateArtifact(files: GeneratedFile[]): GeneratedFile[] {
  if (files.length > 30 || files.reduce((bytes, file) => bytes + Buffer.byteLength(file.content), 0) > GENERATED_ARTIFACT_MAX_BYTES) {
    throw new ServiceError(413, 'DEPLOYMENT_ARTIFACT_TOO_LARGE', 'The generated site is too large. Remove some photos or content before publishing.');
  }
  z.array(GeneratedFileSchema).min(1).parse(files);
  if (new Set(files.map((file) => file.path)).size !== files.length || files.some((file) => file.path.includes('//') || file.path.includes('\\'))) throw new Error('Invalid generated artifact');
  return files;
}
