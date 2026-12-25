// The input of one field, whatever the field type. It reports the stored form of the value
// (`normalizeValue` of `@erp/records/model`); a value the model refuses is not reported, the
// refusal is shown as a message from the `records` catalog instead.
import { text as pickText, useTranslation } from '@erp/i18n';
import {
  normalizeValue,
  type FieldValue as StoredValue,
  type ValueIssueCode,
} from '@erp/records/model';
import { useEffect, useId, useRef, useState } from 'react';
import { hasPeople, hasUnits, useLabels, usePageScope, useRecords } from '../hooks.ts';
import { FieldValue } from './FieldValue.tsx';
import {
  instantToLocalInput,
  localInputToInstant,
  majorToMinor,
  minorToMajor,
  sameValue,
  type WidgetField,
} from './format.ts';
import { UnitOff, UnitPicker } from './UnitPicker.tsx';
import { UserPicker } from './UserPicker.tsx';

export interface FieldInputProps {
  field: WidgetField;
  /** The stored value; `null` or `undefined` when the field has none. */
  value: StoredValue | null | undefined;
  /** Called with the stored form of a valid edit; `null` clears the field. */
  onChange(value: StoredValue | null): void;
  /** Called when an edit is refused; `null` when the input is valid again. */
  onIssue?(code: ValueIssueCode | null): void;
  /** Money: the currency of the field; else that of the current value, else `DEFAULT_CURRENCY`. */
  currency?: string;
  readOnly?: boolean;
  disabled?: boolean;
  /** Id of the control, for a label's `htmlFor`. */
  id?: string;
  /** `orgUnit`: the control's name where no `<label>` points at it. */
  label?: string;
  /** Ids of messages about the value, for the control's `aria-describedby`. */
  describedBy?: string;
}

export const DEFAULT_CURRENCY = 'USD';

const CONTROL =
  'border-input bg-background w-full rounded-md border px-3 py-1.5 text-sm aria-invalid:border-destructive';

type Parse = (draft: string) => unknown;

/** A control whose edit is a string that the model then checks: the draft stays as typed. */
function DraftControl(
  props: FieldInputProps & {
    kind: 'input' | 'textarea';
    inputType?: string;
    format(v: StoredValue | null | undefined): string;
    parse: Parse;
    inputMode?: 'numeric' | 'decimal' | 'tel' | 'email' | 'url';
    dir?: 'ltr';
  },
) {
  const { field, value, onChange, onIssue, format, parse } = props;
  const { t } = useTranslation('records');
  const auto = useId();
  const id = props.id ?? auto;
  const [draft, setDraft] = useState(() => format(value));
  const [issue, setIssue] = useState<ValueIssueCode | null>(null);
  const last = useRef<StoredValue | null | undefined>(value);
  // An outside change (not the echo of an edit) replaces the draft.
  useEffect(() => {
    if (!sameValue(value, last.current)) {
      last.current = value;
      setDraft(format(value));
      setIssue(null);
      onIssue?.(null);
    }
  }, [value, format, onIssue]);

  const edit = (next: string) => {
    setDraft(next);
    const r = normalizeValue(field, parse(next));
    if (r.ok) {
      last.current = r.value;
      setIssue(null);
      onIssue?.(null);
      onChange(r.value);
    } else {
      setIssue(r.code);
      onIssue?.(r.code);
    }
  };
  const shared = {
    id,
    value: draft,
    disabled: props.disabled,
    dir: props.dir,
    className: CONTROL,
    'aria-invalid': issue ? true : undefined,
    'aria-describedby': issue ? `${id}-issue ${props.describedBy ?? ''}` : props.describedBy,
    required: field.required,
  };
  return (
    <span className="flex flex-col gap-1" data-slot="field-input" data-type={field.type}>
      {props.kind === 'textarea' ? (
        <textarea {...shared} rows={4} onChange={(e) => edit(e.target.value)} />
      ) : (
        <input
          {...shared}
          type={props.inputType ?? 'text'}
          inputMode={props.inputMode}
          onChange={(e) => edit(e.target.value)}
        />
      )}
      {issue && (
        <span id={`${id}-issue`} role="alert" className="text-destructive text-xs">
          {t(`issue.${issue}`)}
        </span>
      )}
    </span>
  );
}

