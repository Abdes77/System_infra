'use client';

// One form field for every kind of setting description. It knows no server, no registry and no
// text of its own. The caller draws the name of the setting:
//   <Label id={`${id}-label`} htmlFor={id}>...</Label><SettingField id={id} ... />
// Nested fields follow the same rule inside: a label with `${childId}-label` for `childId`.
import { ArrowDownIcon, ArrowUpIcon, PlusIcon, Trash2Icon } from 'lucide-react';
import {
  createContext,
  type ReactNode,
  use,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { Switch } from '../ui/switch';
import { Textarea } from '../ui/textarea';
import {
  blankOf,
  DURATION_UNITS,
  type DurationDraft,
  type DurationUnit,
  draftOf,
  fits,
  type MoneyDraft,
  type NullableDraft,
  placesOf,
  // biome-ignore lint/suspicious/noShadowRestrictedNames: the name the step's interface gives.
  valueOf,
} from './draft';
import {
  type ChoiceField,
  type CurrencyDigits,
  isKnownField,
  type ListField,
  type MoneyField,
  type NullableField,
  type NumberField,
  type ObjectField,
  PROBLEM_CODES,
  type ProblemCode,
  type SettingFieldDescription,
  type SettingFieldTexts,
  type SettingProblem,
  type TextField,
} from './types';

export interface SettingFieldProps {
  id: string;
  field: SettingFieldDescription;
  /** Another value replaces what is typed; a new `key` drops unreadable text at the same value. */
  value: unknown;
  /** Called with a value that could be read; unreadable text stays on screen with its problem. */
  onChange(value: unknown): void;
  /** Called when what is typed stops or starts being readable; empty means readable. */
  onShapeChange?(problems: readonly SettingProblem[]): void;
  disabled?: boolean;
  /** What the server refused, by place: clear it in `onChange`, places move when entries do. */
  problems?: readonly SettingProblem[];
  /** The id of a text beside the field that a reader hears with it, such as the setting's help. */
  describedBy?: string | undefined;
  texts: SettingFieldTexts;
  lang: string;
  currencyDigits: CurrencyDigits;
}

// Below `md` every control is at least 44 px high.
const TOUCH = 'max-md:min-h-11';
const TOUCH_ICON = 'max-md:min-h-11 max-md:min-w-11';
const ROW = 'flex items-center gap-2 text-sm max-md:min-h-11';
const GROUP = 'm-0 flex min-w-0 flex-col border-0 p-0';
const PAIR = 'm-0 flex min-w-0 gap-2 border-0 p-0';

interface Shared {
  texts: SettingFieldTexts;
  disabled: boolean;
}

interface NodeProps extends Shared {
  id: string;
  field: SettingFieldDescription;
  draft: unknown;
  onDraft(draft: unknown): void;
  /** Paths are relative to this node. */
  problems: readonly SettingProblem[];
  describedBy?: string | undefined;
  invalid?: boolean | undefined;
}

function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((k) => same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]))
  );
}

const ids = (...parts: (string | false | undefined)[]) =>
  parts.filter(Boolean).join(' ') || undefined;

const below = (problems: readonly SettingProblem[], head: string | number): SettingProblem[] =>
  problems.filter((p) => p.path[0] === head).map((p) => ({ path: p.path.slice(1), code: p.code }));

function Messages({
  id,
  problems,
  texts,
}: {
  id: string;
  problems: readonly SettingProblem[];
  texts: SettingFieldTexts;
}) {
  if (problems.length === 0) return null;
  const known = (code: string): ProblemCode =>
    (PROBLEM_CODES as readonly string[]).includes(code) ? (code as ProblemCode) : 'invalid_value';
  const messages = [...new Set(problems.map((p) => texts.problem(known(p.code))))];
  return (
    <p id={id} role="alert" data-slot="setting-problem" className="m-0 text-sm text-destructive">
      {messages.join(' ')}
    </p>
  );
}

