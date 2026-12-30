// The record types and fields of the draft whose names the inputs of a form may offer. The draft
// holds what is hidden from the person too; the rule is the one of every formula editor of the
// builder (`formulas/shown.ts`), asked once for a drawer and not for each of its inputs.
import type { LiveObject } from '@erp/config';
import { scopeAt, type WorkflowBody } from '@erp/workflow';
import { createContext, type ReactNode, useContext, useMemo } from 'react';
import { useBuilder } from '../../context.tsx';
import { useShown } from '../../formulas/shown.ts';

const Offered = createContext<readonly LiveObject[] | null>(null);

export interface OfferedNamesProps {
  /** The body the names are read from. */
  body: WorkflowBody;
  /** The step of the form (`'trigger'` for the trigger's). */
  stepId: string;
  children: ReactNode;
}

export function OfferedNames({ body, stepId, children }: OfferedNamesProps) {
  const { store } = useBuilder();
  const typeId = ('typeId' in body.trigger && body.trigger.typeId) || '';
  // The records of earlier steps: only their own fields can be named.
  const saved = scopeAt(body, stepId).flatMap((e) => (e.kind === 'record' ? [e.typeId] : []));
  const { types } = useShown(typeId, true, [...new Set(saved)]);
  const objects = useMemo(() => {
    // Not known yet: nothing is offered.
    const ids = new Set(types?.flatMap((t) => [t.id, ...t.fields.map((f) => f.id)]));
    return store.objects.filter((o) => ids.has(o.id));
  }, [types, store.objects]);
  return <Offered.Provider value={objects}>{children}</Offered.Provider>;
}

/** The part of the draft whose names may be offered. */
export function useOffered(): readonly LiveObject[] {
  const objects = useContext(Offered);
  if (!objects) throw new Error('useOffered must be used inside OfferedNames');
  return objects;
}
