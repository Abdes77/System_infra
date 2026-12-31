// Finds one record of a type by its name: a combobox over the record store, 20 rows, with the
// listbox keys (arrows, Enter, Escape). Built like the reference picker of `FieldInput.tsx`, for a
// screen that has no field.

import type { ResolvedRecordType } from '@erp/config';
import { useTranslation } from '@erp/i18n';
import { Button, Input } from '@erp/ui';
import { type FocusEvent, useEffect, useId, useRef, useState } from 'react';
import { useLabels, useRecords } from '../hooks.ts';

const ROWS = 20;

export interface RecordSearchProps {
  typeId: string;
  /** The record types the person sees (`usePageScope().recordTypes`): they name the label field. */
  recordTypes: readonly ResolvedRecordType[];
  /** The id of the chosen record. */
  value: string | null;
  onChange(recordId: string | null): void;
  label: string;
}

export function RecordSearch({ typeId, recordTypes, value, onChange, label }: RecordSearchProps) {
  const { t } = useTranslation(['print', 'records']);
  const id = useId();
  const [open, setOpen] = useState(false);
  /** What was typed; null while the field shows the chosen record. */
  const [typed, setTyped] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const current = useRef<HTMLDivElement>(null);

  const labelFieldId = recordTypes.find((type) => type.id === typeId)?.labelFieldId;
  const term = (typed ?? '').trim();
  const records = useRecords({
    typeId,
    limit: ROWS,
    ...(term && labelFieldId
      ? {
          filter: {
            v: 1 as const,
            root: {
              op: 'contains' as const,
              left: { field: labelFieldId },
              right: { value: term },
            },
          },
        }
      : {}),
  });
  // `loadMore` is never called, so these are the first 20.
  const rows = records.rows;
  const { status, labels } = useLabels(typeId, [
    ...(value === null ? [] : [value]),
    ...rows.map((row) => row.id),
  ]);
  // A record the person may read but not name is never shown by its id.
  const nameOf = (recordId: string) =>
    labels[recordId] || (status === 'pending' ? '' : t('print:preview.unnamed'));

  const listed = open && rows.length > 0;
  const at = listed ? Math.min(active, rows.length - 1) : -1;
  const optionId = (index: number) => `${id}-option-${index}`;

  useEffect(() => {
    current.current?.scrollIntoView?.({ block: 'nearest' });
  }, [at]);

  // Escape closes the list only, not a dialog around it. A dialog hears the key on the document
  // before any handler of the field, so it is caught one step earlier, on the window.
  useEffect(() => {
    if (!open) return;
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing) return;
      const target = event.target as Node | null;
      if (target !== input.current && !popup.current?.contains(target)) return;
      event.preventDefault();
      event.stopPropagation();
      input.current?.focus();
      setOpen(false);
      setTyped(null);
    };
    window.addEventListener('keydown', onEscape, { capture: true });
    return () => window.removeEventListener('keydown', onEscape, { capture: true });
  }, [open]);

  const show = () => {
    setActive(0);
    setOpen(true);
  };
  const close = () => {
    setOpen(false);
    setTyped(null);
  };
  /** Closes when the focus goes anywhere but to the field or into the list. */
  const leave = ({ relatedTarget }: FocusEvent) => {
    if (relatedTarget !== input.current && !popup.current?.contains(relatedTarget)) close();
  };
  const pick = (recordId: string | null) => {
    close();
    onChange(recordId);
  };

  return (
    <div
      data-slot="record-search"
      className="relative flex w-full flex-col gap-1.5"
      style={{ maxWidth: '23.75rem' }}
    >
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <div className="flex items-center gap-2">
        <Input
          ref={input}
          id={id}
          role="combobox"
          autoComplete="off"
          aria-expanded={listed}
          aria-controls={listed ? `${id}-list` : undefined}
          aria-autocomplete="list"
          aria-activedescendant={at >= 0 ? optionId(at) : undefined}
          className="bg-card max-sm:h-11"
          placeholder={t('records:field.search')}
          value={typed ?? (value === null ? '' : nameOf(value))}
          onClick={(event) => {
            // The name of the chosen record is replaced by what is typed next.
            if (typed === null) event.currentTarget.select();
            if (!open) show();
          }}
          onBlur={leave}
          onChange={(event) => {
            setTyped(event.target.value);
            show();
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault();
              if (!open) show();
              else if (rows.length > 0) {
                const step = event.key === 'ArrowDown' ? 1 : -1;
                setActive((at + step + rows.length) % rows.length);
              }
            } else if (event.key === 'Enter') {
              const row = rows[at];
              if (!row) return;
              event.preventDefault();
              pick(row.id);
            }
          }}
        />
        {value === null ? null : (
          <Button
            type="button"
            variant="outline"
            className="max-sm:h-11"
            onClick={() => {
              pick(null);
              input.current?.focus();
            }}
          >
            {t('records:field.clear')}
          </Button>
        )}
      </div>
      <div
        ref={popup}
        hidden={!open}
        className="absolute inset-x-0 top-full z-10 mt-1 max-h-72 overflow-auto rounded-md border bg-popover text-popover-foreground shadow-md"
      >
        {listed ? (
          <div id={`${id}-list`} role="listbox" aria-label={label}>
            {rows.map((row, index) => (
              // biome-ignore lint/a11y/useKeyWithClickEvents: the keys are read on the field
              <div
                key={row.id}
                ref={index === at ? current : undefined}
                id={optionId(index)}
                role="option"
                tabIndex={-1}
                aria-selected={row.id === value}
                data-active={index === at ? '' : undefined}
                className="flex min-h-9 cursor-pointer items-center px-3 py-1.5 text-sm hover:bg-accent data-active:bg-accent max-sm:min-h-11"
                // The focus stays on the field.
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => pick(row.id)}
              >
                {nameOf(row.id)}
              </div>
            ))}
          </div>
        ) : null}
        <SearchState
          status={records.status}
          count={rows.length}
          more={records.hasMore}
          onRetry={() => {
            input.current?.focus();
            void records.refetch();
          }}
          onBlur={leave}
        />
      </div>
    </div>
  );
}

/** What stands under the options: loading, nothing found, more than shown, or the failure. */
function SearchState({
  status,
  count,
  more,
  onRetry,
  onBlur,
}: {
  status: 'pending' | 'success' | 'error';
  count: number;
  more: boolean;
  onRetry(): void;
  onBlur(event: FocusEvent): void;
}) {
  const { t } = useTranslation(['print', 'records']);
  if (status === 'error' && count === 0) {
    return (
      <div className="flex flex-col items-start gap-2 p-3">
        <p role="alert" className="text-sm">
          {t('print:preview.searchFailed')}
        </p>
        <Button
          type="button"
          variant="outline"
          className="max-sm:h-11"
          onClick={onRetry}
          onBlur={onBlur}
        >
          {t('print:preview.tryAgain')}
        </Button>
      </div>
    );
  }
  let text = '';
  if (status === 'pending') text = t('records:field.loading');
  else if (count === 0) text = t('records:field.noMatches');
  else if (more) text = t('print:preview.searchMore');
  return (
    <p role="status" className="px-3 py-2 text-sm text-muted-foreground empty:hidden">
      {text}
    </p>
  );
}