/** The attributes a control takes from its place: description and whether it is refused. */
function marks(props: NodeProps, ...more: (string | false | undefined)[]) {
  const own = props.problems.length > 0;
  return {
    'aria-describedby': ids(props.describedBy, ...more, own && `${props.id}-problem`),
    'aria-invalid': own || props.invalid ? (true as const) : undefined,
  };
}

function withMessages(props: NodeProps, control: ReactNode): ReactNode {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      {control}
      <Messages id={`${props.id}-problem`} problems={props.problems} texts={props.texts} />
    </div>
  );
}

function BooleanNode(props: NodeProps) {
  const checked = props.draft === true;
  return withMessages(
    props,
    // biome-ignore lint/a11y/noLabelWithoutControl: the switch is the control inside.
    <label className={ROW}>
      <Switch
        id={props.id}
        checked={checked}
        disabled={props.disabled}
        onCheckedChange={props.onDraft}
        aria-labelledby={`${props.id}-label`}
        {...marks(props)}
      />
      <span>{checked ? props.texts.on : props.texts.off}</span>
    </label>,
  );
}

const INPUT_MODE = { email: 'email', url: 'url', domain: 'url' } as const;

function TextNode(props: NodeProps & { field: TextField }) {
  const { field } = props;
  const value = props.draft as string;
  const shared = {
    id: props.id,
    value,
    disabled: props.disabled,
    className: TOUCH,
    ...marks(props),
  };
  if (field.multiline) {
    return withMessages(
      props,
      <Textarea {...shared} onChange={(e) => props.onDraft(e.target.value)} />,
    );
  }
  const input = (
    <Input
      {...shared}
      dir={field.format === 'plain' ? undefined : 'ltr'}
      inputMode={INPUT_MODE[field.format as keyof typeof INPUT_MODE]}
      onChange={(e) => props.onDraft(e.target.value)}
    />
  );
  if (field.format !== 'color') return withMessages(props, input);
  return withMessages(
    props,
    <div className="flex items-center gap-2">
      <span
        aria-hidden="true"
        data-slot="setting-swatch"
        className="size-9 shrink-0 rounded-md border border-border"
        style={{ backgroundColor: /^#[0-9a-fA-F]{6}$/.test(value) ? value : undefined }}
      />
      {input}
    </div>,
  );
}

function NumberNode(props: NodeProps & { field: NumberField }) {
  const unit = props.field.unitKey;
  return withMessages(
    props,
    <div className="flex items-center gap-2">
      <Input
        id={props.id}
        className={TOUCH}
        dir="ltr"
        inputMode="decimal"
        value={props.draft as string}
        disabled={props.disabled}
        onChange={(e) => props.onDraft(e.target.value)}
        {...marks(props, unit !== null && `${props.id}-unit`)}
      />
      {unit !== null && (
        <span id={`${props.id}-unit`} className="text-sm text-muted-foreground">
          {props.texts.label(unit)}
        </span>
      )}
    </div>,
  );
}

function Picker({
  value,
  options,
  disabled,
  onPick,
  className,
  ...trigger
}: {
  value: string;
  options: readonly { value: string; label: string }[];
  disabled: boolean;
  onPick(value: string): void;
  className?: string;
  id: string;
  'aria-label'?: string;
  'aria-describedby'?: string | undefined;
  'aria-invalid'?: true | undefined;
}) {
  return (
    <Select
      value={value}
      disabled={disabled}
      // An empty value is never an option; Radix reports one while it closes.
      onValueChange={(next) => next !== '' && onPick(next)}
    >
      <SelectTrigger className={className ?? `w-full ${TOUCH}`} {...trigger}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value} className={TOUCH}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function ChoiceNode(props: NodeProps & { field: ChoiceField }) {
  const { field, id, texts } = props;
  const options = field.options.map((o) => ({ value: o.value, label: texts.label(o.labelKey) }));
  if (!field.multiple) {
    return withMessages(
      props,
      <Picker
        id={id}
        value={props.draft as string}
        options={options}
        disabled={props.disabled}
        onPick={props.onDraft}
        {...marks(props)}
      />,
    );
  }
  const chosen = props.draft as string[];
  return withMessages(
    props,
    <fieldset
      id={id}
      className={`${GROUP} gap-1`}
      aria-labelledby={`${id}-label`}
      {...marks(props)}
    >
      {options.map((o) => (
        // biome-ignore lint/a11y/noLabelWithoutControl: the checkbox is the control inside.
        <label key={o.value} className={ROW}>
          <Checkbox
            value={o.value}
            checked={chosen.includes(o.value)}
            disabled={props.disabled}
            aria-invalid={props.problems.length > 0 ? true : undefined}
            onCheckedChange={(checked) =>
              // The order of the options, as the value is kept.
              props.onDraft(
                options
                  .map((x) => x.value)
                  .filter((x) => (x === o.value ? checked === true : chosen.includes(x))),
              )
            }
          />
          <span>{o.label}</span>
        </label>
      ))}
    </fieldset>,
  );
}

function NullableNode(props: NodeProps & { field: NullableField }) {
  const { field } = props;
  const draft = props.draft as NullableDraft;
  const { id } = props;
  const refused = draft.none && props.problems.length > 0;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {/* biome-ignore lint/a11y/noLabelWithoutControl: the checkbox is the control inside. */}
      <label className={ROW}>
        <Checkbox
          id={`${id}-none`}
          checked={draft.none}
          disabled={props.disabled}
          aria-labelledby={`${id}-label ${id}-none-word`}
          aria-describedby={ids(props.describedBy, refused && `${id}-problem`)}
          aria-invalid={refused ? true : undefined}
          onCheckedChange={(checked) => props.onDraft({ ...draft, none: checked === true })}
        />
        <span id={`${id}-none-word`}>{props.texts.label(field.nullLabelKey)}</span>
      </label>
      <Node
        {...props}
        field={field.inner}
        draft={draft.inner}
        disabled={props.disabled || draft.none}
        problems={draft.none ? [] : props.problems}
        onDraft={(inner) => props.onDraft({ ...draft, inner })}
      />
      {draft.none && (
        <Messages id={`${id}-problem`} problems={props.problems} texts={props.texts} />
      )}
    </div>
  );
}

function ObjectNode(props: NodeProps & { field: ObjectField }) {
  const { field, id, texts } = props;
  const draft = props.draft as Record<string, unknown>;
  const own = props.problems.filter((p) => p.path.length === 0);
  return (
    <fieldset
      id={id}
      className={`${GROUP} gap-4`}
      aria-labelledby={`${id}-label`}
      {...marks({ ...props, problems: own })}
    >
      <Messages id={`${id}-problem`} problems={own} texts={texts} />
      {field.properties.map((p) => {
        // Two dashes: a property called "label" or "problem" must not take an id of this group.
        const child = `${id}--${p.name}`;
        return (
          <div key={p.name} className="flex min-w-0 flex-col gap-1.5">
            <Label id={`${child}-label`} htmlFor={child}>
              {texts.label(p.labelKey)}
            </Label>
            {p.helpKey !== null && (
              <p id={`${child}-help`} className="m-0 text-sm text-muted-foreground">
                {texts.label(p.helpKey)}
              </p>
            )}
            <Node
              id={child}
              field={p.field}
              draft={draft[p.name]}
              texts={texts}
              disabled={props.disabled}
              problems={below(props.problems, p.name)}
              describedBy={p.helpKey === null ? undefined : `${child}-help`}
              onDraft={(next) => props.onDraft({ ...draft, [p.name]: next })}
            />
          </div>
        );
      })}
    </fieldset>
  );
}

type Focus = { key: number; action: 'up' | 'down' | 'remove' | 'body' } | { action: 'add' };

const CONTROL = ':is(input, textarea, button):not([disabled])';

/** The draft of a new list entry; the root knows the currency digits. */
const DraftContext = createContext<(field: SettingFieldDescription) => unknown>(() => undefined);

function ListNode(props: NodeProps & { field: ListField }) {
  const { field, id, texts, disabled } = props;
  const entries = props.draft as unknown[];
  const own = props.problems.filter((p) => p.path.length === 0);
  // A key per entry, so an entry keeps its controls when it moves.
  const keys = useRef<number[]>([]);
  const last = useRef(0);
  while (keys.current.length < entries.length) keys.current.push(++last.current);
  keys.current.length = entries.length;

  const root = useRef<HTMLFieldSetElement>(null);
  const focus = useRef<Focus | null>(null);
  useLayoutEffect(() => {
    const target = focus.current;
    const list = root.current;
    if (!target || !list) return;
    focus.current = null;
    const own = (selector: string) => list.querySelector<HTMLElement>(`:scope > ${selector}`);
    if (target.action === 'add') {
      own('[data-action="add"]')?.focus();
      return;
    }
    const entry = `ol > li[data-key="${target.key}"] >`;
    const button = (action: string) =>
      own(`${entry} div > [data-action="${action}"]:not([disabled])`);
    const body = () => own(`${entry} [data-slot="setting-entry"] ${CONTROL}`);
    const found =
      target.action === 'body'
        ? body()
        : (button(target.action) ??
          (target.action === 'up' ? button('down') : null) ??
          (target.action === 'down' ? button('up') : null));
    (found ?? body() ?? own('[data-action="add"]'))?.focus();
  });

  const move = (from: number, to: number) => {
    const next = [...entries];
    [next[from], next[to]] = [next[to], next[from]];
    const k = keys.current;
    focus.current = { key: k[from] as number, action: to < from ? 'up' : 'down' };
    [k[from], k[to]] = [k[to] as number, k[from] as number];
    props.onDraft(next);
  };
  const remove = (index: number) => {
    keys.current.splice(index, 1);
    const key = keys.current[Math.min(index, keys.current.length - 1)];
    focus.current = key === undefined ? { action: 'add' } : { key, action: 'remove' };
    props.onDraft(entries.filter((_, i) => i !== index));
  };
  const add = (draft: unknown) => {
    const key = ++last.current;
    keys.current.push(key);
    focus.current = { key, action: 'body' };
    props.onDraft([...entries, draft]);
  };
  const newDraft = use(DraftContext);
  const item =
    field.itemLabelKey === null ? texts.entry(entries.length + 1) : texts.label(field.itemLabelKey);

  return (
    <fieldset
      ref={root}
      id={id}
      className={`${GROUP} gap-3`}
      aria-labelledby={`${id}-label`}
      {...marks({ ...props, problems: own })}
    >
      <Messages id={`${id}-problem`} problems={own} texts={texts} />
      {entries.length === 0 ? (
        <p className="m-0 text-sm text-muted-foreground">{texts.emptyList}</p>
      ) : (
        <ol className="m-0 flex list-none flex-col gap-3 p-0">
          {entries.map((entry, index) => {
            const key = keys.current[index] as number;
            const child = `${id}-${key}`;
            const n = index + 1;
            return (
              <li
                key={key}
                data-key={key}
                className="flex min-w-0 flex-col gap-2 rounded-lg border border-border p-3"
              >
                <div className="flex items-center gap-1">
                  <Label id={`${child}-label`} htmlFor={child} className="me-auto">
                    {texts.entry(n)}
                  </Label>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    data-action="up"
                    className={TOUCH_ICON}
                    aria-label={texts.moveUp(n)}
                    disabled={disabled || index === 0}
                    onClick={() => move(index, index - 1)}
                  >
                    <ArrowUpIcon aria-hidden="true" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    data-action="down"
                    className={TOUCH_ICON}
                    aria-label={texts.moveDown(n)}
                    disabled={disabled || index === entries.length - 1}
                    onClick={() => move(index, index + 1)}
                  >
                    <ArrowDownIcon aria-hidden="true" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    data-action="remove"
                    className={TOUCH_ICON}
                    aria-label={texts.remove(n)}
                    disabled={disabled || entries.length <= field.minItems}
                    onClick={() => remove(index)}
                  >
                    <Trash2Icon aria-hidden="true" />
                  </Button>
                </div>
                <div data-slot="setting-entry" className="min-w-0">
                  <Node
                    id={child}
                    field={field.item}
                    draft={entry}
                    texts={texts}
                    disabled={disabled}
                    problems={below(props.problems, index)}
                    onDraft={(next) =>
                      props.onDraft(entries.map((e, i) => (i === index ? next : e)))
                    }
                  />
                </div>
              </li>
            );
          })}
        </ol>
      )}
      <Button
        type="button"
        variant="outline"
        data-action="add"
        className={`self-start ${TOUCH}`}
        disabled={disabled || entries.length >= field.maxItems}
        onClick={() => add(newDraft(field.item))}
      >
        <PlusIcon aria-hidden="true" />
        {texts.add(item)}
      </Button>
    </fieldset>
  );
}

function MoneyNode(props: NodeProps & { field: MoneyField }) {
  const { field, id, texts } = props;
  const draft = props.draft as MoneyDraft;
  const at = (name: 'amount' | 'currency') =>
    props.problems.filter((p) => p.path.length === 0 || p.path[0] === name).length > 0;
  const mark = (name: 'amount' | 'currency') => ({
    'aria-describedby': ids(props.describedBy, at(name) && `${id}-problem`),
    'aria-invalid': at(name) || props.invalid ? (true as const) : undefined,
  });
  return withMessages(
    props,
    <fieldset className={PAIR} aria-labelledby={`${id}-label`}>
      <Input
        id={id}
        className={`min-w-0 flex-1 ${TOUCH}`}
        dir="ltr"
        inputMode="decimal"
        aria-label={texts.amount}
        value={draft.amount}
        disabled={props.disabled}
        onChange={(e) => props.onDraft({ ...draft, amount: e.target.value })}
        {...mark('amount')}
      />
      {field.currencies === null ? (
        <Input
          id={`${id}-currency`}
          className={`w-20 shrink-0 uppercase ${TOUCH}`}
          dir="ltr"
          maxLength={3}
          autoComplete="off"
          aria-label={texts.currency}
          value={draft.currency}
          disabled={props.disabled}
          onChange={(e) => props.onDraft({ ...draft, currency: e.target.value })}
          {...mark('currency')}
        />
      ) : (
        <Picker
          id={`${id}-currency`}
          className={`w-28 shrink-0 ${TOUCH}`}
          aria-label={texts.currency}
          value={draft.currency.toUpperCase()}
          options={field.currencies.map((c) => ({ value: c, label: c }))}
          disabled={props.disabled}
          onPick={(currency) => props.onDraft({ ...draft, currency })}
          {...mark('currency')}
        />
      )}
    </fieldset>,
  );
}

function DurationNode(props: NodeProps) {
  const { id, texts } = props;
  const draft = props.draft as DurationDraft;
  return withMessages(
    props,
    <fieldset className={PAIR} aria-labelledby={`${id}-label`}>
      <Input
        id={id}
        className={`min-w-0 flex-1 ${TOUCH}`}
        dir="ltr"
        inputMode="decimal"
        value={draft.amount}
        disabled={props.disabled}
        onChange={(e) => props.onDraft({ ...draft, amount: e.target.value })}
        {...marks(props)}
      />
      <Picker
        id={`${id}-unit`}
        className={`w-36 shrink-0 ${TOUCH}`}
        aria-label={texts.unit}
        value={draft.unit}
        options={DURATION_UNITS.map((u) => ({ value: u, label: texts[u] }))}
        disabled={props.disabled}
        onPick={(unit) => props.onDraft({ ...draft, unit: unit as DurationUnit })}
        {...marks(props)}
      />
    </fieldset>,
  );
}

function TimeNode(props: NodeProps) {
  return withMessages(
    props,
    <Input
      id={props.id}
      type="time"
      className={TOUCH}
      value={props.draft as string}
      disabled={props.disabled}
      onChange={(e) => props.onDraft(e.target.value)}
      {...marks(props)}
    />,
  );
}

/** A kind this version does not know: the value, as text. */
function UnknownNode(props: NodeProps) {
  const { draft } = props;
  return withMessages(
    props,
    <output
      id={props.id}
      data-slot="setting-unknown"
      className="text-sm break-words"
      {...marks(props)}
    >
      {typeof draft === 'string' ? draft : JSON.stringify(draft)}
    </output>,
  );
}

function Node(props: NodeProps): ReactNode {
  const { field } = props;
  if (!isKnownField(field)) return <UnknownNode {...props} />;
  switch (field.kind) {
    case 'boolean':
      return <BooleanNode {...props} />;
    case 'text':
      return <TextNode {...props} field={field} />;
    case 'number':
      return <NumberNode {...props} field={field} />;
    case 'choice':
      return <ChoiceNode {...props} field={field} />;
    case 'list':
      return <ListNode {...props} field={field} />;
    case 'object':
      return <ObjectNode {...props} field={field} />;
    case 'nullable':
      return <NullableNode {...props} field={field} />;
    case 'money':
      return <MoneyNode {...props} field={field} />;
    case 'duration':
      return <DurationNode {...props} />;
    case 'time':
      return <TimeNode {...props} />;
  }
}

export function SettingField(props: SettingFieldProps) {
  const { id, field, value, texts, currencyDigits } = props;
  const fresh = () => ({
    draft: draftOf(field, value, currencyDigits),
    field,
    seen: value,
    sent: value,
    edited: false,
  });
  const [state, setState] = useState(fresh);
  // A value or a description from outside replaces what is typed; the echo of an edit does not.
  let current = state;
  if (!same(field, state.field) || !same(value, state.seen)) {
    current =
      same(field, state.field) && same(value, state.sent) ? { ...state, seen: value } : fresh();
    setState(current);
  }

  const read = current.edited ? valueOf(field, current.draft, currencyDigits) : null;
  const local = read && !read.ok ? read.problems : [];

  const report = useRef(props.onShapeChange);
  report.current = props.onShapeChange;
  const shape = JSON.stringify(local);
  const reported = useRef('[]');
  useEffect(() => {
    if (shape === reported.current) return;
    reported.current = shape;
    report.current?.(JSON.parse(shape) as SettingProblem[]);
  }, [shape]);

  const given = (props.problems ?? []).map((p) => ({ path: placesOf(p.path), code: p.code }));
  const all = [...local, ...given];
  const placed = all.filter((p) => fits(field, current.draft, p.path));
  const unplaced = all.filter((p) => !placed.includes(p));

  const onDraft = (draft: unknown) => {
    const result = valueOf(field, draft, currencyDigits);
    setState((s) => ({ ...s, draft, edited: true, ...(result.ok && { sent: result.value }) }));
    if (result.ok) props.onChange(result.value);
  };

  return (
    <DraftContext value={(f) => draftOf(f, blankOf(f), currencyDigits)}>
      <div data-slot="setting-field" lang={props.lang} className="flex min-w-0 flex-col gap-1.5">
        <Messages id={`${id}-unplaced`} problems={unplaced} texts={texts} />
        <Node
          id={id}
          field={field}
          draft={current.draft}
          texts={texts}
          disabled={props.disabled === true}
          problems={placed}
          describedBy={ids(props.describedBy, unplaced.length > 0 && `${id}-unplaced`)}
          invalid={unplaced.length > 0}
          onDraft={onDraft}
        />
      </div>
    </DraftContext>
  );
}