const asText = (v: StoredValue | null | undefined) => (typeof v === 'string' ? v : '');
const asNumber = (v: StoredValue | null | undefined) => (typeof v === 'number' ? String(v) : '');
const identity: Parse = (s) => s;
const toNumber: Parse = (s) => (s.trim() === '' ? null : Number(s));

function MoneyControl(props: FieldInputProps) {
  const current =
    props.value && typeof props.value === 'object' && !Array.isArray(props.value)
      ? props.value
      : null;
  const currency = props.currency ?? current?.currency ?? DEFAULT_CURRENCY;
  const format = (v: StoredValue | null | undefined) =>
    v && typeof v === 'object' && !Array.isArray(v) ? minorToMajor(v.amount, v.currency) : '';
  const parse: Parse = (s) => {
    const amount = majorToMinor(s, currency);
    return amount === null ? null : { amount, currency };
  };
  return (
    <span className="flex items-center gap-2" data-slot="money-input">
      <DraftControl
        {...props}
        kind="input"
        inputMode="decimal"
        dir="ltr"
        format={format}
        parse={parse}
      />
      <span className="text-muted-foreground text-sm">{currency}</span>
    </span>
  );
}

/** Reports a chosen value: its stored form, or why the model refuses it. */
function report(props: FieldInputProps, next: unknown): boolean {
  const r = normalizeValue(props.field, next);
  if (r.ok) {
    props.onIssue?.(null);
    props.onChange(r.value);
  } else props.onIssue?.(r.code);
  return r.ok;
}

function ChoiceControl(props: FieldInputProps) {
  const { field, value } = props;
  const { t, i18n } = useTranslation('records');
  const auto = useId();
  const id = props.id ?? auto;
  const label = (o: NonNullable<WidgetField['options']>[number]) =>
    o.label ? pickText(o.label, i18n.language) || o.id : o.id;
  const options = field.options ?? [];
  if (field.type === 'choice') {
    return (
      <select
        id={id}
        data-slot="field-input"
        data-type="choice"
        className={CONTROL}
        aria-describedby={props.describedBy}
        disabled={props.disabled}
        required={field.required}
        value={typeof value === 'string' ? value : ''}
        onChange={(e) => report(props, e.target.value)}
      >
        <option value="">{t('field.noChoice')}</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {label(o)}
          </option>
        ))}
      </select>
    );
  }
  const chosen = Array.isArray(value) ? value : [];
  return (
    <fieldset
      id={id}
      data-slot="field-input"
      data-type="multiChoice"
      className="flex flex-col gap-1"
      aria-describedby={props.describedBy}
      disabled={props.disabled}
    >
      {options.map((o) => (
        <label key={o.id} className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            value={o.id}
            checked={chosen.includes(o.id)}
            onChange={(e) => {
              const next = e.target.checked ? [...chosen, o.id] : chosen.filter((x) => x !== o.id);
              report(props, next);
            }}
          />
          {label(o)}
        </label>
      ))}
    </fieldset>
  );
}

const PICKER_LIMIT = 20;

