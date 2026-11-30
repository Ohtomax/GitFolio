import { IdParamsSchema } from '@gitfolio/shared';
import { z } from 'zod';
import { apiFetch } from './api.ts';

const receipt = z.object({ assetId: z.string().uuid(), width: z.number().int().positive(), height: z.number().int().positive() });

export function portraitPreviewPath(projectId: string, assetId: string) {
  return uploadPath(projectId) + '/' + z.string().uuid().parse(assetId);
}

function uploadPath(projectId: string) {
  return '/api/projects/' + IdParamsSchema.parse({ id: projectId }).id + '/portrait-assets';
}

export const portraitService = {
  availability(signal?: AbortSignal) {
    return apiFetch('/api/health/features', z.object({ portraitUploads: z.boolean() }), { signal });
  },
  upload(projectId: string, photo: File, signal: AbortSignal) {
    return apiFetch(uploadPath(projectId), receipt, {
      method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: photo, signal: AbortSignal.any([signal, AbortSignal.timeout(45000)]),
    });
  },
};
