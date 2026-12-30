// The value of a computed field (docs/design/part-07.md 2.21): the stored or computed value as
// `FieldValue` draws it, with a mark when it is partial, being calculated again or in error. Every
// prop it does not know goes on to `FieldValue`. Beside it, what a block says once about its marks
// (`ComputedNotes`) and while a field it needs is still being calculated (`Filling`).
import { useTranslation } from '@erp/i18n';
import { type ReactNode, useEffect, useRef } from 'react';
import type { ComputedEntry } from '../hooks.ts';
import { FieldValue, type FieldValueProps } from './FieldValue.tsx';

export interface ComputedValueProps extends FieldValueProps {
  /** The answer of `records.computed` for this value; it wins over `value`. */
  entry?: ComputedEntry | undefined;
  /** True while the computed values are being read. */
  loading?: boolean;
  /** The evaluation error code of a value worked out here; else that of `entry`. */
  error?: string | undefined;
}

// A mark is `relative`: its text for screen readers is placed absolutely, and without a positioned
// parent inside a scrolling area (the columns of a board) it would make the whole page scroll.
const SIGNS = { partial: '*', stale: '…', error: '!' } as const;

export function ComputedValue({ entry, loading, error, value, ...rest }: ComputedValueProps) {
  const { t } = useTranslation('records');
  const shown = entry ? entry.value : value;
  const failed = error ?? entry?.error;
  if (loading && !entry && (shown === null || shown === undefined)) {
    return (
      <span
        data-slot="field-value"
        data-type={rest.field.type}
        data-loading=""
        className="relative"
      >
        <span aria-hidden="true">{SIGNS.stale}</span>
        <span className="sr-only">{t('list.loading')}</span>
      </span>
    );
  }
  const mark = (kind: keyof typeof SIGNS, text: string, title?: string) => (
    <span
      data-slot="computed-mark"
      data-kind={kind}
      title={title}
      className={`relative ms-1 ${kind === 'error' ? 'text-destructive' : 'text-muted-foreground'}`}
    >
      <span aria-hidden="true">{SIGNS[kind]}</span>
      <span className="sr-only">{text}</span>
    </span>
  );
  return (
    <>
      <FieldValue {...rest} value={shown} />
      {entry?.partial ? mark('partial', t('computed.partialMark')) : null}
      {entry?.stale ? mark('stale', t('computed.staleMark')) : null}
      {failed
        ? mark(
            'error',
            t('computed.error'),
            t(`formula:error.${failed}`, { defaultValue: t('computed.error') }),
          )
        : null}
    </>
  );
}

/** Explains below a block, once, the marks of the values it shows. */
export function ComputedNotes({ entries }: { entries: readonly (ComputedEntry | undefined)[] }) {
  const { t } = useTranslation('records');
  const partial = entries.some((e) => e?.partial);
  const stale = entries.some((e) => e?.stale);
  if (!partial && !stale) return null;
  return (
    <p
      data-slot="computed-notes"
      className="flex flex-wrap gap-x-3 text-muted-foreground text-[13px]"
    >
      {partial ? <span>{t('computed.partial')}</span> : null}
      {stale ? <span>{t('computed.stale')}</span> : null}
    </p>
  );
}

/** The period of the new reads while a field is being calculated. */
export const FILLING_RETRY_MS = 5_000;

/**
 * "Being calculated", in place of an error: asks `onRetry` every five seconds while it is shown
 * and the page is in front. `short` for a total; `children` are the buttons that take a sort or a filter away.
 */
export function Filling({
  onRetry,
  short,
  children,
}: {
  onRetry(): void;
  short?: boolean;
  children?: ReactNode;
}) {
  const { t } = useTranslation('records');
  const retry = useRef(onRetry);
  useEffect(() => {
    retry.current = onRetry;
  });
  useEffect(() => {
    const timer = setInterval(() => {
      // A page in the background asks nothing, as the runtime's own polling.
      if (document.visibilityState !== 'hidden') retry.current();
    }, FILLING_RETRY_MS);
    return () => clearInterval(timer);
  }, []);
  if (short) {
    return (
      <span data-slot="computed-filling" className="text-muted-foreground">
        {t('computed.fillingShort')}
        {children}
      </span>
    );
  }
  return (
    <p role="status" data-slot="list-filling" className="text-muted-foreground text-sm">
      {t('computed.filling')}
      {children}
    </p>
  );
}
