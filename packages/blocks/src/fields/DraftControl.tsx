// The control behind most inputs of `FieldInput`: a text the model checks at every edit.
import { useTranslation } from '@erp/i18n';
import {
  normalizeValue,
  type FieldValue as StoredValue,
  type ValueIssueCode,
} from '@erp/records/model';
import { type Ref, useEffect, useId, useImperativeHandle, useRef, useState } from 'react';
import type { FieldInputProps } from './FieldInput.tsx';
import { sameValue } from './format.ts';

/** The look of a plain control of `FieldInput`. */
export const CONTROL =
  'border-input bg-background w-full rounded-md border px-3 py-1.5 text-sm aria-invalid:border-destructive';

/** What a typed text stands for, before the model checks it. */
export type Parse = (draft: string) => unknown;

/** Reads the typed text again: it stays as typed, and an empty text reports nothing. */
export type Reread = (parse: Parse) => void;

/** A control whose edit is a string that the model then checks: the draft stays as typed. */
export function DraftControl(
  props: FieldInputProps & {
    kind: 'input' | 'textarea';
    inputType?: string;
    format(v: StoredValue | null | undefined): string;
    parse: Parse;
    /** Words of its own for a refused draft; else the message of the issue code. */
    explain?(draft: string): string | null;
    inputMode?: 'numeric' | 'decimal' | 'tel' | 'email' | 'url';
    dir?: 'ltr';
    /** Filled with a function that reads the text as it stands again, with another `parse`. */
    reread?: Ref<Reread>;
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

  const edit = (next: string, read: Parse = parse) => {
    setDraft(next);
    const r = normalizeValue(field, read(next));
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
  useImperativeHandle(props.reread, () => (read: Parse) => {
    if (draft.trim() !== '') edit(draft, read);
  });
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
          {props.explain?.(draft) ?? t(`issue.${issue}`)}
        </span>
      )}
    </span>
  );
}
