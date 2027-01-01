// The input of one field, whatever the field type. It reports the stored form of the value
// (`normalizeValue` of `@erp/records/model`); a value the model refuses is not reported, the
// refusal is shown as a message from the `records` catalog instead.
import { text as pickText, useTranslation } from '@erp/i18n';
import {
  normalizeValue,
  type FieldValue as StoredValue,
  type ValueIssueCode,
} from '@erp/records/model';
import { useId } from 'react';
import { hasPeople, hasUnits, usePageScope } from '../hooks.ts';
import { CONTROL, DraftControl, type Parse } from './DraftControl.tsx';
import { FieldValue } from './FieldValue.tsx';
import { instantToLocalInput, localInputToInstant, type WidgetField } from './format.ts';
import { MoneyControl } from './MoneyControl.tsx';
import { RecordPicker } from './RecordPicker.tsx';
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
  /** Money: the currency of a new value; else the workspace's base currency, else `DEFAULT_CURRENCY`. */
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

const asText = (v: StoredValue | null | undefined) => (typeof v === 'string' ? v : '');
const asNumber = (v: StoredValue | null | undefined) => (typeof v === 'number' ? String(v) : '');
const identity: Parse = (s) => s;
const toNumber: Parse = (s) => (s.trim() === '' ? null : Number(s));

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

function ReferenceControl(props: FieldInputProps) {
  const { field, value } = props;
  const auto = useId();
  const { recordTypes } = usePageScope();
  return (
    <RecordPicker
      typeId={field.targetTypeId ?? ''}
      recordTypes={recordTypes}
      value={typeof value === 'string' ? value : null}
      onChange={(next) => report(props, next)}
      id={props.id ?? auto}
      describedBy={props.describedBy}
      disabled={props.disabled}
    />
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
