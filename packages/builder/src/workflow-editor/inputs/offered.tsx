// The record types and fields of the draft whose names a part of the workflow editor may tell. The
// draft holds what is hidden from the person too; the rule is the one of every formula editor of
// the builder (`formulas/shown.ts`), asked once for a drawer and not for each of its inputs. What is
// stored of a hidden field stays as it is, and is shown without its name.
import type { LiveObject } from '@erp/config';
import { useTranslation } from '@erp/i18n';
import { Button } from '@erp/ui';
import { scopeAt, type WorkflowBody } from '@erp/workflow';
import { createContext, type ReactNode, useContext, useMemo } from 'react';
import { useBuilder } from '../../context.tsx';
import { type FormLookups, FormLookupsProvider, useLookups } from '../../forms/context.tsx';
import { type ShownTypes, useShown } from '../../formulas/shown.ts';

interface Told {
  /** The part of the draft whose names may be offered. */
  objects: readonly LiveObject[];
  /** Not known yet what may be offered. */
  waiting: boolean;
  /** What stands for the name of any other field. */
  unnamed: string;
}

const Offered = createContext<Told | null>(null);

function useTold({ types, failed }: ShownTypes): Told {
  const { t } = useTranslation(['workflowEditor', 'common']);
  const { store } = useBuilder();
  const objects = useMemo(() => {
    // Not known yet: nothing is offered.
    const ids = new Set(types?.flatMap((type) => [type.id, ...type.fields.map((f) => f.id)]));
    return store.objects.filter((o) => ids.has(o.id));
  }, [types, store.objects]);
  const waiting = types === null;
  const unnamed = waiting
    ? t('common:loading')
    : t(failed ? 'workflowEditor:hidden.notLoaded' : 'workflowEditor:hidden.field');
  return useMemo(() => ({ objects, waiting, unnamed }), [objects, waiting, unnamed]);
}

/** The lookups without the names of fields that may not be told: such a field is in no list. */
function unnamedIn(lookups: FormLookups, { objects, unnamed }: Told): FormLookups {
  const ids = new Set(objects.map((o) => o.id));
  return {
    ...lookups,
    recordTypes: lookups.recordTypes.map((r) => ({
      ...r,
      fields: r.fields.map((f) =>
        ids.has(f.id) ? f : { id: f.id, type: f.type, name: { en: unnamed }, hidden: true },
      ),
    })),
  };
}

/** `children` with what may be offered, and the way to ask again when nothing answered. */
function Offer({ shown, children }: { shown: ShownTypes; children: ReactNode }) {
  const { t } = useTranslation(['workflowEditor', 'common', 'builder']);
  const lookups = useLookups();
  const told = useTold(shown);
  const offered = useMemo(() => unnamedIn(lookups, told), [lookups, told]);
  return (
    <Offered.Provider value={told}>
      <FormLookupsProvider lookups={offered}>
        {shown.failed ? (
          <div data-slot="names-not-loaded" className="flex flex-col items-start gap-2 text-sm">
            <p role="alert" className="m-0 text-destructive">
              {t('common:serviceUnavailable')}
            </p>
            <Button type="button" size="sm" variant="outline" onClick={shown.again}>
              {t('builder:condition.tryAgain')}
            </Button>
          </div>
        ) : null}
        {children}
      </FormLookupsProvider>
    </Offered.Provider>
  );
}

export interface OfferedNamesProps {
  /** The body the names are read from. */
  body: WorkflowBody;
  /** The step of the form (`'trigger'` for the trigger's). */
  stepId: string;
  /** Further record types whose fields the form lists, as those of the record a step writes. */
  also?: readonly string[];
  children: ReactNode;
}

/** For a form of a workflow: its formulas, its texts and its lists of fields. */
export function OfferedNames({ body, stepId, also = [], children }: OfferedNamesProps) {
  const typeId = ('typeId' in body.trigger && body.trigger.typeId) || '';
  // The records of earlier steps: only their own fields can be named.
  const saved = scopeAt(body, stepId).flatMap((e) => (e.kind === 'record' ? [e.typeId] : []));
  const types = [...new Set([...saved, ...also])].filter(Boolean);
  return <Offer shown={useShown(typeId, true, types)}>{children}</Offer>;
}

/** For a list of the fields of one record type, outside a drawer. */
export function OfferedFields({ typeId, children }: { typeId: string; children: ReactNode }) {
  return <Offer shown={useShown(typeId, false)}>{children}</Offer>;
}

/** What may be told at this place. */
export function useOffered(): Told {
  const told = useContext(Offered);
  if (!told) throw new Error('useOffered must be used inside OfferedNames');
  return told;
}

/** `lookups` for sentences that name stored fields of these record types; none asks nothing. */
export function useToldLookups(lookups: FormLookups, typeIds: readonly string[]): FormLookups {
  const types = [...new Set(typeIds)].sort();
  const told = useTold(useShown('', false, types));
  const none = types.length === 0;
  return useMemo(() => (none ? lookups : unnamedIn(lookups, told)), [none, lookups, told]);
}
