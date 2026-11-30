import type { Template } from '../validation/template.schema.js';
import { el, main, pageFrame, sectionShell, sectionHeading, sectionNames, entry, itemsFor, art, action, metrics, tags, navigation, link,
  type PortfolioDocument, type PortfolioElement } from './tree.js';
import { isPortfolioUrl } from '../validation/section-content.schema.js';
import { isPortfolioImageUrl } from '../validation/section-content.schema.js';
import { portraitSource, type PortfolioPortraitSources } from './portrait.js';
import { isRoleLayout } from './role-contracts.js';
import { PORTFOLIO_BASE_CSS } from './styles.js';
import { minimalTemplate, renderMinimal, MINIMAL_CSS } from './minimal.js';
import { terminalTemplate, renderTerminal, TERMINAL_CSS } from './terminal.js';
import { editorialTemplate, renderEditorial, EDITORIAL_CSS } from './editorial.js';
import { bentoTemplate, renderBento, BENTO_CSS } from './bento.js';
import { executiveTemplate, renderExecutive, EXECUTIVE_CSS } from './executive.js';
import { backendTemplate } from './roles/backend.js';
import { securityTemplate } from './roles/security.js';
import { qualityTemplate } from './roles/quality.js';
import { frontendTemplate } from './roles/frontend.js';
import { fullstackTemplate } from './roles/fullstack.js';
import { cyberHudTemplate } from './cyber-hud.js';
import { neonEditorialTemplate } from './neon-editorial.js';
import { glassmorphicBentoTemplate } from './glassmorphic-bento.js';
import { darkExecutiveTemplate } from './dark-executive.js';
import { terminalNoirTemplate } from './terminal-noir.js';
import { monochromeTemplate, renderMonochrome, MONOCHROME_CSS } from './monochrome.js';
import { dossierTemplate, renderDossier, DOSSIER_CSS } from './dossier.js';
import { kineticTemplate, renderKinetic, KINETIC_CSS } from './kinetic.js';
import { obsidianTemplate, renderObsidian, OBSIDIAN_CSS } from './obsidian.js';

export const BUILTIN_TEMPLATES: Template[] = [
  minimalTemplate, terminalTemplate, editorialTemplate, bentoTemplate, executiveTemplate,
  backendTemplate, securityTemplate, qualityTemplate, frontendTemplate, fullstackTemplate,
  cyberHudTemplate,
  neonEditorialTemplate,
  glassmorphicBentoTemplate,
  darkExecutiveTemplate,
  terminalNoirTemplate,
  monochromeTemplate,
  dossierTemplate,
  kineticTemplate,
  obsidianTemplate,
];
export const PORTFOLIO_CSS = PORTFOLIO_BASE_CSS + MINIMAL_CSS + TERMINAL_CSS + EDITORIAL_CSS + BENTO_CSS + EXECUTIVE_CSS + MONOCHROME_CSS + DOSSIER_CSS + KINETIC_CSS + OBSIDIAN_CSS;
export function buildPortfolioTree(document: PortfolioDocument, portraits: PortfolioPortraitSources = {}): PortfolioElement {
  if (document.themeConfig.layout === 'minimal') return renderMinimal(document);
  if (document.themeConfig.layout === 'terminal') return renderTerminal(document);
  if (document.themeConfig.layout === 'editorial') return renderEditorial(document);
  if (document.themeConfig.layout === 'bento') return renderBento(document);
  if (document.themeConfig.layout === 'executive') return renderExecutive(document);
  if (document.themeConfig.layout === 'monochrome') return renderMonochrome(document, portraits);
  if (document.themeConfig.layout === 'dossier') return renderDossier(document);
  if (document.themeConfig.layout === 'kinetic') return renderKinetic(document, portraits);
  if (document.themeConfig.layout === 'obsidian') return renderObsidian(document, portraits);
  const sections = document.sections.filter((section) => section.visible);
  return pageFrame(document, main(sections.map((section) => sectionShell(section, sectionHeading(section)))));
}
export function portfolioRendererSource(layout: PortfolioDocument['themeConfig']['layout']): string {
  const renderers = { minimal: renderMinimal, terminal: renderTerminal, editorial: renderEditorial, bento: renderBento, executive: renderExecutive, monochrome: renderMonochrome, dossier: renderDossier, kinetic: renderKinetic, obsidian: renderObsidian };
  if (!layout || layout === 'classic' || isRoleLayout(layout)) throw new Error('A design layout is required');
  // These are application-owned functions compiled by TypeScript, never user code.
  // Keeping the actual renderer in the export makes portfolio.json editable and
  // avoids freezing a second, stale copy of its content in a pre-rendered tree.
  return [`const sectionNames = ${JSON.stringify(sectionNames)};`,
    ...Object.entries({ el, main, pageFrame, sectionShell, sectionHeading, entry, itemsFor, art, action, metrics, tags, navigation, link, isPortfolioUrl, isPortfolioImageUrl, portraitSource })
      .map(([name, fn]) => `const ${name} = ${fn.toString()};`),
    `const renderTemplate = ${renderers[layout].toString()};`].join('\n');
}
export { portfolioVariables, accentText, contrastRatio } from './theme.js';
export { serializePortfolioTree, type PortfolioDocument, type PortfolioElement, type PortfolioNode } from './tree.js';
export { supportsUploadedPortraits, type PortfolioPortraitSources } from './portrait.js';
export { mountPortfolioInteractions } from './interactions.js';
