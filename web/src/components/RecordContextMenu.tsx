import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronLeft, ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { RecordMenuOptions } from './SettingsPanel';
import { nextRecordMenuItem } from '../utils/recordContextMenu';
import './FunctionMenu.css';
import './RecordContextMenu.css';

export interface RecordContextMenuState {
  options: RecordMenuOptions;
  trigger: HTMLElement;
}

export function RecordContextMenu({ state, onClose, onAction }: {
  state: RecordContextMenuState;
  onClose: () => void;
  onAction: (action: string, options: RecordMenuOptions) => void;
}) {
  const { t } = useTranslation();
  const { options, trigger } = state;
  const menu = useRef<HTMLDivElement>(null);
  const [submenu, setSubmenu] = useState(false);
  const focusOnReturn = useRef<string>(undefined);
  const category = options.items.find(item => item?.id === 'category');
  const items = submenu ? [
    { id: 'back', label: t('settings_page.back') },
    null,
    ...(category?.options ?? []).map(option => ({ ...option, id: `category:${option.id}` })),
  ] : options.items;
  const [position, setPosition] = useState({ left: options.x, top: options.y });
  const focusItem = (id: string | undefined) => {
    const item = [...(menu.current?.querySelectorAll<HTMLButtonElement>('[data-action]') ?? [])]
      .find(element => element.dataset.action === id);
    if (item) item.focus();
    else menu.current?.focus({ preventScroll: true });
  };
  const close = (restoreFocus: boolean) => {
    if (restoreFocus && trigger.isConnected) trigger.focus({ preventScroll: true });
    onClose();
  };

  useLayoutEffect(() => {
    if (!menu.current) return;
    const bounds = menu.current.getBoundingClientRect();
    const margin = 8;
    setPosition({
      left: Math.max(margin, Math.min(options.x, window.innerWidth - bounds.width - margin)),
      top: Math.max(margin, Math.min(options.y, window.innerHeight - bounds.height - margin)),
    });
    const selected = submenu && category?.options?.find(option => option.checked);
    focusItem(focusOnReturn.current ?? (selected ? `category:${selected.id}`
      : nextRecordMenuItem(submenu ? category?.options?.map(option => ({ id: `category:${option.id}` })) ?? [] : options.items, undefined, 'Home')));
    focusOnReturn.current = undefined;
  }, [options, category, submenu]);

  useLayoutEffect(() => {
    const dismiss = (event: PointerEvent) => {
      if (!menu.current?.contains(event.target as Node)) onClose();
    };
    const dismissForLayout = (event: Event) => {
      if (!menu.current || (event.target instanceof Node && menu.current.contains(event.target))) return;
      if (menu.current.contains(document.activeElement) && trigger.isConnected) trigger.focus({ preventScroll: true });
      onClose();
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('scroll', dismissForLayout, true);
    window.addEventListener('resize', dismissForLayout);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('scroll', dismissForLayout, true);
      window.removeEventListener('resize', dismissForLayout);
    };
  }, [onClose, trigger]);

  const activate = (action: string) => {
    if (action === 'back') {
      focusOnReturn.current = 'category';
      setSubmenu(false);
    } else if (action === 'category') {
      setSubmenu(true);
    } else {
      close(true);
      onAction(action, options);
    }
  };

  return createPortal(
    <div ref={menu} className="function-menu-panel record-context-menu" style={position}
      role="menu" aria-label={submenu ? category?.label : t('desktop_menu.record_actions')} tabIndex={-1}
      onContextMenu={event => event.preventDefault()} onKeyDown={event => {
        if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
        const current = (document.activeElement as HTMLElement | null)?.dataset.action;
        if (event.key === 'Escape' || (event.key === 'ArrowLeft' && submenu)) {
          event.preventDefault();
          event.stopPropagation();
          if (submenu) activate('back');
          else close(true);
        } else if (event.key === 'Tab') {
          close(true);
        } else if (event.key === 'ArrowRight' && current === 'category') {
          event.preventDefault();
          activate('category');
        } else if (['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) {
          event.preventDefault();
          focusItem(nextRecordMenuItem(items, current, event.key));
        }
      }}>
      {items.map((item, index) => {
        if (!item) return <div key={`separator-${index}`} role="separator" />;
        const checked = 'checked' in item ? Boolean(item.checked) : undefined;
        return <button type="button" key={item.id} data-action={item.id} tabIndex={-1}
          role={checked === undefined ? 'menuitem' : 'menuitemradio'} aria-checked={checked}
          aria-haspopup={item.id === 'category' ? 'menu' : undefined}
          disabled={'enabled' in item && item.enabled === false}
          data-destructive={item.id === 'delete' || undefined}
          onClick={() => activate(item.id)}>
          {item.id === 'back' && <ChevronLeft size={15} aria-hidden="true" />}
          <span>{item.label}</span>
          {item.id === 'category' && <ChevronRight size={15} aria-hidden="true" />}
          {checked && <Check size={15} aria-hidden="true" />}
        </button>;
      })}
    </div>, document.body,
  );
}
