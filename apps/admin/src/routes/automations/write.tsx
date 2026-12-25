// "Write a version": a drawer filled with the parts of the version that is open, one field per
// part by its kind. The server judges the content; a refused part says why at its field.
import type {
  AutomationPart,
  AutomationPartValue,
  AutomationVersionHead,
} from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import { Button, Input, Switch, Textarea } from '@erp/ui';
import { useRef, useState } from 'react';
import { issuesOf } from '../../api';
import { ChoiceRow, Field, FormDrawer, issueKeys, issueText } from '../../views/page-parts';
import { usePartNames } from './parts';
import { useWrite } from './queries';

/** What a field holds: a number is kept as typed. */
type Typed = string | boolean | string[];

function typedFrom(part: AutomationPart, value: AutomationPartValue | undefined): Typed {
  switch (part.kind) {
    case 'text':
      return typeof value === 'string' ? value : '';
    case 'texts':
      return Array.isArray(value) ? [...(value as string[])] : [];
    case 'number':
      return typeof value === 'number' ? String(value) : '';
    case 'choice':
      return typeof value === 'string' ? value : (part.of[0] ?? '');
    case 'switch':
      return value === true;
  }
}

/** A number field left empty or unreadable is sent as typed, so the server refuses its kind. */
function sentFrom(part: AutomationPart, typed: Typed): unknown {
  if (part.kind !== 'number') return typed;
  const text = String(typed).trim();
  return text !== '' && Number.isFinite(Number(text)) ? Number(text) : text;
}

export function WriteDrawer({
  open,
  automationKey,
  basedOn,
  parts,
  content,
  onClose,
  onWritten,
}: {
  open: boolean;
  automationKey: string;
  basedOn: number;
  parts: readonly AutomationPart[];
  content: Record<string, AutomationPartValue>;
  onClose: () => void;
  onWritten: (written: AutomationVersionHead & { existed: boolean }) => void;
}) {
  const { t } = useTranslation('admin');
  const names = usePartNames(automationKey, parts);
  const write = useWrite();
  // Taken when the drawer opens: a later refresh does not change what is being written.
  const [opened] = useState(() =>
    Object.fromEntries(parts.map((part) => [part.key, typedFrom(part, content[part.key])])),
  );
  const [typed, setTyped] = useState<Record<string, Typed>>(opened);

  const codes: Record<string, string[]> = {};
  const others: string[] = [];
  for (const { path, code } of write.isError ? issuesOf(write.error) : []) {
    const part = path.startsWith('content.') ? path.slice('content.'.length) : '';
    if (parts.some((p) => p.key === part)) codes[part] = [...(codes[part] ?? []), code];
    else others.push(code);
  }
  const words = (keys: string[]) => t(keys, { defaultValue: '' });
  const errorOf = (part: string) =>
    codes[part]?.map((code) => words(issueKeys('automations', code))).join(' ');
  const problem = !write.isError ? null : issuesOf(write.error).length > 0 ? (
    <>
      <p className="m-0">{t('pageParts.issue.check')}</p>
      {others.map((code) => (
        <p key={code} className="m-0">
          {words(issueKeys('automations', code))}
        </p>
      ))}
    </>
  ) : (
    words(issueText('automations', write.error).problem ?? [])
  );

  return (
    <FormDrawer
      open={open}
      title={t('automations.writing.title', { number: basedOn })}
      dirty={JSON.stringify(typed) !== JSON.stringify(opened)}
      busy={write.isPending}
      problem={problem}
      onClose={onClose}
      onSubmit={() =>
        write.mutate(
          {
            key: automationKey,
            basedOn,
            content: Object.fromEntries(
              parts.map((part) => [part.key, sentFrom(part, typed[part.key] as Typed)]),
            ),
          },
          { onSuccess: onWritten },
        )
      }
    >
      {parts.map((part) => (
        <PartField
          key={part.key}
          part={part}
          name={names.name(part.key)}
          purpose={names.purpose(part.key)}
          value={typed[part.key] as Typed}
          error={errorOf(part.key)}
          onChange={(value) => setTyped((now) => ({ ...now, [part.key]: value }))}
        />
      ))}
    </FormDrawer>
  );
}

type PartFieldProps = {
  part: AutomationPart;
  name: string;
  purpose: string;
  value: Typed;
  error: string | undefined;
  onChange: (value: Typed) => void;
};

const help = (...words: string[]) => words.filter(Boolean).join(' ');

