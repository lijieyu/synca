/** One observer per scrolling feed. Editor, preview and unsupported engines stay eager. */
type Watch = (entry: IntersectionObserverEntry) => void;
const feeds = new WeakMap<Element, {observer: IntersectionObserver; watches: Map<Element, Watch>}>();

export function observeFeed(element: Element, watch: Watch) {
  const root = element.closest('.message-list');
  if (!root || typeof IntersectionObserver === 'undefined') return;
  let feed = feeds.get(root);
  if (!feed) {
    const watches = new Map<Element, Watch>();
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) watches.get(entry.target)?.(entry);
    }, {root, rootMargin: '640px 0px'});
    feed = {watches, observer};
    feeds.set(root, feed);
  }
  feed.watches.set(element, watch);
  feed.observer.observe(element);
  return () => {
    feed.watches.delete(element);
    feed.observer.unobserve(element);
    if (!feed.watches.size) {
      feed.observer.disconnect();
      feeds.delete(root);
    }
  };
}
