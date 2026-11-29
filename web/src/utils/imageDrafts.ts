const empty: readonly File[] = Object.freeze([]);

export const MAX_DRAFT_IMAGES = 12;
export const MAX_IMAGE_BYTES = 50 * 1024 * 1024;
export const MAX_COMPOSITION_BYTES = 200 * 1024 * 1024;
export const supportedImageTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'image/gif'];
const imageReferenceLength = '![](synca-image:00000000-0000-0000-0000-000000000000)'.length;

export function imageRowLength(count: number, hasCaption: boolean) {
  return count ? count * imageReferenceLength + count - 1 + (hasCaption ? 2 : 0) : 0;
}

/** Files stay in this signed-in composer's memory. Object URLs belong to mounted thumbnails. */
export function createImageDrafts() {
  const entries = new Map<string, readonly File[]>();
  const attempts = new Map<string, { caption: string; category: string | null; id: string }>();
  const listeners = new Set<() => void>();
  const files = (scope: string) => entries.get(scope) ?? empty;
  function set(scope: string, images: readonly File[]) {
    if (images.length) entries.set(scope, images);
    else entries.delete(scope);
    attempts.delete(scope);
    listeners.forEach(listener => listener());
  }
  return {
    files,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    add(scope: string, added: readonly File[]) { if (added.length) set(scope, [...files(scope), ...added]); },
    remove(scope: string, index: number) { set(scope, files(scope).filter((_, i) => i !== index)); },
    clear(scope: string) { set(scope, empty); },
    attempt(scope: string, caption: string, category: string | null = null) {
      const previous = attempts.get(scope);
      if (previous?.caption === caption && previous.category === category) return previous.id;
      const id = crypto.randomUUID();
      attempts.set(scope, { caption, category, id });
      return id;
    },
    recover(valid: readonly string[], fallback: string) {
      for (const [scope, images] of [...entries]) {
        const target = scope.startsWith('collection:') ? 'collection:' + fallback : fallback;
        if (!valid.includes(scope) && valid.includes(target)) {
          set(target, [...images, ...files(target)]);
          set(scope, empty);
        }
      }
    },
  };
}