function PartField(props: PartFieldProps) {
  const { part, name, purpose, value, error, onChange } = props;
  const { t } = useTranslation('admin');
  const id = `part-${part.key}`;
  switch (part.kind) {
    case 'text':
      return (
        <Field
          id={id}
          label={name}
          error={error}
          help={help(
            purpose,
            t('automations.writing.count', { count: String(value).length, max: part.maxChars }),
          )}
        >
          {(control) => (
            <Textarea
              {...control}
              rows={part.maxChars > 600 ? 10 : 4}
              value={String(value)}
              onChange={(event) => onChange(event.target.value)}
            />
          )}
        </Field>
      );
    case 'texts':
      return <TextsField {...props} part={part} />;
    case 'number':
      return (
        <Field
          id={id}
          label={name}
          error={error}
          help={help(
            purpose,
            t('automations.writing.range', {
              min: part.min,
              max: part.max,
              decimals: part.decimals,
            }),
          )}
        >
          {(control) => (
            <Input
              {...control}
              type="number"
              min={part.min}
              max={part.max}
              step={10 ** -part.decimals}
              value={String(value)}
              onChange={(event) => onChange(event.target.value)}
            />
          )}
        </Field>
      );
    case 'choice':
      return (
        <Field id={id} label={name} error={error} help={purpose || undefined}>
          {(control) => (
            <select
              {...control}
              value={String(value)}
              onChange={(event) => onChange(event.target.value)}
              className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm aria-invalid:border-destructive"
            >
              {part.of.includes(String(value)) ? null : <option>{String(value)}</option>}
              {part.of.map((choice) => (
                <option key={choice} value={choice}>
                  {choice}
                </option>
              ))}
            </select>
          )}
        </Field>
      );
    case 'switch':
      return (
        <div className="flex flex-col gap-1" data-field={id}>
          <ChoiceRow
            control={
              <Switch
                checked={value === true}
                onCheckedChange={(on) => onChange(on)}
                aria-labelledby={`${id}-name`}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? `${id}-error` : undefined}
              />
            }
          >
            <span id={`${id}-name`} className="block font-semibold">
              {name}
            </span>
            {purpose ? <span className="block text-muted-foreground">{purpose}</span> : null}
          </ChoiceRow>
          {error ? (
            <p id={`${id}-error`} role="alert" className="m-0 text-[13px] text-destructive">
              {error}
            </p>
          ) : null}
        </div>
      );
  }
}

/** A list: one field per item, with buttons to add and to take away. */
function TextsField({
  part,
  name,
  purpose,
  value,
  error,
  onChange,
}: PartFieldProps & { part: AutomationPart & { kind: 'texts' } }) {
  const { t } = useTranslation('admin');
  const id = `part-${part.key}`;
  const items = value as string[];
  // Each row keeps its number while others are added or removed.
  const next = useRef(items.length);
  const [rows, setRows] = useState(() => items.map((_, at) => at));
  const add = useRef<HTMLButtonElement>(null);
  const told = (first: boolean) =>
    first && error ? { 'aria-invalid': true as const, 'aria-describedby': `${id}-error` } : {};
  return (
    <fieldset className="flex min-w-0 flex-col gap-2" data-field={id}>
      <legend className="mb-1 text-sm font-semibold">{name}</legend>
      <p className="m-0 text-[13px] text-muted-foreground">
        {help(purpose, t('automations.writing.items', { count: items.length, max: part.maxItems }))}
      </p>
      {items.map((item, at) => (
        <div key={rows[at]} className="flex flex-col items-start gap-1">
          <Textarea
            {...told(at === 0)}
            aria-label={t('automations.writing.item', { name, number: at + 1 })}
            rows={2}
            value={item}
            onChange={(event) =>
              onChange(items.map((old, n) => (n === at ? event.target.value : old)))
            }
          />
          <span className="text-[13px] text-muted-foreground">
            {t('automations.writing.count', { count: item.length, max: part.maxChars })}
          </span>
          <Button
            type="button"
            variant="ghost"
            aria-label={t('automations.writing.remove', { name, number: at + 1 })}
            onClick={() => {
              // The button goes away with its row; the focus stays in the list.
              add.current?.focus();
              setRows(rows.filter((_, n) => n !== at));
              onChange(items.filter((_, n) => n !== at));
            }}
          >
            {t('automations.writing.removeShort')}
          </Button>
        </div>
      ))}
      <Button
        ref={add}
        type="button"
        variant="outline"
        className="w-fit"
        aria-label={t('automations.writing.add', { name })}
        data-invalid={items.length === 0 && error ? true : undefined}
        aria-describedby={items.length === 0 && error ? `${id}-error` : undefined}
        onClick={() => {
          setRows([...rows, next.current++]);
          onChange([...items, '']);
        }}
      >
        {t('automations.writing.addShort')}
      </Button>
      {error ? (
        <p id={`${id}-error`} role="alert" className="m-0 text-[13px] text-destructive">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}
