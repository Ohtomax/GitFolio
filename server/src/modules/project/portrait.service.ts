import { randomUUID } from 'node:crypto';
import { portraitObjectKey, type PortraitStorage } from '../../providers/portrait-storage.js';
import { ServiceError } from '../../utils/service-error.js';
import { processPortrait } from './portrait-image.js';
import type { PortraitRepository } from './portrait.repository.js';

export function createPortraitService(repository: PortraitRepository, storage: PortraitStorage | null) {
  async function checkProject(userId: string, projectId: string, editing = false) {
    const project = await repository.project(userId, projectId);
    if (!project) throw new ServiceError(404, 'PROJECT_NOT_FOUND', 'This project could not be found.');
    if (editing && project.status === 'ARCHIVED') {
      throw new ServiceError(409, 'PROJECT_ARCHIVED', 'Restore this project before editing it.');
    }
  }

  function requireStorage() {
    if (!storage) throw new ServiceError(503, 'PORTRAIT_UPLOADS_DISABLED', 'Profile photo uploads are unavailable. You can still use an image URL.');
    return storage;
  }

  return {
    async authorizeUpload(userId: string, projectId: string) {
      await checkProject(userId, projectId, true);
      requireStorage();
    },
    async upload(projectId: string, input: Buffer) {
      const provider = requireStorage();
      const { bytes, ...metadata } = await processPortrait(input);
      const assetId = randomUUID();
      const key = portraitObjectKey(projectId, assetId);
      // Reserve a durable row before touching storage so interrupted uploads can be reclaimed.
      await repository.reserve(projectId, assetId, key, metadata);
      await provider.put(key, bytes);
      if (!await repository.markReady(projectId, assetId)) {
        throw new ServiceError(409, 'PROJECT_CONFLICT', 'The project changed during upload. Refresh and try again.');
      }
      return { assetId, width: metadata.width, height: metadata.height };
    },
    async preview(userId: string, projectId: string, assetId: string) {
      await checkProject(userId, projectId);
      const asset = await repository.ready(projectId, assetId);
      if (!asset) throw new ServiceError(404, 'PORTRAIT_NOT_FOUND', 'This profile photo could not be found.');
      const bytes = await requireStorage().read(asset.objectKey, asset.byteSize);
      return { bytes, mimeType: asset.mimeType };
    },
  };
}

export type PortraitService = ReturnType<typeof createPortraitService>;
