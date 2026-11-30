import { isPortfolioImageUrl } from '../validation/section-content.schema.js';
import type { SectionContent } from '../validation/editor.schema.js';

// Preview and export callers supply asset paths. Editable fields only accept external HTTP(S) URLs.
export type PortfolioPortraitSources = Readonly<Record<string, string>>;

export function portraitSource(content: SectionContent, portraits: PortfolioPortraitSources): string | undefined {
  if (content.portraitAssetId) return portraits[content.portraitAssetId];
  const external = content.portraitUrl?.trim();
  return external && isPortfolioImageUrl(external) ? external : undefined;
}
