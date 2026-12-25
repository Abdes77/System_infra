// The inputs of a connector's operation as a form, and the rules that turn such a form into JSON
// and back. Shared by the data source editor, the client's imports page and its connections page
// through the entry `@erp/builder/operation-inputs`: this file imports no other file of the
// builder, so that a page of the client does not load the builder with it.
import { type JsonObject, PARAM_PLACEHOLDER } from '@erp/config';
import { useTranslation } from '@erp/i18n';
import { Button, Checkbox, Input, Label, Textarea } from '@erp/ui';
import { useEffect, useId, useRef, useState } from 'react';

/** A setting of a connector or an input of an operation, as `connections.types` gives it. */
export interface InputField {
  name: string;
  type: 'text' | 'url' | 'number' | 'boolean' | 'choice' | 'json';
  /** A catalog key. */
  labelKey: string;
  required?: boolean | undefined;
  /** Required only when another field of the same form holds this value. */
  requiredWhen?: { field: string; equals: string } | undefined;
  options?: readonly string[] | undefined;
  /** The longest text, or the largest number. */
  max?: number | undefined;
  /** An anchored regular-expression source the text must match. */
  pattern?: string | undefined;
}

type Json = JsonObject[string];

// ---------- a form to JSON and back ----------

/** What a form holds for each field: text, or a boolean for a `boolean` field. */
export type FormValues = Record<string, string | boolean>;

/** An empty form for the fields: no text, no tick. */
export function emptyValues(fields: readonly InputField[]): FormValues {
  const values: FormValues = {};
  for (const f of fields) values[f.name] = f.type === 'boolean' ? false : '';
  return values;
}

const isRequired = (f: InputField, values: FormValues): boolean =>
  f.required === true ||
  (f.requiredWhen !== undefined && values[f.requiredWhen.field] === f.requiredWhen.equals);

/** The value a field that is not a `boolean` stands for: none when empty, or a code. */
function readField(
  f: InputField,
  raw: string | boolean | undefined,
): { value?: Json; error?: string } {
  const text = typeof raw === 'string' ? raw.trim() : '';
  if (text === '') return {};
  if (f.type === 'number') {
    const n = Number(text);
    return Number.isFinite(n) ? { value: n } : { error: 'invalid' };
  }
  if (f.type === 'json') {
    try {
      return { value: JSON.parse(text) as Json };
    } catch {
      return { error: 'invalid_json' };
    }
  }
  return { value: text };
}

/**
 * The settings object the form stands for, and a code at each field that cannot be turned into a
 * value (a missing required field, a number that is none, JSON that does not parse). Empty fields
 * are left out, so the server's own defaults apply.
 */
export function settingsFromForm(
  fields: readonly InputField[],
  values: FormValues,
): { settings: JsonObject; errors: Record<string, string> } {
  const settings: JsonObject = {};
  const errors: Record<string, string> = {};
  for (const f of fields) {
    if (f.type === 'boolean') {
      settings[f.name] = values[f.name] === true;
      continue;
    }
    const { value, error } = readField(f, values[f.name]);
    if (error !== undefined) errors[f.name] = error;
    else if (value !== undefined) settings[f.name] = value;
    else if (isRequired(f, values)) errors[f.name] = 'required';
  }
  return { settings, errors };
}

/** What the form shows for one stored value; undefined for a `boolean` that is not stored. */
function shownValue(f: InputField, stored: Json | undefined): string | boolean | undefined {
  if (stored === undefined || stored === null) return f.type === 'boolean' ? undefined : '';
  if (f.type === 'json') return JSON.stringify(stored, null, 2);
  if (typeof stored === 'boolean' && f.type === 'boolean') return stored;
  return typeof stored === 'string' ? stored : JSON.stringify(stored);
}

const ownOf = (value: JsonObject, name: string): Json | undefined =>
  Object.hasOwn(value, name) ? value[name] : undefined;

/**
 * The form of a stored input. A `boolean` the input does not hold has no value here: `inputOf`
 * leaves it out again, so that the server's default stays what counts.
 */
export function inputValues(fields: readonly InputField[], value: JsonObject): FormValues {
  const values: FormValues = {};
  for (const f of fields) {
    const shown = shownValue(f, ownOf(value, f.name));
    if (shown !== undefined) values[f.name] = shown;
  }
  return values;
}

export interface InputOptions {
  /**
   * The input the form was filled from: members no field stands for are kept, and so is the value
   * of a field the person did not change, exactly as it was stored.
   */
  stored?: JsonObject;
  /** The texts may hold `{{param:<name>}}`, whose value is not known yet. */
  params?: boolean;
}

