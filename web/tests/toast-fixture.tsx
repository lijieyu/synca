import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { Toast } from '../src/components/Toast';
let root: ReturnType<typeof createRoot>;
export function showToast(message: string, variant: 'success' | 'error' = 'success', options: { duration?: number } = { duration: 60000 }) {
  if (!root) { const node = document.createElement('div'); document.body.append(node); root = createRoot(node); }
  flushSync(() => root.render(<Toast key={message} message={message} variant={variant} visible duration={options.duration} onClose={() => root.render(null)} />));
}
export function hideToast() { root?.render(null); }