function ReferenceControl(props: FieldInputProps) {
  const { field, value } = props;
  const { t } = useTranslation('records');
  const auto = useId();
  const id = props.id ?? auto;
  const typeId = field.targetTypeId ?? '';
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);
  const { recordTypes } = usePageScope();
  const labelFieldId = recordTypes.find((rt) => rt.id === typeId)?.labelFieldId;
  const term = search.trim();
  const records = useRecords({
    typeId,
    limit: PICKER_LIMIT,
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
  const selected = typeof value === 'string' ? value : null;
  const ids = [...(selected ? [selected] : []), ...records.rows.map((r) => r.id)];
  const { labels } = useLabels(typeId, ids);
  const pick = (next: string | null) => {
    if (report(props, next)) {
      setOpen(false);
      setSearch('');
    }
  };
  return (
    <span className="relative flex flex-col gap-1" data-slot="field-input" data-type="reference">
      <span className="flex items-center gap-2">
        <input
          id={id}
          type="search"
          role="combobox"
          aria-expanded={open}
          aria-controls={`${id}-list`}
          aria-describedby={props.describedBy}
          className={CONTROL}
          disabled={props.disabled}
          placeholder={selected ? (labels[selected] ?? selected) : t('field.search')}
          value={search}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setSearch(e.target.value);
            setOpen(true);
          }}
        />
        {selected && (
          <button
            type="button"
            className="text-sm underline"
            disabled={props.disabled}
            onClick={() => pick(null)}
          >
            {t('field.clear')}
          </button>
        )}
      </span>
      {selected && !open && (
        <span className="text-sm" data-slot="reference-selected">
          {labels[selected] ?? selected}
        </span>
      )}
      {open && (
        <div
          id={`${id}-list`}
          role="listbox"
          className="bg-popover absolute inset-x-0 top-full z-10 max-h-60 overflow-auto rounded-md border"
        >
          {records.status === 'pending' && (
            <div className="text-muted-foreground px-3 py-1.5 text-sm">{t('field.loading')}</div>
          )}
          {records.status === 'success' && records.rows.length === 0 && (
            <div className="text-muted-foreground px-3 py-1.5 text-sm">{t('field.noMatches')}</div>
          )}
          {records.rows.map((r) => (
            <div
              key={r.id}
              role="option"
              aria-selected={r.id === selected}
              tabIndex={-1}
              className="hover:bg-accent cursor-pointer px-3 py-1.5 text-sm"
              onClick={() => pick(r.id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') pick(r.id);
              }}
            >
              {labels[r.id] ?? r.id}
            </div>
          ))}
        </div>
      )}
    </span>
  );
}

export function FieldInput(props: FieldInputProps) {
  const { field, value } = props;
  const people = hasPeople();
  const units = hasUnits();
  if (props.readOnly || field.readonly) return <FieldValue field={field} value={value} />;
  switch (field.type) {
    case 'text':
      return <DraftControl {...props} kind="input" format={asText} parse={identity} />;
    case 'email':
      return (
        <DraftControl
          {...props}
          kind="input"
          inputType="email"
          inputMode="email"
          format={asText}
          parse={identity}
        />
      );
    case 'phone':
      return (
        <DraftControl
          {...props}
          kind="input"
          inputType="tel"
          inputMode="tel"
          dir="ltr"
          format={asText}
          parse={identity}
        />
      );
    case 'url':
      return (
        <DraftControl
          {...props}
          kind="input"
          inputType="url"
          inputMode="url"
          dir="ltr"
          format={asText}
          parse={identity}
        />
      );
    case 'user':
      return people ? (
        <UserPicker {...props} />
      ) : (
        <DraftControl {...props} kind="input" dir="ltr" format={asText} parse={identity} />
      );
    case 'orgUnit':
      // Two components, so that the hook of the picker is never behind a branch.
      return units ? <UnitPicker {...props} /> : <UnitOff {...props} />;
    case 'legalEntity':
      // The company picker (part 14) comes later: the id as plain text, like a user without the
      // people lookup.
      return <DraftControl {...props} kind="input" dir="ltr" format={asText} parse={identity} />;
    case 'longText':
      return <DraftControl {...props} kind="textarea" format={asText} parse={identity} />;
    case 'number':
      return (
        <DraftControl
          {...props}
          kind="input"
          inputMode="decimal"
          dir="ltr"
          format={asNumber}
          parse={toNumber}
        />
      );
    case 'money':
      return <MoneyControl {...props} />;
    case 'date':
      return (
        <DraftControl {...props} kind="input" inputType="date" format={asText} parse={identity} />
      );
    case 'dateTime':
      return (
        <DraftControl
          {...props}
          kind="input"
          inputType="datetime-local"
          format={(v) => (typeof v === 'string' ? instantToLocalInput(v) : '')}
          parse={localInputToInstant}
        />
      );
    case 'boolean':
      return (
        <input
          id={props.id}
          type="checkbox"
          data-slot="field-input"
          data-type="boolean"
          aria-describedby={props.describedBy}
          disabled={props.disabled}
          checked={value === true}
          onChange={(e) => {
            props.onIssue?.(null);
            props.onChange(e.target.checked);
          }}
        />
      );
    case 'choice':
    case 'multiChoice':
      return <ChoiceControl {...props} />;
    case 'reference':
      return <ReferenceControl {...props} />;
  }
}
