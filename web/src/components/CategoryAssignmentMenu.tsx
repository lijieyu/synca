import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, LayoutGrid } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { categoryStyle } from './CategoryPalette';
import type { MessageCategory } from '../api/client';

function focusCategoryOption(menu: HTMLDivElement, option: HTMLElement | undefined | null) {
  if (!option) return;
  option.focus({ preventScroll: true });
  const menuTop = menu.getBoundingClientRect().top + menu.clientTop;
  const menuBottom = menuTop + menu.clientHeight;
  const bounds = option.getBoundingClientRect();
  if (bounds.top < menuTop) menu.scrollTop += bounds.top - menuTop;
  else if (bounds.bottom > menuBottom) menu.scrollTop += bounds.bottom - menuBottom;
}

export function CategoryAssignmentMenu({ categories, categoryId, allCategoryId, counts, disabled, onChange }: {
  counts?: { total: number; categories: Record<string, number> };
  categories: MessageCategory[]; categoryId: string | null; allCategoryId?: string; disabled?: boolean; onChange: (id: string) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const menu = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ top: 0, left: 0 });
  useLayoutEffect(() => {
    if (!open || !trigger.current || !menu.current) return;
    const anchor = trigger.current.getBoundingClientRect();
    const bounds = menu.current.getBoundingClientRect();
    const fitsAbove = anchor.top >= bounds.height + 12;
    const fitsBelow = anchor.bottom + bounds.height + 12 <= window.innerHeight;
    const top = fitsAbove && (!allCategoryId || !fitsBelow) ? anchor.top - bounds.height - 4 : anchor.bottom + 4;
    setPosition({ top: Math.max(8, Math.min(top, window.innerHeight - bounds.height - 8)), left: Math.max(8, Math.min(anchor.left, window.innerWidth - bounds.width - 8)) });
  }, [allCategoryId, open, categories.length]);
  const label = (category: MessageCategory) => category.isDefault ? t('message_category.default_badge') : category.name;
  const options: { id: string; label: string; category?: MessageCategory }[] =
    categories.map(category => ({ id: category.id, label: label(category), category }));
  if (allCategoryId) options.unshift({ id: allCategoryId, label: t('collections.all') });
  const countFor = (id: string) => counts ? (id === allCategoryId ? counts.total : counts.categories[id] ?? 0) : 0;
  const accessibleLabel = (option: typeof options[number], showZero = false) => {
    const count = countFor(option.id);
    return counts && (showZero || count > 0) ? `${option.label} · ${t('collections.record_count', { count })}` : option.label;
  };
  const selected = options.find(option => option.id === categoryId);
  const menuLabel = t(allCategoryId ? 'collections.category' : 'storage.message_category');
  const categoryDot = (category: MessageCategory) => <span className={`category-color-dot color-${category.color}`}
    style={categoryStyle(category.colorHex, category.color)} aria-hidden="true" />;
  const close = () => { setOpen(false); trigger.current?.focus({ preventScroll: true }); };
  useEffect(() => {
    if (!open || !menu.current) return;
    focusCategoryOption(menu.current, menu.current.querySelector<HTMLElement>('[aria-checked=true]') ?? menu.current.querySelector<HTMLElement>('[role=menuitemradio]'));
    const dismiss = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node) && !menu.current?.contains(event.target as Node)) setOpen(false); };
    const reposition = (event: Event) => {
      if (event.target instanceof Node && menu.current?.contains(event.target)) return;
      if (menu.current?.contains(document.activeElement)) trigger.current?.focus({ preventScroll: true });
      setOpen(false);
    };
    document.addEventListener('scroll', reposition, true);
    window.addEventListener('resize', reposition);
    document.addEventListener('pointerdown', dismiss);
    return () => { document.removeEventListener('pointerdown', dismiss); document.removeEventListener('scroll', reposition, true); window.removeEventListener('resize', reposition); };
  }, [open]);
  return <div className="category-assignment" ref={root} onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget) && !menu.current?.contains(event.relatedTarget)) setOpen(false);
  }}>
    <button type="button" ref={trigger} className="category-assignment-trigger" disabled={disabled} aria-label={selected ? `${menuLabel} · ${accessibleLabel(selected, true)}` : menuLabel}
      title={selected?.label}
      aria-haspopup="menu" aria-expanded={open} aria-controls={open ? menuId : undefined} onClick={() => setOpen(!open)}
      onKeyDown={event => { if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); setOpen(true); } }}>
      {selected?.category && categoryDot(selected.category)}{selected && <span>{selected.label}</span>}
      {selected && counts && <b className="library-count-badge" style={selected.category ? categoryStyle(selected.category.colorHex, selected.category.color) : undefined} aria-hidden="true">{countFor(selected.id)}</b>}<ChevronDown size={12} aria-hidden="true" />
    </button>
    {open && createPortal(<div ref={menu} style={position} className="category-assignment-menu" id={menuId} role="menu" aria-label={menuLabel} data-library-counts={counts ? true : undefined} onKeyDown={event => {
      const nodes = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role=menuitemradio]')];
      const index = nodes.indexOf(document.activeElement as HTMLButtonElement);
      // Return the tab origin to the trigger before the browser advances focus.
      if (event.key === 'Tab') close();
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); }
      if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
        event.preventDefault();
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? nodes.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + nodes.length) % nodes.length;
        focusCategoryOption(event.currentTarget, nodes[next]);
      }
    }}>
      {options.map(option => <button type="button" key={option.id} title={option.label} aria-label={counts ? accessibleLabel(option) : undefined} role="menuitemradio" aria-checked={option.id === categoryId} tabIndex={-1} disabled={disabled}
        onClick={() => { close(); onChange(option.id); }}>
        <span className="category-menu-icon" aria-hidden="true">{option.category ? categoryDot(option.category) : <LayoutGrid size={16} />}</span><span className="category-menu-label">{option.label}</span>
        {counts && <small className="library-menu-count" aria-hidden="true">{countFor(option.id) > 0 ? countFor(option.id) : ''}</small>}
        {counts ? <i className="library-menu-check" aria-hidden="true">{option.id === categoryId && <Check size={15} />}</i> : option.id === categoryId && <Check size={15} aria-hidden="true" />}
      </button>)}
    </div>, document.body)}
  </div>;
}
