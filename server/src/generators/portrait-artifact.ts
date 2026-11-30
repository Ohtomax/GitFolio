import { supportsUploadedPortraits, type PortfolioPortraitSources, type Project } from '@gitfolio/shared';
import { ServiceError } from '../utils/service-error.js';
import type { GeneratedFile } from './artifact.js';

export type PortraitImages = ReadonlyMap<string, Buffer>;
export const portraitArtifactPath = /^(?:public\/)?assets\/gitfolio-portraits\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.webp$/;

export function snapshotPortraitIds(project: Project) {
  if (!supportsUploadedPortraits(project.themeConfig.layout)) return [];
  return [...new Set(project.sections.flatMap(({ type, visible, content }) =>
    type === 'hero' && visible && content.portraitAssetId ? [content.portraitAssetId] : []))];
}

export function unavailablePortrait() {
  return new ServiceError(503, 'DEPLOYMENT_PORTRAIT_UNAVAILABLE', 'The saved profile photo could not be loaded. Try publishing again.');
}

export function generatePortraitAssets(project: Project, images: PortraitImages, format: 'static' | 'react') {
  const sources: Record<string, string> = {};
  const files: GeneratedFile[] = [];
  for (const assetId of snapshotPortraitIds(project)) {
    const bytes = images.get(assetId);
    if (!bytes) throw unavailablePortrait();
    const path = 'assets/gitfolio-portraits/' + assetId + '.webp';
    sources[assetId] = './' + path;
    files.push({ path: format === 'react' ? 'public/' + path : path, content: bytes });
  }
  return { sources, files } satisfies { sources: PortfolioPortraitSources; files: GeneratedFile[] };
}
