type SelectionDirection = 'forward' | 'backward' | 'none';
type Draft = { text: string; start: number; end: number; direction: SelectionDirection };
type DraftStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const empty: Draft = { text: '', start: 0, end: 0, direction: 'none' };

export function createComposerDrafts(storage?: DraftStorage, owner?: string, sessionIsCurrent = () => true) {
  const attempts = new Map<string, {mutationId: string; target: string}>();
  const entries = new Map<string, Draft>();
  const listeners = new Set<() => void>();
  const key = (scope: string) => 'synca.desktop.draft.' + scope;

  function get(scope: string): Draft {
    const cached = entries.get(scope);
    if (cached) return cached;
    let draft = empty;
    try {
      const saved = storage && sessionIsCurrent() && JSON.parse(storage.getItem(key(scope)) ?? 'null');
      if (saved && saved.owner === owner && typeof saved.text === 'string') {
        const text = saved.text;
        if (typeof saved.attempt?.target === 'string' && /^[0-9a-f-]{36}$/i.test(saved.attempt?.mutationId)) {
          attempts.set(scope,{target:saved.attempt.target, mutationId:saved.attempt.mutationId});
        }
        const offset = (n: unknown) => typeof n === 'number' && Number.isInteger(n)
          ? Math.max(0, Math.min(text.length, n)) : text.length;
        const start = offset(saved.start);
        draft = { text, start, end: Math.max(start, offset(saved.end)),
          direction: ['forward', 'backward'].includes(saved.direction) ? saved.direction : 'none' };
      }
    } catch { /* A blocked storage area leaves in-memory drafts available. */ }
    entries.set(scope, draft);
    return draft;
  }

  function persist(scope: string, draft: Draft) {
    try {
      if (storage && sessionIsCurrent()) {
        if (draft.text) storage.setItem(key(scope), JSON.stringify({ owner, ...draft, attempt:attempts.get(scope) }));
        else storage.removeItem(key(scope));
      }
    } catch { /* Continue editing if the storage quota is exhausted. */ }
  }

  return {
    get,
    textAttempt(scope: string, categoryId: string | null, collected: boolean,
                due: { deadline?: string | null; recognizeDeadline?: boolean }) {
      const draft = get(scope);
      const target = JSON.stringify([categoryId, collected, due.deadline ?? null, !!due.recognizeDeadline]);
      let attempt = attempts.get(scope);
      if (!attempt || attempt.target !== target) {
        attempt = {target, mutationId: crypto.randomUUID()};
        attempts.set(scope, attempt);
        persist(scope, draft);
      }
      return {mutationId:attempt.mutationId};
    },
    discardAttempt(scope: string) {
      if (attempts.delete(scope)) persist(scope, get(scope));
    },
    // A deleted category must not strand its draft or overwrite the fallback's draft.
    recoverScopes(valid: readonly string[], fallback: string, active: string, pending: readonly string[] = []) {
      for (const library of [false, true]) {
        const targetScope = library ? 'collection:'+fallback : fallback;
        if (pending.includes(targetScope) || !valid.includes(targetScope)) continue;
        const lost = [...entries].filter(([scope, draft]) => !valid.includes(scope) && !pending.includes(scope)
          && draft.text && scope.startsWith('collection:') === library);
        if (!lost.length) continue;
        lost.sort(([a], [b]) => Number(b === active) - Number(a === active));
        const target = get(targetScope);
        const prefix = lost.map(([, draft]) => draft.text).join('\n\n');
        const text = target.text ? prefix + '\n\n' + target.text : prefix;
        const activeLost = lost.find(([scope]) => scope === active)?.[1];
        const offset = target.text ? prefix.length + 2 : prefix.length;
        const selection = activeLost ?? { ...target, start: target.start + offset, end: target.end + offset };
        this.set(targetScope, text, selection.start, selection.end, selection.direction);
        lost.forEach(([scope]) => this.set(scope, '', 0, 0));
      }
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    set(scope: string, text: string, start: number, end: number, direction: SelectionDirection = 'none') {
      const previous = get(scope);
      if (previous.text === text && previous.start === start && previous.end === end && previous.direction === direction) return;
      const draft = text ? { text, start, end, direction } : empty;
      entries.set(scope, draft);
      if (previous.text !== text) attempts.delete(scope);
      persist(scope, draft);
      listeners.forEach(listener => listener());
    },
  };
}