/** The server's rule for a `url`: https, without a name or password, a query or a fragment. */
function isAddress(value: string): boolean {
  if (/[?#]/.test(value)) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.username === '' && url.password === '';
  } catch {
    return false;
  }
}

/** The code of what the server would refuse in a value, or undefined. */
function valueIssue(f: InputField, value: Json, params: boolean): string | undefined {
  if (typeof value === 'number') {
    return f.max !== undefined && value > f.max ? 'too_big' : undefined;
  }
  if (f.type === 'json' || typeof value !== 'string') return undefined;
  if (f.type === 'choice') return f.options?.includes(value) ? undefined : 'choice';
  if (f.max !== undefined && value.length > f.max) return 'too_long';
  if (params && value.search(PARAM_PLACEHOLDER) !== -1) return undefined;
  if (f.type === 'url' && !isAddress(value)) return 'invalid_url';
  if (f.pattern === undefined) return undefined;
  return new RegExp(`^(?:${f.pattern})$`).test(value) ? undefined : 'pattern';
}

/**
 * The input a form stands for, and a code at each field that cannot be turned into a value.
 * Whatever nobody filled in is left out, an untouched `boolean` too.
 */
export function inputOf(
  fields: readonly InputField[],
  values: FormValues,
  { stored = {}, params = false }: InputOptions = {},
): { input: JsonObject; errors: Record<string, string> } {
  const input: JsonObject = { ...stored };
  const errors: Record<string, string> = {};
  for (const f of fields) {
    const raw = values[f.name];
    const kept = ownOf(stored, f.name);
    if (kept !== undefined && raw === shownValue(f, kept) && raw !== '') continue;
    if (f.type === 'boolean') {
      if (typeof raw === 'boolean') input[f.name] = raw;
      continue;
    }
    const { value, error } = readField(f, raw);
    const issue = error ?? (value === undefined ? undefined : valueIssue(f, value, params));
    if (issue !== undefined) errors[f.name] = issue;
    if (value !== undefined) input[f.name] = value;
    else if (error === undefined) {
      // A stored null or empty text the person left alone stays; anything else is taken away.
      if (kept === undefined || raw !== shownValue(f, kept)) delete input[f.name];
      if (isRequired(f, values)) errors[f.name] = 'required';
    }
  }
  return { input, errors };
}

// ---------- the form ----------

/** What is wrong with one input: a code, and the parameter names a text of it may hold. */
export interface InputIssue {
  code: string;
  names?: readonly string[];
}

export interface OperationInputsProps {
  /** `connections.types[].operations[].input`. */
  fields: readonly InputField[];
  value: FormValues;
  onChange(value: FormValues): void;
  /** By the name of the input: a code of `inputOf`, or an issue with its names. */
  issues?: Readonly<Record<string, string | InputIssue>>;
  /** The names a text or JSON input may take a parameter from; absent: nothing about parameters. */
  params?: readonly string[] | undefined;
}

const SELECT_CLASS =
  'h-9 w-full min-w-0 rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive';

export function OperationInputs({
  fields,
  value,
  onChange,
  issues = {},
  params,
}: OperationInputsProps) {
  return (
    <div data-slot="operation-inputs" className="flex flex-col gap-4">
      {fields.map((f) => (
        <OperationInput
          key={f.name}
          field={f}
          required={isRequired(f, value)}
          value={value[f.name]}
          issue={Object.hasOwn(issues, f.name) ? issues[f.name] : undefined}
          params={f.type === 'text' || f.type === 'json' ? params : undefined}
          onChange={(next) => onChange({ ...value, [f.name]: next })}
        />
      ))}
    </div>
  );
}

function OperationInput({
  field,
  required,
  value,
  issue,
  params = [],
  onChange,
}: {
  field: InputField;
  required: boolean;
  value: string | boolean | undefined;
  issue: string | InputIssue | undefined;
  params?: readonly string[] | undefined;
  onChange(value: string | boolean): void;
}) {
  const { t } = useTranslation('datasources');
  const id = useId();
  const box = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  /** The box was used, so its cursor is where the person put it; else a parameter goes to the end. */
  const used = useRef(false);
  /** Where the cursor goes once the inserted text is drawn. */
  const cursor = useRef<number | null>(null);
  const text = typeof value === 'string' ? value : '';
  const label = t(field.labelKey);
  const found = typeof issue === 'string' ? { code: issue } : issue;
  const error =
    found === undefined
      ? undefined
      : t(`editor.input.issue.${found.code}`, {
          defaultValue: t('editor.input.issue.invalid'),
          names: found.names?.join('", "') ?? '',
          max: field.max,
        });
  const common = {
    id,
    'aria-invalid': error !== undefined ? true : undefined,
    'aria-describedby': error !== undefined ? `${id}-error` : undefined,
    'aria-required': required || undefined,
  } as const;

  // The drawn text moves the cursor
  useEffect(() => {
    if (cursor.current === null) return;
    box.current?.focus();
    box.current?.setSelectionRange(cursor.current, cursor.current);
    cursor.current = null;
  }, [text]);

  const insert = (name: string) => {
    const at = used.current ? (box.current?.selectionStart ?? text.length) : text.length;
    const end = used.current ? (box.current?.selectionEnd ?? at) : at;
    const placeholder = `{{param:${name}}}`;
    cursor.current = at + placeholder.length;
    used.current = true;
    const next = text.slice(0, at) + placeholder + text.slice(end);
    if (next !== text) {
      onChange(next);
      return;
    }
    // The same text again draws nothing: the cursor is moved here, not by the next key.
    box.current?.focus();
    box.current?.setSelectionRange(cursor.current, cursor.current);
    cursor.current = null;
  };

  const errorLine =
    error !== undefined ? (
      <p
        id={`${id}-error`}
        role="alert"
        data-slot="field-errors"
        className="m-0 text-sm text-destructive"
      >
        {error}
      </p>
    ) : null;

  if (field.type === 'boolean') {
    return (
      <div data-input={field.name} className="flex flex-col gap-1.5">
        <div className="flex items-center gap-2">
          <Checkbox
            {...common}
            checked={value === true}
            onCheckedChange={(on) => onChange(on === true)}
          />
          <Label htmlFor={id}>{label}</Label>
        </div>
        {errorLine}
      </div>
    );
  }
  const typing = {
    ...common,
    ref: box,
    dir: 'ltr',
    spellCheck: false,
    value: text,
    onFocus: () => {
      used.current = true;
    },
    onChange: (e: { target: { value: string } }) => onChange(e.target.value),
  } as const;
  return (
    <div data-input={field.name} className="flex min-w-0 flex-col gap-1.5">
      <Label htmlFor={id}>
        {label}
        {required ? <span aria-hidden="true"> *</span> : null}
      </Label>
      {field.type === 'choice' ? (
        <select
          {...common}
          className={SELECT_CLASS}
          value={text}
          onChange={(e) => onChange(e.target.value)}
        >
          <option value="">{t('editor.choose')}</option>
          {text !== '' && !field.options?.includes(text) ? (
            <option value={text}>{t('editor.unknown', { key: text })}</option>
          ) : null}
          {(field.options ?? []).map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      ) : field.type === 'json' ? (
        <Textarea {...typing} className="min-h-24 font-mono" />
      ) : (
        <Input
          {...typing}
          type="text"
          inputMode={field.type === 'number' ? 'decimal' : field.type === 'url' ? 'url' : undefined}
          autoComplete="off"
          autoCapitalize="none"
        />
      )}
      {params.length > 0 ? (
        <InsertParameter
          label={label}
          params={params}
          json={field.type === 'json'}
          onInsert={insert}
        />
      ) : null}
      {errorLine}
    </div>
  );
}

/** "Insert parameter": opens the names; one of them goes into the text at the cursor. */
function InsertParameter({
  label,
  params,
  json,
  onInsert,
}: {
  label: string;
  params: readonly string[];
  json: boolean;
  onInsert(name: string): void;
}) {
  const { t } = useTranslation('datasources');
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const id = useId();
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Escape closes the names, as in a menu
    <div
      data-slot="insert-parameter"
      className="flex flex-wrap items-center gap-2"
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !open) return;
        e.stopPropagation();
        setOpen(false);
        opener.current?.focus();
      }}
    >
      <Button
        ref={opener}
        type="button"
        size="sm"
        variant="outline"
        aria-label={t('editor.input.insertInto', { input: label })}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(!open)}
      >
        {t('editor.input.insert')}
      </Button>
      {open ? (
        <ul id={id} className="m-0 flex list-none flex-wrap gap-1 p-0">
          {params.map((name) => (
            <li key={name}>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                data-param={name}
                onClick={() => {
                  setOpen(false);
                  onInsert(name);
                }}
              >
                <bdi>{name}</bdi>
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      {open && json ? (
        <span className="text-xs text-muted-foreground">{t('editor.input.insertJson')}</span>
      ) : null}
    </div>
  );
}
