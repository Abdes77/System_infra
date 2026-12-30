// How far the stored computed fields of a record type are (QU05.31): read when the type is opened
// and after each publish, then every five seconds for as long as something is filling. A publish
// only queues the job that marks what must be calculated, so a few more questions follow it.
import { useEffect, useRef, useState } from 'react';
import { useBuilder } from '../context.tsx';
import { describeError } from '../store.ts';
import { type FieldStatus, useFormulaTools } from './tools.tsx';

export const STATUS_EVERY_MS = 5000;
/** Questions after the first one behind a publish, while nothing is filling yet. */
export const ASKED_AFTER_PUBLISH = 3;

export interface FormulaStatus {
  /** By field id; empty without the formula tools. */
  fields: ReadonlyMap<string, FieldStatus>;
  /** The retry that was refused, until the next one. */
  refused: { fieldId: string; message: string } | null;
  /** Starts a failed calculation again. */
  retry(fieldId: string): Promise<void>;
}

const NONE: ReadonlyMap<string, FieldStatus> = new Map();

/** The calculation had not failed any more: there is nothing to say, only to read again. */
const isNotFailed = (error: unknown): boolean => {
  const issues = (error as { data?: { issues?: { code?: unknown }[] } } | null)?.data?.issues;
  return Array.isArray(issues) && issues.some((i) => i.code === 'not_failed');
};

export function useFormulaStatus(typeId: string): FormulaStatus {
  const tools = useFormulaTools();
  const { store } = useBuilder();
  const version = store.state?.baseVersion;
  // The tools are a new object when the function list arrives; that is no reason to ask again.
  const latest = useRef(tools);
  latest.current = tools;
  const calculates = useRef(false);
  calculates.current = store.objects.some(
    (o) => o.kind === 'field' && o.body.typeId === typeId && o.body.computed !== undefined,
  );
  const lastVersion = useRef(version);
  const on = tools !== null;
  const [held, setHeld] = useState<{ typeId: string; fields: ReadonlyMap<string, FieldStatus> }>();
  const [again, setAgain] = useState(0);
  const [refused, setRefused] = useState<FormulaStatus['refused']>(null);

  // `version` and `again` only start a new reading: after a publish and after a retry.
  useEffect(() => {
    if (!on) return;
    const published = lastVersion.current !== version;
    lastVersion.current = version;
    let more = published && calculates.current ? ASKED_AFTER_PUBLISH : 0;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ask = async () => {
      try {
        const fields = await latest.current?.status(typeId);
        if (stopped || !fields) return;
        setHeld({ typeId, fields: new Map(fields.map((f) => [f.fieldId, f])) });
        const filling = fields.some((f) => f.state === 'filling');
        if (filling || more > 0) timer = setTimeout(ask, STATUS_EVERY_MS);
        more = filling ? 0 : more - 1;
      } catch {
        // No more questions: the type is opened again, or published, to ask anew.
      }
    };
    void ask();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [typeId, version, again, on]);

  return {
    fields: on && held?.typeId === typeId ? held.fields : NONE,
    refused,
    retry: async (fieldId) => {
      setRefused(null);
      try {
        await latest.current?.retry(fieldId);
      } catch (error) {
        if (!isNotFailed(error)) {
          setRefused({ fieldId, message: describeError(error) });
          return;
        }
      }
      setAgain((n) => n + 1);
    },
  };
}
