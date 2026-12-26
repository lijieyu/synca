import { useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { RecordMenuOptions } from './SettingsPanel';
import { nextRecordMenuItem, recordSubmenuPosition } from '../utils/recordContextMenu';
import { categoryStyle } from './CategoryPalette';
import './FunctionMenu.css';
import './RecordContextMenu.css';

export interface RecordContextMenuState {
  options: RecordMenuOptions;
  trigger: HTMLElement;
  scratchpad?: boolean;
  anchorLine?: Pick<DOMRect, 'top' | 'bottom'>;
}

export function RecordContextMenu({ state, onClose, onAction }: {
  state: RecordContextMenuState;
  onClose: () => void;
  onAction: (action: string, options: RecordMenuOptions) => void;
}) {
  const { t } = useTranslation();
  const { options, trigger, anchorLine } = state;
  const submenuId = useId();
  const layer = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const sub = useRef<HTMLDivElement>(null);
  const categoryButton = useRef<HTMLButtonElement>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const focusSubmenu = useRef(false);
  const [submenu, setSubmenu] = useState(false);
  const [position, setPosition] = useState({ left: options.x, top: options.y });
  const [subPosition, setSubPosition] = useState({ left: options.x, top: options.y });
  const category = options.items.find(item => item?.id === 'category');
  const subItems = (category?.options ?? []).map(option => ({ ...option, id: `category:${option.id}` }));
  const cancelClose = () => { clearTimeout(closeTimer.current); };
  const focusItem = (container: HTMLElement | null, id: string | undefined) => {
    const item = [...(container?.querySelectorAll<HTMLButtonElement>('[data-action]') ?? [])]
      .find(element => element.dataset.action === id);
    (item ?? container)?.focus({ preventScroll: true });
    if(item&&container){
      const box=item.getBoundingClientRect(),panel=container.getBoundingClientRect();
      if(box.top<panel.top)container.scrollTop-=panel.top-box.top;
      else if(box.bottom>panel.bottom)container.scrollTop+=box.bottom-panel.bottom;
    }
  };
  const close = (restoreFocus: boolean) => {
    if (restoreFocus && trigger.isConnected) trigger.focus({ preventScroll: true });
    onClose();
  };
  const openSubmenu = (focus: boolean) => {
    cancelClose();
    focusSubmenu.current = focus;
    setSubmenu(true);
    if (submenu && focus) focusItem(sub.current, subItems.find(item => item.checked)?.id ?? subItems[0]?.id);
  };
  const closeSubmenu = () => { cancelClose(); setSubmenu(false); categoryButton.current?.focus({ preventScroll: true }); };

  useLayoutEffect(() => {
    focusItem(menu.current, nextRecordMenuItem(options.items, undefined, 'Home'));
  }, [options]);

  useLayoutEffect(() => {
    if (!menu.current) return;
    const bounds = menu.current.getBoundingClientRect();
    const margin = 8;
    const maxTop = window.innerHeight - bounds.height - margin;
    const gap = 5;
    let top = options.y;
    if (anchorLine) {
      const above = anchorLine.top - gap - bounds.height;
      const below = anchorLine.bottom + gap;
      top = below > maxTop && above >= margin ? above : below;
    }
    const next = {
      left: Math.max(margin, Math.min(options.x, window.innerWidth - bounds.width - margin)),
      top: Math.max(margin, Math.min(top, maxTop)),
    };
    if (submenu && next.left < bounds.width + margin &&
        next.left + bounds.width * 2 > window.innerWidth - margin) {
      next.left = options.x < window.innerWidth / 2 ? margin : window.innerWidth - bounds.width - margin;
    }
    setPosition(next);
    if (submenu && categoryButton.current && sub.current) {
      const anchor = categoryButton.current.getBoundingClientRect();
      const size = sub.current.getBoundingClientRect();
      setSubPosition(recordSubmenuPosition({ left: next.left, right: next.left + bounds.width,
        top: anchor.top + next.top - bounds.top }, size, { width: window.innerWidth, height: window.innerHeight }));
      if (focusSubmenu.current) {
        const selected = category?.options?.find(option => option.checked);
        focusItem(sub.current, selected ? `category:${selected.id}` : subItems[0]?.id);
        focusSubmenu.current = false;
      }
    }
  // subItems is derived from options; rerun only when layout inputs change.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options, submenu, anchorLine]);

  useLayoutEffect(() => {
    const dismiss = (event: PointerEvent) => {
      if (!layer.current?.contains(event.target as Node)) onClose();
    };
    const dismissForLayout = (event: Event) => {
      if (event.target instanceof Node && layer.current?.contains(event.target)) return;
      if (layer.current?.contains(document.activeElement) && trigger.isConnected) trigger.focus({ preventScroll: true });
      onClose();
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('scroll', dismissForLayout, true);
    window.addEventListener('resize', dismissForLayout);
    if (state.scratchpad) window.addEventListener('blur', onClose);
    return () => {
      cancelClose();
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('scroll', dismissForLayout, true);
      window.removeEventListener('resize', dismissForLayout);
      window.removeEventListener('blur', onClose);
    };
  }, [onClose, trigger, state.scratchpad]);

  const activate = (action: string) => {
    if (action === 'category') openSubmenu(true);
    else { close(true); onAction(action, options); }
  };
  return createPortal(<div ref={layer} className="record-context-menu-layer"
    onContextMenu={event => event.preventDefault()} onKeyDown={event => {
      if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
      const inSubmenu = sub.current?.contains(document.activeElement);
      const current = (document.activeElement as HTMLElement | null)?.dataset.action;
      if (event.key === 'Escape' || event.key === 'ArrowLeft' && inSubmenu) {
        event.preventDefault(); event.stopPropagation();
        if (submenu) closeSubmenu(); else close(true);
      } else if (event.key === 'Tab') close(true);
      else if (event.key === 'ArrowRight' && current === 'category') {
        event.preventDefault(); openSubmenu(true);
      } else if (['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) {
        event.preventDefault();
        focusItem(inSubmenu ? sub.current : menu.current,
          nextRecordMenuItem(inSubmenu ? subItems : options.items, current, event.key));
      }
    }}>
    <div ref={menu} className="function-menu-panel record-context-menu" data-cascade-open={submenu || undefined}
      style={position} role="menu" data-scratchpad={state.scratchpad || undefined}
      aria-label={t(state.scratchpad ? 'note_menu.actions' : 'desktop_menu.record_actions')} tabIndex={-1}>
      {options.items.map((item, index) => !item ? <div key={`separator-${index}`} role="separator" /> :
        <button type="button" key={item.id} data-action={item.id} tabIndex={-1} role="menuitem"
          ref={item.id === 'category' ? categoryButton : undefined}
          aria-haspopup={item.id === 'category' ? 'menu' : undefined}
          aria-expanded={item.id === 'category' ? submenu : undefined}
          aria-controls={item.id === 'category' && submenu ? submenuId : undefined}
          title={item.disabledReason} disabled={item.enabled === false} data-destructive={item.id === 'delete' || undefined}
          onPointerEnter={event => {
            if (event.pointerType === 'touch' || item.enabled === false) return;
            cancelClose();
            if (item.id === 'category') openSubmenu(false);
            else {
              const target = event.currentTarget;
              closeTimer.current = setTimeout(() => {
                if (sub.current?.contains(document.activeElement)) target.focus({ preventScroll: true });
                setSubmenu(false);
              }, 350);
            }
          }} onClick={() => activate(item.id)}>
          <span>{item.label}</span>{item.shortcut && <kbd>{item.shortcut}</kbd>}
          {item.id === 'category' && <ChevronRight size={15} aria-hidden="true" />}
        </button>)}
    </div>
    {submenu && <div ref={sub} id={submenuId} className="function-menu-panel record-context-menu record-context-submenu"
      style={subPosition} role="menu" aria-label={category?.label} tabIndex={-1} onPointerEnter={cancelClose}>
      {subItems.map(item => <button key={item.id} type="button" role="menuitemradio" aria-checked={item.checked}
        data-action={item.id} tabIndex={-1} onClick={() => activate(item.id)} title={item.label}>
        <span className="category-menu-icon" aria-hidden="true"><span className={`category-color-dot color-${item.color ?? 'slate'}`} style={categoryStyle(item.colorHex, item.color ?? 'slate')} /></span><span>{item.label}</span>{item.checked && <Check size={15} aria-hidden="true" />}
      </button>)}
    </div>}
  </div>, document.body);
}
