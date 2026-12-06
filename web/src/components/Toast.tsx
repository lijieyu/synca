import React, { useEffect, useEffectEvent, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import './Toast.css';

interface Props {
  message: string;
  visible: boolean;
  onClose: () => void;
  duration?: number;
  overlay?: boolean;
  variant?: 'success' | 'error';
}

export const Toast: React.FC<Props> = ({ message, visible, onClose, overlay = false, variant = 'success', duration = variant === 'success' ? 1500 : 4000 }) => {
  const notice = useRef<HTMLDivElement>(null);
  const dismiss = useEffectEvent(onClose);
  useEffect(() => {
    if (!visible) return;
    const timer = setTimeout(() => dismiss(), duration);
    return () => clearTimeout(timer);
  }, [visible, message, duration]);

  useLayoutEffect(() => {
    if (!visible || !notice.current) return;
    const node = notice.current;
    let anchor: Element | null = null;
    const resize = new ResizeObserver(place);
    function place() {
      // Escape list/editor transforms and use the active surface, including settings.
      const headers = document.querySelectorAll('.modal-content .modal-header');
      const header = headers[headers.length - 1] ?? document.querySelector('.settings-veil .settings-title') ?? document.querySelector('.calm-main > .header');
      if (header !== anchor) {
        if (anchor) resize.unobserve(anchor);
        if (header) resize.observe(header);
        anchor = header;
      }
      const bounds = header?.getBoundingClientRect();
      const centerX = window.innerWidth / 2;
      const pill = node.getBoundingClientRect();
      let top = bounds ? bounds.y + bounds.height / 2 : 48;
      // A toast may float over the counts. Keep titles and controls clear.
      const headerContent = header?.querySelectorAll(
        '.header-actions, .stream-heading h1, .stream-heading .category-assignment-trigger, ' +
        '#scratch-header-time:not([hidden]), .settings-title h2, .settings-close, .modal-title, .modal-close'
      ) ?? [];
      const overlaps = Array.from(headerContent).some(element => {
        const item = element.getBoundingClientRect();
        return item.width > 0 && item.height > 0 &&
          centerX + pill.width / 2 + 8 > item.left && centerX - pill.width / 2 - 8 < item.right &&
          top + pill.height / 2 > item.top && top - pill.height / 2 < item.bottom;
      });
      if (bounds && (pill.height > bounds.height - 16 || overlaps)) top = bounds.bottom + 12 + pill.height / 2;
      node.style.top = `${top}px`;
    }
    resize.observe(node);
    place();
    const mutation = new MutationObserver(place);
    mutation.observe(document.body, { childList: true, subtree: true });
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => { resize.disconnect(); mutation.disconnect(); window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true); };
  }, [visible, message]);

  if (!visible) return null;
  return createPortal(<div ref={notice} className="app-toast" data-variant={variant} data-overlay={overlay || undefined}
    role={variant === 'error' ? 'alert' : 'status'} aria-atomic="true">{message}</div>, document.body);
};
