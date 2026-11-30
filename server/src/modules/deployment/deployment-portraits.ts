import type { Project } from '@gitfolio/shared';
import { GENERATED_ARTIFACT_MAX_BYTES } from '../../generators/artifact.js';
import { snapshotPortraitIds, unavailablePortrait } from '../../generators/portrait-artifact.js';
import type { PortraitStorage } from '../../providers/portrait-storage.js';
import type { PortraitRepository } from '../project/portrait.repository.js';
import { ServiceError } from '../../utils/service-error.js';

export async function readSnapshotPortraits(project: Project, repository?: Pick<PortraitRepository, 'ready'>, storage?: PortraitStorage | null) {
  const images = new Map<string, Buffer>();
  let total = 0;
  for (const id of snapshotPortraitIds(project)) {
    if (!repository || !storage) throw unavailablePortrait();
    const asset = await repository.ready(project.id, id);
    if (!asset || asset.mimeType !== 'image/webp') throw unavailablePortrait();
    total += asset.byteSize;
    if (total > GENERATED_ARTIFACT_MAX_BYTES) {
      throw new ServiceError(413, 'DEPLOYMENT_ARTIFACT_TOO_LARGE', 'Remove some photos before publishing this portfolio.');
    }
    try { images.set(id, await storage.read(asset.objectKey, asset.byteSize)); }
    catch { throw unavailablePortrait(); }
  }
  return images;
}
