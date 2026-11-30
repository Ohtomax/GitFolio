CREATE TYPE "PortraitAssetStatus" AS ENUM ('PENDING', 'READY', 'DELETING');

CREATE TABLE "PortraitAsset" (
    "id" UUID NOT NULL,
    "projectId" UUID,
    "objectKey" TEXT NOT NULL,
    "mimeType" VARCHAR(32) NOT NULL,
    "byteSize" INTEGER NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "status" "PortraitAssetStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "PortraitAsset_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PortraitAsset_objectKey_key" ON "PortraitAsset"("objectKey");
CREATE INDEX "PortraitAsset_projectId_status_idx" ON "PortraitAsset"("projectId", "status");
CREATE INDEX "PortraitAsset_updatedAt_id_idx" ON "PortraitAsset"("updatedAt", "id");
ALTER TABLE "PortraitAsset" ADD CONSTRAINT "PortraitAsset_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;
