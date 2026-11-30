import express, { type RequestHandler, type Router } from 'express';
import { IdParamsSchema } from '@gitfolio/shared';
import { z } from 'zod';
import { ServiceError } from '../../utils/service-error.js';
import { PORTRAIT_UPLOAD_LIMIT, portraitTooLarge } from './portrait-image.js';
import { owner } from './project.controller.js';
import type { PortraitService } from './portrait.service.js';

const params = IdParamsSchema.extend({ assetId: z.string().uuid() });
const body = express.raw({ type: 'application/octet-stream', limit: PORTRAIT_UPLOAD_LIMIT, inflate: false });

export function addPortraitRoutes(router: Router, service: PortraitService) {
  let activeUploads = 0;
  const authorizeUpload: RequestHandler = (request, _response, next) => {
    try {
      const { id } = IdParamsSchema.parse(request.params);
      service.authorizeUpload(owner(request), id).then(() => next(), next);
    } catch (error) { next(error); }
  };

  router.post('/:id/portrait-assets', authorizeUpload, (request, response, next) => {
    if (!request.is('application/octet-stream')) {
      next(new ServiceError(415, 'PORTRAIT_UNSUPPORTED', 'Choose a JPG, PNG, or WebP photo.'));
      return;
    }
    if (activeUploads >= 2) {
      next(new ServiceError(429, 'PORTRAIT_BUSY', 'Photo uploads are busy. Try again shortly.'));
      return;
    }
    activeUploads++;
    body(request, response, (error?: unknown) => {
      if (error) {
        activeUploads--;
        if (typeof error === 'object' && 'type' in error && error.type === 'entity.too.large') {
          next(portraitTooLarge()); return;
        }
        next(new ServiceError(400, 'PORTRAIT_INVALID', 'This photo could not be read. Choose a different file.'));
        return;
      }
      const bytes = Buffer.isBuffer(request.body) ? request.body : Buffer.alloc(0);
      service.upload(request.params.id, bytes).then((data) => response.status(201).json({ success: true, data }))
        .catch(next).finally(() => { activeUploads--; });
    });
  });

  router.get('/:id/portrait-assets/:assetId', (request, response, next) => {
    try {
      const { id, assetId } = params.parse(request.params);
      service.preview(owner(request), id, assetId).then(({ bytes, mimeType }) => {
        response.setHeader('Cache-Control', 'private, no-store');
        response.setHeader('Content-Type', mimeType);
        response.setHeader('Content-Length', bytes.length);
        response.end(request.method === 'HEAD' ? undefined : bytes);
      }).catch(next);
    } catch (error) { next(error); }
  });
}
