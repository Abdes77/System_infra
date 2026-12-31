// Someone else changed the same thing since it was read. The form keeps what was typed (it holds
// its own state, so never give it a `key` that changes with the version), the current version is
// read again, and the note says so; the next save then names the version just read
// (`editTarget` of `connections.tsx`).
import { useTranslation } from '@erp/i18n';
import { Alert, AlertDescription } from '@erp/ui';
import { useEffect, useRef, useState } from 'react';
import { errorCode } from '../../../../api';
import { ActionButton } from './action-button';
import { useFocusAfter } from './use-focus-after';

export interface Conflict {
  /** `none`: the last error was no conflict. `failed`: the current version could not be read. */
  state: 'none' | 'reading' | 'read' | 'failed';
  readAgain: () => void;
}

/**
 * Reads once for each new `error` for which `found` is true, and again when asked. `read` must
 * reject when the reading fails; `still` tells it, once it has its answer, whether the error is
 * the last one, so that an answer that comes too late changes nothing.
 */
export function useReadAgain(
  error: unknown,
  found: boolean,
  read: (still: () => boolean) => Promise<unknown>,
): Conflict {
  const [result, setResult] = useState<{ of: unknown; ok: boolean } | null>(null);
  const reader = useRef(read);
  reader.current = read;
  const latest = useRef(error);
  latest.current = error;
  const handled = useRef<unknown>(null);

  const run = useRef(async (of: unknown) => {
    setResult(null);
    let ok = true;
    try {
      await reader.current(() => latest.current === of);
    } catch {
      ok = false;
    }
    if (handled.current === of) setResult({ of, ok });
  });
  useEffect(() => {
    if (!found || handled.current === error) return;
    handled.current = error;
    void run.current(error);
  }, [found, error]);

  const done = result !== null && result.of === error ? result : null;
  return {
    state: !found ? 'none' : done === null ? 'reading' : done.ok ? 'read' : 'failed',
    readAgain: () => {
      if (done !== null) void run.current(error);
    },
  };
}

/**
 * Watches the error of a save. On `CONFLICT` it runs `read` once, which must reject when the
 * reading fails (`() => query.refetch({ throwOnError: true })`). Hold the save back while the
 * state is `reading` or `failed`: it would only conflict again.
 */
export const useConflict = (error: unknown, read: () => Promise<unknown>): Conflict =>
  useReadAgain(error, errorCode(error) === 'CONFLICT', read);

export function ConflictNote({
  conflict,
  id,
  slot = 'conflict-note',
  words = {},
}: {
  conflict: Conflict;
  id?: string;
  slot?: string;
  /** What it says instead of "Someone else changed this", by its state. */
  words?: Partial<Record<Exclude<Conflict['state'], 'none'>, string>>;
}) {
  const { t } = useTranslation('channels');
  // The button that read again keeps the focus while it works, so it stays through `reading`.
  const [failed, setFailed] = useState(false);
  if (conflict.state === 'failed' && !failed) setFailed(true);
  if (failed && (conflict.state === 'none' || conflict.state === 'read')) setFailed(false);
  const note = useRef<HTMLDivElement>(null);
  useFocusAfter(failed && conflict.state === 'reading', note);
  if (conflict.state === 'none') return null;
  const says = failed ? 'failed' : conflict.state;
  return (
    <Alert ref={note} id={id} tabIndex={-1} data-slot={slot} data-state={conflict.state}>
      <AlertDescription>
        <p>{words[says] ?? t(`conflict.${says}`)}</p>
        {failed ? (
          <ActionButton
            variant="outline"
            className="mt-2 text-foreground"
            working={conflict.state === 'reading'}
            workingLabel={t('trying')}
            onClick={conflict.readAgain}
          >
            {t('tryAgain')}
          </ActionButton>
        ) : null}
      </AlertDescription>
    </Alert>
  );
}
