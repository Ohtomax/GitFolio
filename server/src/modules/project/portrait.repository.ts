import type { PrismaClient } from '@prisma/client';

export function createPortraitRepository(database: PrismaClient) {
  return {
    project(userId: string, projectId: string) {
      return database.project.findUnique({ where: { id_userId: { id: projectId, userId } }, select: { status: true } });
    },
    async reserve(projectId: string, id: string, objectKey: string, metadata: {
      mimeType: string; byteSize: number; width: number; height: number;
    }) {
      await database.portraitAsset.create({ data: { projectId, id, objectKey, ...metadata }, select: { id: true } });
    },
    async markReady(projectId: string, id: string) {
      const result = await database.portraitAsset.updateMany({
        where: { projectId, id, status: 'PENDING' }, data: { status: 'READY' },
      });
      return result.count === 1;
    },
    ready(projectId: string, id: string) {
      return database.portraitAsset.findFirst({ where: { projectId, id, status: 'READY' },
        select: { objectKey: true, mimeType: true, byteSize: true } });
    },
  };
}

export type PortraitRepository = ReturnType<typeof createPortraitRepository>;
