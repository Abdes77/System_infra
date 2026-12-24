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
 * Watches the error of a save. On `CONFLICT` it runs `read` once, which must reject when the
 * reading fails (`() => query.refetch({ throwOnError: true })`). Hold the save back while the
 * state is `reading` or `failed`: it would only conflict again.
 */
export function useConflict(error: unknown, read: () => Promise<unknown>): Conflict {
  const found = errorCode(error) === 'CONFLICT';
  const [result, setResult] = useState<{ of: unknown; ok: boolean } | null>(null);
  const reader = useRef(read);
  reader.current = read;
  const handled = useRef<unknown>(null);

  const run = useRef(async (of: unknown) => {
    setResult(null);
    let ok = true;
    try {
      await reader.current();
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

export function ConflictNote({
  conflict,
  id,
  readText,
}: {
  conflict: Conflict;
  id?: string;
  /** What a form that merges the version just read says instead of "Save again to replace". */
  readText?: string;
}) {
  const { t } = useTranslation('channels');
  // The button that read again keeps the focus while it works, so it stays through `reading`.
  const [failed, setFailed] = useState(false);
  if (conflict.state === 'failed' && !failed) setFailed(true);
  if (failed && (conflict.state === 'none' || conflict.state === 'read')) setFailed(false);
  const note = useRef<HTMLDivElement>(null);
  useFocusAfter(failed && conflict.state === 'reading', note);
  if (conflict.state === 'none') return null;
  return (
    <Alert ref={note} id={id} tabIndex={-1} data-slot="conflict-note" data-state={conflict.state}>
      <AlertDescription>
        <p>
          {conflict.state === 'read' && readText !== undefined
            ? readText
            : t(`conflict.${failed ? 'failed' : conflict.state}`)}
        </p>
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
