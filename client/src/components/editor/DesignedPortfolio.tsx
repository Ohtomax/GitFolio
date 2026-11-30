import { createElement, useEffect, useInsertionEffect, useMemo, useRef, type CSSProperties, type ReactNode } from 'react';
import { buildPortfolioTree, portfolioVariables, mountPortfolioInteractions, PORTFOLIO_CSS,
  type PortfolioNode, type PortfolioDocument } from '@gitfolio/shared';
import { portraitPreviewPath } from '../../services/portrait.service.ts';
import './portfolio-fonts.css';

export function DesignedPortfolio({ document, projectId, selectedId, onSelect, interactive = false, thumbnail = false }: {
  document: PortfolioDocument; projectId?: string; selectedId?: string | null; onSelect?: (id: string) => void; interactive?: boolean; thumbnail?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useInsertionEffect(() => {
    const existing = window.document.getElementById('gitfolio-portfolio-designs');
    if (existing instanceof HTMLStyleElement) {
      if (existing.textContent !== PORTFOLIO_CSS) existing.textContent = PORTFOLIO_CSS;
      return;
    }
    const style = window.document.createElement('style');
    style.id = 'gitfolio-portfolio-designs'; style.textContent = PORTFOLIO_CSS;
    window.document.head.append(style);
  }, [PORTFOLIO_CSS]);
  const tree = useMemo(() => {
    const portraits = projectId ? Object.fromEntries(document.sections.flatMap(({ type, visible, content }) =>
      type === 'hero' && visible && content.portraitAssetId
        ? [[content.portraitAssetId, portraitPreviewPath(projectId, content.portraitAssetId)]] : [])) : {};
    return buildPortfolioTree(document, portraits);
  }, [document, projectId]);
  useEffect(() => { if (interactive && ref.current) return mountPortfolioInteractions(ref.current); }, [tree, interactive]);
  function render(node: PortfolioNode, key: number | string): ReactNode {
    if (typeof node === 'string') return node;
    const { class: className = '', tabindex, ...attrs } = node.attrs;
    const reactAttrs: Record<string, string> = {};
    const aliases: Record<string, string> = { for: 'htmlFor', maxlength: 'maxLength', autocomplete: 'autoComplete', spellcheck: 'spellCheck', referrerpolicy: 'referrerPolicy' };
    const sectionId = attrs['data-section-id'];
    const children = node.children.map((child, i) => render(child, i));
    if (sectionId && onSelect) children.unshift(<button key="edit" className="pf-edit" type="button" aria-pressed={selectedId === sectionId}
      aria-label={`Select ${attrs['data-section-type']} section`} onClick={() => onSelect(sectionId)}>Edit {attrs['data-section-type']}</button>);
    const isExternal = node.tag === 'a' && !attrs.href?.startsWith('#');
    if ((!interactive || thumbnail) && isExternal) { delete attrs.href; delete attrs.target; delete attrs.rel; }
    if (thumbnail) { delete attrs.id; delete attrs['aria-label']; }
    Object.entries(attrs).forEach(([key, value]) => { reactAttrs[aliases[key] ?? key] = value; });
    return createElement(node.tag === 'a' && isExternal && (!interactive || thumbnail) ? 'span' : node.tag,
      { ...reactAttrs, className: `${className}${sectionId && onSelect && selectedId === sectionId ? ' pf-selected' : ''}`,
        ...(tabindex ? { tabIndex: Number(tabindex) } : {}), ...(thumbnail ? { tabIndex: -1 } : {}),
        ...(['input', 'button'].includes(node.tag) && (!interactive || thumbnail) ? { disabled: true } : {}), key },
      ...(node.tag === 'input' ? [] : children));
  }
  return <div ref={ref} className={thumbnail ? 'pf-thumbnail-content' : 'min-h-[400px] shadow-sm'}
    style={portfolioVariables(document.themeConfig) as CSSProperties} role={thumbnail ? undefined : 'region'} aria-label={thumbnail ? undefined : 'Portfolio preview'}>
    {render(tree, 'page')}
  </div>;
}
