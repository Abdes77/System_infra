// Whether the member may change a record (TUI17): known before anything is tried where the rule
// reaches the browser, else told by the server's refusal and then remembered until the block is
// left. It only shapes the screen; the server decides every right.

import { evaluate } from '@erp/records/expr';
import type { RecordRow } from '@erp/records/model';
import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from 'react';
import { usePageScope } from '../hooks.ts';

interface Refusals {
  has(key: string): boolean;
  add(key: string): void;
}

const Context = createContext<Refusals | null>(null);

/** Each block puts it around itself: the refusals its parts share. */
export function ChangeRights({ children }: { children: ReactNode }) {
  const [refused, setRefused] = useState<ReadonlySet<string>>(() => new Set());
  const add = useCallback((key: string) => {
    setRefused((keys) => (keys.has(key) ? keys : new Set(keys).add(key)));
  }, []);
  const value = useMemo(() => ({ has: (key: string) => refused.has(key), add }), [refused, add]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export interface ChangeRight {
  /** False: show the control read-only, with the sentence who can change it. */
  may: boolean;
  /** The server refused the change of this record. */
  refused(): void;
}

export function useChangeRight(typeId: string, row: RecordRow | null | undefined): ChangeRight {
  const refusals = useContext(Context);
  if (!refusals) throw new Error('useChangeRight needs <ChangeRights> around the block');
  const { recordTypes, scope } = usePageScope();
  const type = recordTypes.find((t) => t.id === typeId);
  const access = type?.access.update;
  const key = row ? `${typeId}/${row.id}` : null;

  let may = true;
  if (access && !access.allow) may = false;
  else if (key && refusals.has(key)) may = false;
  else if (type && row && access?.allow && access.when && !access.opaque) {
    try {
      may = evaluate(access.when, { type, row }, scope);
    } catch {
      // It cannot be decided here: the refusal will.
    }
  }

  const { add } = refusals;
  const refused = useCallback(() => {
    if (key) add(key);
  }, [key, add]);
  return { may, refused };
}

/**
 * The sentence of a missing right, beside or instead of a control. It can be focused, so a
 * keyboard reaches it where no control is left; a control that stays names its `id` in
 * `aria-describedby`.
 */
export function RightNote({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <p
      id={id}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: it stands where a control would be.
      tabIndex={0}
      className="rounded-sm text-sm text-muted-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      {children}
    </p>
  );
}
