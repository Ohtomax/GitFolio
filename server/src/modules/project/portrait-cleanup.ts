import { Prisma, type PrismaClient } from '@prisma/client';
import { ProjectSchema } from '@gitfolio/shared';
import type { PortraitStorage } from '../../providers/portrait-storage.js';
import { activeStatuses } from '../deployment/deployment.repository.js';

const graceMs = 7 * 24 * 60 * 60 * 1000;
const retryMs = 5 * 60 * 1000;
const batchSize = 25;

export async function sweepUnusedPortraits(database: PrismaClient, storage: Pick<PortraitStorage, 'remove'>,
  isStopping = () => false, now = Date.now) {
  const timestamp = now();
  const candidates = await database.portraitAsset.findMany({
    where: { OR: [
      { status: { in: ['PENDING', 'READY'] }, updatedAt: { lte: new Date(timestamp - graceMs) } },
      { status: 'DELETING', updatedAt: { lte: new Date(timestamp - retryMs) } },
    ] },
    select: { id: true, projectId: true, objectKey: true, status: true, updatedAt: true },
    orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }], take: batchSize,
  });
  let removed = 0;
  let failed = 0;
  for (const asset of candidates) {
    if (isStopping()) break;
    const claimedAt = new Date(now());
    const claim = await database.$transaction(async (transaction) => {
      // The editor updates this same row before saving a reference. Either its save
      // commits first and refreshes updatedAt, or it waits and sees DELETING.
      const locked = await transaction.portraitAsset.updateMany({
        where: { id: asset.id, projectId: asset.projectId, status: asset.status, updatedAt: asset.updatedAt },
        data: { status: 'DELETING', updatedAt: claimedAt },
      });
      if (!locked.count) return false;
      if (!asset.projectId) return true;

      const saved = await transaction.section.findFirst({
        where: { projectId: asset.projectId, content: { path: ['portraitAssetId'], equals: asset.id } },
        select: { id: true },
      });
      // Queuing captures the saved sections under the same project lock as editor
      // writes. A queued snapshot of a replaced photo precedes that replacement.
      const deployments = saved ? [] : await transaction.deployment.findMany({
        where: { projectId: asset.projectId, status: { in: activeStatuses }, snapshot: { not: Prisma.DbNull } },
        select: { snapshot: true },
      });
      const retained = saved || deployments.some(({ snapshot }) => {
        const parsed = ProjectSchema.safeParse(snapshot);
        return parsed.success && parsed.data.sections.some(({ content }) => content.portraitAssetId === asset.id);
      });
      if (!retained) return true;

      await transaction.portraitAsset.update({ where: { id: asset.id }, data: { status: asset.status, updatedAt: claimedAt } });
      return false;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
    if (!claim) continue;
    try {
      // A failed delete leaves the row in DELETING. Retrying an exact-key delete
      // is safe if storage succeeded before the database acknowledgement.
      await storage.remove(asset.objectKey);
      const deleted = await database.portraitAsset.deleteMany({
        where: { id: asset.id, status: 'DELETING', updatedAt: claimedAt },
      });
      removed += deleted.count;
    } catch {
      failed++;
    }
  }
  return { removed, failed };
}
