// What a formula control of the builder works with: the check, the function list and the state of
// stored calculations, all from the API's `formulas` procedures. A control asks `useFormulaTools()`
// and draws nothing when it answers null.
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { holdsAny } from '../access.ts';
import { useBuilder } from '../context.tsx';
import type { BuilderApi } from '../source.ts';
import type { FormulaFunction } from './LazyFormulaEditor.tsx';

type FormulasApi = NonNullable<BuilderApi['formulas']>;

/** The formula, its record type and what it is for. */
export type FormulaCheckInput = Parameters<FormulasApi['check']>[0];
export type FormulaCheckOutput = Awaited<ReturnType<FormulasApi['check']>>;
/** How far the calculation of a stored computed field is. */
export type FieldStatus = Awaited<ReturnType<FormulasApi['status']>>['fields'][number];

export interface FormulaTools {
  /** Checks a formula against the draft. */
  check(input: FormulaCheckInput): Promise<FormulaCheckOutput>;
  /** The functions of the language; empty until they are loaded, and when they cannot be. */
  functions: readonly FormulaFunction[];
  /** The stored computed fields of a record type. */
  status(typeId: string): Promise<FieldStatus[]>;
  /** Starts the failed calculation of a field again. */
  retry(fieldId: string): Promise<void>;
}

interface Held {
  tools: FormulaTools | null;
  /** Loads the function list, once. */
  load(): void;
}

const Context = createContext<Held | null>(null);

/** Holds the tools for everything inside `Builder`; it asks the API for nothing by itself. */
export function FormulaToolsProvider({ children }: { children: ReactNode }) {
  const { api, features, store } = useBuilder();
  const grants = store.state?.grants;
  const allowed =
    features.includes('records.formulas') &&
    grants !== undefined &&
    holdsAny(grants, 'config.edit.data');
  const formulas = useMemo(() => (allowed ? api.formulas : undefined), [allowed, api]);
  const [functions, setFunctions] = useState<readonly FormulaFunction[]>([]);
  const asked = useRef<FormulasApi | undefined>(undefined);

  const load = useCallback(() => {
    if (!formulas || asked.current === formulas) return;
    asked.current = formulas;
    formulas
      .functions()
      .then((answer) => {
        if (asked.current === formulas) setFunctions(answer.functions);
      })
      .catch(() => {
        // The editor works without the list; the next control that opens asks again.
        if (asked.current === formulas) asked.current = undefined;
      });
  }, [formulas]);

  const held = useMemo<Held>(
    () => ({
      load,
      tools: formulas
        ? {
            check: (input) => formulas.check(input),
            functions,
            status: async (typeId) => (await formulas.status({ typeId })).fields,
            retry: async (fieldId) => {
              await formulas.retry({ fieldId });
            },
          }
        : null,
    }),
    [formulas, functions, load],
  );
  return <Context.Provider value={held}>{children}</Context.Provider>;
}

/**
 * The tools, or null: without the feature `records.formulas`, without `api.formulas` (the staff
 * app), without the grant `config.edit.data` (the server refuses the check to such a person), and
 * outside `Builder`. The first caller that gets them has the function list loaded.
 */
export function useFormulaTools(): FormulaTools | null {
  const held = useContext(Context);
  const load = held?.load;
  useEffect(() => load?.(), [load]);
  return held?.tools ?? null;
}
