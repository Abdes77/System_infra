// The draft of a form that is open while somebody else may change what it edits: only what was
// changed in the form lies over the newest state, and the form shows both.
import { useCallback, useState } from 'react';
import { same } from './model.ts';

/**
 * `now` is the newest stored state; undefined for something new, or while it is gone: the draft
 * then stays as it is. Each new state is taken in once, against the one before it, so that what
 * a person sets back afterwards counts as a change of theirs.
 */
export function useRebased<T extends object>(
  now: T | undefined,
  empty: () => T,
  merge: (draft: T, was: T, now: T) => T,
): [draft: T, set: (patch: Partial<T>) => void] {
  const [held, setHeld] = useState(() => {
    const draft = now ?? empty();
    return { draft, was: draft };
  });
  // By content: `now` may be a new object at every drawing.
  if (now && !same(now, held.was)) {
    setHeld(({ draft, was }) => ({ draft: merge(draft, was, now), was: now }));
  }
  const set = useCallback(
    (patch: Partial<T>) => setHeld((h) => ({ ...h, draft: { ...h.draft, ...patch } })),
    [],
  );
  return [held.draft, set];
}
