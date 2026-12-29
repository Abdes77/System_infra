// Which value of a row of the answer goes into which field: "from" (a pointer inside a row, or a
// column head) to a field, and for an amount its two parts.

import { DATA_SOURCE_PATH_MAX } from '@erp/config';
import { newId } from '@erp/db/id';
import { text, useTranslation } from '@erp/i18n';
import { Button, Input, Label } from '@erp/ui';
import { SELECT_CLASS } from '@erp/ui/page-parts';
import { useEffect, useId, useRef } from 'react';
import {
  type Errors,
  fillable,
  type MapRow,
  type RecordType,
  rowOf,
  targetOf,
} from './schedule-form';

const ERROR = 'm-0 text-[13px] text-destructive';

/** The most entries one import fills (`IMPORT_MAPPING_MAX` of the contract). */
export const MAPPING_MAX = 100;

export function Mapping({
  type,
  rows,
  csv,
  errors,
  onChange,
}: {
  type: RecordType | undefined;
  rows: readonly MapRow[];
  csv: boolean;
  errors: Errors;
  /** `changed`: the places whose refusal no longer stands. */
  onChange: (rows: MapRow[], changed: string[]) => void;
}) {
  const { t, i18n } = useTranslation('imports');
  const lang = i18n.language;
  const id = useId();
  const box = useRef<HTMLFieldSetElement>(null);
  /** The entry whose first box takes the focus once it is drawn. */
  const focusAt = useRef<number | null>(null);

  useEffect(() => {
    if (focusAt.current === null) return;
    box.current?.querySelectorAll<HTMLInputElement>('[data-from]')[focusAt.current]?.focus();
    focusAt.current = null;
  });

  const options = (type?.fields ?? []).filter(fillable).flatMap((f) => {
    const name = text(f.name, lang);
    return f.type === 'money'
      ? [
          { value: f.id, label: t('editor.amountOf', { field: name }) },
          { value: targetOf(f.id, 'currency'), label: t('currencyOf', { field: name }) },
        ]
      : [{ value: f.id, label: name }];
  });
  /** A stored target that is not offered is not dropped: it stays under the name the reader knows. */
  const other = (target: string) => {
    if (target === '' || options.some((o) => o.value === target)) return null;
    const [fieldId, part] = target.split(':');
    const field = type?.fields.find((f) => f.id === fieldId);
    const name = field ? text(field.name, lang) : null;
    if (name === null) return { value: target, label: t('unseenField') };
    return { value: target, label: part ? t('currencyOf', { field: name }) : name };
  };
  const set = (at: number, row: MapRow, place: 'from' | 'field') =>
    onChange(
      rows.map((r, i) => (i === at ? row : r)),
      [`mapping.${row.uid}.${place}`],
    );

  return (
    <fieldset ref={box} className="m-0 flex min-w-0 flex-col gap-3 border-0 p-0">
      <legend className="mb-1 p-0 text-sm font-bold">{t('editor.mapping')}</legend>
      <p className="m-0 text-[13px] text-muted-foreground">
        {t(csv ? 'editor.mappingCsv' : 'editor.mappingJson')}
      </p>
      {rows.map((row, at) => {
        const n = at + 1;
        const fromError = errors[`mapping.${row.uid}.from`];
        const fieldError = errors[`mapping.${row.uid}.field`];
        const extra = other(row.target);
        const fieldId = row.target.split(':')[0];
        const amount = type?.fields.find((f) => f.id === fieldId)?.type === 'money';
        const base = `${id}-${row.uid}`;
        return (
          <div key={row.uid} data-slot="mapping-row" className="flex flex-col gap-1.5">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="flex min-w-0 flex-col gap-1.5">
                <Label htmlFor={`${base}-from`}>{t('editor.from', { n })}</Label>
                <Input
                  id={`${base}-from`}
                  data-from
                  maxLength={DATA_SOURCE_PATH_MAX}
                  dir="ltr"
                  autoComplete="off"
                  spellCheck={false}
                  value={row.from}
                  aria-invalid={fromError ? true : undefined}
                  aria-describedby={fromError ? `${base}-from-error` : undefined}
                  onChange={(e) => set(at, { ...row, from: e.target.value }, 'from')}
                />
              </div>
              <div className="flex min-w-0 flex-col gap-1.5">
                <Label htmlFor={`${base}-field`}>{t('editor.field', { n })}</Label>
                <select
                  id={`${base}-field`}
                  data-field
                  className={SELECT_CLASS}
                  value={row.target}
                  aria-invalid={fieldError ? true : undefined}
                  aria-describedby={fieldError ? `${base}-field-error` : undefined}
                  onChange={(e) => set(at, { ...row, target: e.target.value }, 'field')}
                >
                  <option value="">{t('editor.choose')}</option>
                  {extra ? <option value={extra.value}>{extra.label}</option> : null}
                  {options.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {fromError ? (
              <p id={`${base}-from-error`} role="alert" className={ERROR}>
                {t(fromError)}
              </p>
            ) : null}
            {fieldError ? (
              <p id={`${base}-field-error`} role="alert" className={ERROR}>
                {t(fieldError)}
              </p>
            ) : null}
            {amount && !row.target.includes(':') ? (
              <p className="m-0 text-[13px] text-muted-foreground">{t('editor.amountHint')}</p>
            ) : null}
            {rows.length > 1 ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="self-start"
                aria-label={t('editor.removeRow', { n })}
                onClick={() => {
                  focusAt.current = Math.max(0, at - 1);
                  onChange(
                    rows.filter((r) => r.uid !== row.uid),
                    Object.keys(errors).filter((k) => k.startsWith('mapping.')),
                  );
                }}
              >
                {t('editor.remove')}
              </Button>
            ) : null}
          </div>
        );
      })}
      {rows.length < MAPPING_MAX ? (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="self-start"
          onClick={() => {
            focusAt.current = rows.length;
            onChange([...rows, rowOf(newId())], []);
          }}
        >
          {t('editor.addRow')}
        </Button>
      ) : null}
    </fieldset>
  );
}
