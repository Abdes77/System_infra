// The value of a computed field (docs/design/part-07.md 2.21): the stored or computed value as
// `FieldValue` draws it, with a mark when it is partial, being calculated again or in error. Every
// prop it does not know goes on to `FieldValue`.
import { useTranslation } from '@erp/i18n';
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

const SIGNS = { partial: '*', stale: '…', error: '!' } as const;

export function ComputedValue({ entry, loading, error, value, ...rest }: ComputedValueProps) {
  const { t } = useTranslation('records');
  const shown = entry ? entry.value : value;
  const failed = error ?? entry?.error;
  if (loading && !entry && (shown === null || shown === undefined)) {
    return (
      <span data-slot="field-value" data-type={rest.field.type} data-loading="">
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
      className={`ms-1 ${kind === 'error' ? 'text-destructive' : 'text-muted-foreground'}`}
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
