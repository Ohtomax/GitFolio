import { z } from 'zod';
import type { getPortraitStorageConfiguration } from '../config/portrait-storage.js';
import { ServiceError } from '../utils/service-error.js';

type Configuration = NonNullable<ReturnType<typeof getPortraitStorageConfiguration>>;
const uuid = z.string().uuid();

export function portraitObjectKey(projectId: string, assetId: string) {
  return ['projects', uuid.parse(projectId), 'portraits', uuid.parse(assetId) + '.webp'].join('/');
}

export interface PortraitStorage {
  put(key: string, bytes: Buffer): Promise<void>;
  read(key: string, byteSize: number): Promise<Buffer>;
  remove(key: string): Promise<void>;
}

export function createPortraitStorage(config: Configuration, request = fetch): PortraitStorage {
  const root = config.origin + '/storage/v1/object/';
  const bucket = encodeURIComponent(config.bucket);
  const keyPath = (key: string) => key.split('/').map(encodeURIComponent).join('/');
  const unavailable = () => new ServiceError(503, 'PORTRAIT_STORAGE_UNAVAILABLE', 'Photo storage is temporarily unavailable. Try again.');
  async function access(path: string, init?: RequestInit) {
    try {
      const headers = new Headers(init?.headers);
      headers.set('Authorization', 'Bearer ' + config.serviceRoleKey);
      headers.set('apikey', config.serviceRoleKey);
      const response = await request(root + path, {
        ...init, headers, redirect: 'error', signal: AbortSignal.timeout(15000),
      });
      if (response.ok) return response;
      await response.body?.cancel();
    } catch {
      // Provider errors can contain credentials, object paths, or internal details.
    }
    throw unavailable();
  }

  return {
    async put(key, bytes) {
      const response = await access(bucket + '/' + keyPath(key), {
        method: 'POST', headers: { 'Content-Type': 'image/webp', 'x-upsert': 'false' },
        body: new Uint8Array(bytes),
      });
      await response.body?.cancel().catch(() => {});
    },
    async read(key, byteSize) {
      const response = await access('authenticated/' + bucket + '/' + keyPath(key));
      const reader = response.body?.getReader();
      if (!reader) throw unavailable();
      try {
        const bytes = Buffer.alloc(byteSize);
        let offset = 0;
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          if (offset + value.length > bytes.length) throw unavailable();
          bytes.set(value, offset);
          offset += value.length;
        }
        if (offset !== bytes.length) throw unavailable();
        return bytes;
      } catch {
        await reader.cancel().catch(() => {});
        throw unavailable();
      } finally {
        reader.releaseLock();
      }
    },
    async remove(key) {
      const response = await access(bucket, {
        method: 'DELETE', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prefixes: [key] }),
      });
      await response.body?.cancel().catch(() => {});
    },
  };
}
