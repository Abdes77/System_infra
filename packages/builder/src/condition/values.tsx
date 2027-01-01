// The value controls of one line of a condition, by the type of its field
// (autobuild/steps/TUI02-CONDITION.md, "Components"). What a control holds is what `fromLines`
// reads: the text of an input, an id, `{ var }`, or a list of these.
import { text as pickText, useTranslation } from '@erp/i18n';
import { Button, cn, Input } from '@erp/ui';
import { type ReactNode, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { selectClass } from '../forms/parts.tsx';
import type { ConditionField, ConditionLookups, ConditionVariable } from './types.ts';

/** The comparisons whose right side may be one variable (as in `model.ts`). */
const WITH_VARIABLE: ReadonlySet<string> = new Set(['eq', 'ne', 'lt', 'lte', 'gt', 'gte']);
const ID_TYPES: Readonly<Record<string, string>> = {
  reference: 'condition.recordId',
  multiReference: 'condition.recordId',
  attachment: 'condition.fileId',
  user: 'condition.personId',
  orgUnit: 'condition.unitId',
  legalEntity: 'condition.legalEntityId',
};

/** A control with a label of its own, read but not seen: a title alone does not name it. */
export function Named({ title, children }: { title: string | undefined; children: ReactNode }) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: the control is the child
    <label className="contents">
      <span className="sr-only">{title}</span>
      {children}
    </label>
  );
}

export const isVar = (x: unknown): x is { var: string } =>
  typeof x === 'object' && x !== null && typeof (x as { var?: unknown }).var === 'string';

/** The variables a line may name: by the field, and by the operator. */
export function offered(
  variables: readonly ConditionVariable[],
  field: ConditionField,
  op: string,
): ConditionVariable[] {
  return variables.filter((v) => {
    if (!v.fits(field)) return false;
    if (op === 'in') return true;
    // Without a unit "is not" is true: the condition would reach every record.
    return v.kind === 'value' && WITH_VARIABLE.has(op) && !(op === 'ne' && v.mayBeEmpty);
  });
}

// ---------- names that have to be asked for ----------

export interface Loaded {
  names: Readonly<Record<string, string>>;
  /** `loading`, `failed`, or `done`: an id without a name is then gone. */
  state(id: string): 'loading' | 'failed' | 'done';
}

/** The names of `ids`, asked for once each. */
export function useLoaded(
  ids: readonly string[],
  load: ((ids: readonly string[]) => Promise<Readonly<Record<string, string>>>) | undefined,
): Loaded {
  const [names, setNames] = useState<Readonly<Record<string, string>>>({});
  const [states, setStates] = useState<Readonly<Record<string, 'failed' | 'done'>>>({});
  const asked = useRef(new Set<string>());
  const loader = useRef(load);
  loader.current = load;
  const key = [...ids].sort().join(' ');
  const answers = load !== undefined;
  useEffect(() => {
    const missing = key.split(' ').filter((id) => id !== '' && !asked.current.has(id));
    const ask = loader.current;
    if (!answers || !ask || missing.length === 0) return;
    for (const id of missing) asked.current.add(id);
    const settle = (state: 'failed' | 'done') =>
      setStates((old) => ({ ...old, ...Object.fromEntries(missing.map((id) => [id, state])) }));
    ask(missing).then(
      (found) => {
        setNames((old) => ({ ...old, ...found }));
        settle('done');
      },
      () => settle('failed'),
    );
  }, [key, answers]);
  // What is not asked for (half an id, a field without a record type) is not loading either.
  return useMemo(() => {
    const wanted = new Set(key === '' ? [] : key.split(' '));
    return { names, state: (id) => states[id] ?? (wanted.has(id) ? 'loading' : 'done') };
  }, [names, states, key]);
}

/** What a chosen id is called; never the id itself. */
export function useNameOf() {
  const { t } = useTranslation('builder');
  const { t: tr } = useTranslation('records');
  return useCallback(
    (loaded: Loaded, id: string, gone: 'person' | 'record' | 'file'): string => {
      const name = Object.hasOwn(loaded.names, id) ? loaded.names[id] : undefined;
      if (name) return name;
      if (name === '' && gone === 'person') return tr('user.unnamed');
      const state = loaded.state(id);
      if (state === 'loading') return tr('user.loading');
      return state === 'failed' ? t('condition.namesFailed') : t(`condition.gone.${gone}`);
    },
    [t, tr],
  );
}

// ---------- the controls ----------

interface PeopleProps {
  people: NonNullable<ConditionLookups['people']>;
  /** The name of the chosen person, shown while nothing is typed. */
  chosen?: string | undefined;
  onPick(id: string): void;
  className?: string | undefined;
}

/** A combobox of people, as `UserPicker` of the blocks is built, over the caller's lookup. */
function PeopleCombo({ people, chosen, onPick, className }: PeopleProps) {
  const { t } = useTranslation('builder');
  const { t: tr } = useTranslation('records');
  const id = useId();
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [again, setAgain] = useState(0);
  const [found, setFound] = useState<{
    status: 'pending' | 'success' | 'error';
    list: readonly { id: string; name: string }[];
  }>({ status: 'pending', list: [] });
  const box = useRef<HTMLSpanElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const lookup = useRef(people);
  lookup.current = people;
  const term = search.trim();

  useEffect(() => {
    if (!open || again < 0) return;
    let current = true;
    setFound({ status: 'pending', list: [] });
    lookup.current.search(term).then(
      (list) => current && setFound({ status: 'success', list }),
      () => current && setFound({ status: 'error', list: [] }),
    );
    return () => {
      current = false;
    };
  }, [term, open, again]);

  const list = found.list;
  const current = open && list.length > 0 ? Math.min(active, list.length - 1) : -1;
  const pick = (next: string) => {
    onPick(next);
    setOpen(false);
    setSearch('');
    setActive(0);
  };

  const leave = (e: React.FocusEvent) => {
    if (!box.current?.contains(e.relatedTarget)) setOpen(false);
  };

  return (
    <span ref={box} className="relative flex min-w-0 flex-col" data-slot="condition-people">
      {/* Not around the box: a click on an option would then be a click on the input too. */}
      <label htmlFor={`${id}-input`} className="sr-only">
        {t('condition.person')}
      </label>
      <Input
        ref={input}
        id={`${id}-input`}
        type="search"
        role="combobox"
        aria-label={t('condition.person')}
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={current >= 0 ? `${id}-${current}` : undefined}
        className={cn('h-9', className)}
        placeholder={chosen ?? tr('user.search')}
        value={search}
        onFocus={() => setOpen(true)}
        onBlur={leave}
        onChange={(e) => {
          setSearch(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            const step = e.key === 'ArrowDown' ? 1 : -1;
            if (!open) setOpen(true);
            else if (list.length > 0) setActive((current + step + list.length) % list.length);
          } else if (e.key === 'Enter') {
            const person = list[current];
            if (person) {
              e.preventDefault();
              pick(person.id);
            }
          } else if (e.key === 'Escape' && open) {
            e.preventDefault();
            setOpen(false);
          }
        }}
      />
      {chosen !== undefined && !open ? (
        <span className="text-sm" data-slot="condition-person-chosen">
          {chosen}
        </span>
      ) : null}
      {open && (
        <div className="absolute inset-x-0 top-full z-10 max-h-60 overflow-auto rounded-md border bg-popover">
          {found.status === 'pending' && (
            <div role="status" className="px-3 py-1.5 text-sm text-muted-foreground">
              {tr('user.loading')}
            </div>
          )}
          {found.status === 'success' && list.length === 0 && (
            <div role="status" className="px-3 py-1.5 text-sm text-muted-foreground">
              {tr('user.noMatches')}
            </div>
          )}
          {found.status === 'error' && (
            <div role="alert" className="flex items-center gap-2 px-3 py-1.5 text-sm">
              {t('condition.searchFailed')}
              <Button
                type="button"
                variant="outline"
                onBlur={leave}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  // The button goes away with the message: the focus stays in the search.
                  input.current?.focus();
                  setAgain((n) => n + 1);
                }}
              >
                {t('condition.tryAgain')}
              </Button>
            </div>
          )}
          <div id={`${id}-list`} role="listbox" aria-label={t('condition.person')}>
            {list.map((p, i) => (
              <div
                key={p.id}
                id={`${id}-${i}`}
                role="option"
                aria-selected={i === current}
                tabIndex={-1}
                data-person={p.id}
                className={cn(
                  'cursor-pointer px-3 py-2 text-sm hover:bg-accent',
                  i === current && 'bg-accent',
                )}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(p.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') pick(p.id);
                }}
              >
                {p.name || tr('user.unnamed')}
              </div>
            ))}
          </div>
        </div>
      )}
    </span>
  );
}

/** The stored instant as a `datetime-local` input shows it, in the reader's zone. */
function localOf(value: string): string {
  if (!/(Z|[+-]\d\d:\d\d)$/.test(value)) return value;
  const at = new Date(value);
  if (Number.isNaN(at.getTime())) return value;
  const local = new Date(at.getTime() - at.getTimezoneOffset() * 60_000).toISOString();
  if (at.getUTCMilliseconds() !== 0) return local.slice(0, 23);
  return local.slice(0, at.getUTCSeconds() === 0 ? 16 : 19);
}

export interface ValueProps {
  field: ConditionField;
  op: string;
  value: unknown;
  onValue(value: unknown): void;
  variables: readonly ConditionVariable[];
  lookups: ConditionLookups;
  people: Loaded;
  records: Loaded;
  className?: string | undefined;
}

function UnitOptions({ lookups, selected }: { lookups: ConditionLookups; selected: unknown }) {
  const { t } = useTranslation('builder');
  const units = lookups.units ?? [];
  return (
    <>
      {units
        // An archived unit is offered only where it is already stored.
        .filter((u) => !u.archived || u.id === selected)
        .map((u) => (
          <option key={u.id} value={u.id}>
            {'\u00a0\u00a0'.repeat(u.depth) +
              (u.archived ? t('condition.archived', { name: u.label }) : u.label)}
          </option>
        ))}
      {typeof selected === 'string' && selected !== '' && !units.some((u) => u.id === selected) ? (
        <option value={selected}>{t('condition.gone.unit')}</option>
      ) : null}
    </>
  );
}

/** One literal of a field. */
function Single(props: ValueProps & { label: string }) {
  const { field, value, onValue, lookups, people, records, label, className } = props;
  const { t, i18n } = useTranslation('builder');
  const nameOf = useNameOf();
  const hint = useId();
  const raw = typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '';
  const select = cn(selectClass, 'w-auto max-w-full', className);

  if (field.type === 'boolean') {
    return (
      <Named title={label}>
        <select
          aria-label={label}
          title={label}
          className={select}
          value={String(value ?? '')}
          onChange={(e) => onValue(e.target.value === '' ? '' : e.target.value === 'true')}
        >
          <option value="">{t('condition.choose')}</option>
          <option value="true">{t('condition.value.yes')}</option>
          <option value="false">{t('condition.value.no')}</option>
        </select>
      </Named>
    );
  }
  if (field.type === 'choice') {
    return (
      <Named title={label}>
        <select
          aria-label={label}
          title={label}
          className={select}
          value={raw}
          onChange={(e) => onValue(e.target.value)}
        >
          <option value="">{t('condition.choose')}</option>
          {(field.options ?? []).map((o) => (
            <option key={o.id} value={o.id}>
              {(o.label && pickText(o.label, i18n.language)) || o.id}
            </option>
          ))}
        </select>
      </Named>
    );
  }
  if (field.type === 'user' && lookups.people) {
    return (
      <PeopleCombo
        people={lookups.people}
        chosen={raw === '' ? undefined : nameOf(people, raw, 'person')}
        onPick={onValue}
        className={className}
      />
    );
  }
  const kind =
    field.type === 'date'
      ? 'date'
      : field.type === 'dateTime'
        ? 'datetime-local'
        : field.type === 'number'
          ? 'number'
          : 'text';
  const idKind = ID_TYPES[field.type];
  const isRecord = field.type === 'reference' && lookups.recordLabels;
  return (
    <span className="flex min-w-0 flex-col gap-1">
      <Named title={label}>
        <Input
          type={kind}
          aria-label={label}
          title={label}
          aria-describedby={idKind ? hint : undefined}
          className={cn('h-9 w-auto max-w-full', className)}
          {...(field.type === 'money' ? { placeholder: t('condition.moneyExample') } : {})}
          {...(kind === 'number' ? { step: 'any' } : {})}
          value={field.type === 'dateTime' ? localOf(raw) : raw}
          onChange={(e) => onValue(e.target.value)}
        />
      </Named>
      {idKind ? (
        <span id={hint} className="text-xs text-muted-foreground">
          {t(idKind)}
        </span>
      ) : null}
      {isRecord && raw !== '' ? (
        <span className="text-sm" data-slot="condition-record-name">
          {nameOf(records, raw.trim().toLowerCase(), 'record')}
        </span>
      ) : null}
    </span>
  );
}

function Checks({
  items,
  has,
  toggle,
}: {
  items: readonly { key: string; label: string }[];
  has(key: string): boolean;
  toggle(key: string, on: boolean): void;
}) {
  return items.map((item) => (
    <label key={item.key} className="flex items-center gap-2 py-2 text-sm">
      <input
        type="checkbox"
        checked={has(item.key)}
        onChange={(e) => toggle(item.key, e.target.checked)}
      />
      {item.label}
    </label>
  ));
}

/** Several values: `in`, `hasAny`, `hasAll`. */
function Several(props: ValueProps) {
  const { field, op, value, onValue, lookups, people, records, className } = props;
  const { t, i18n } = useTranslation('builder');
  const { t: tr } = useTranslation('records');
  const nameOf = useNameOf();
  const hint = useId();
  // `ExprEditor` holds the ids of `hasAny` and `hasAll` joined by commas.
  const entries: unknown[] = Array.isArray(value)
    ? value
    : typeof value === 'string' && value !== ''
      ? value.split(',')
      : [];
  const literals = entries.filter((e) => !isVar(e)).map(String);
  const named = entries.filter(isVar);
  const set = (next: readonly unknown[]) => onValue([...next]);
  const toggle = (on: boolean, entry: unknown, same: (e: unknown) => boolean) =>
    set(on ? [...entries, entry] : entries.filter((e) => !same(e)));

  const variables = offered(props.variables, field, op);
  const variableChecks = (
    <Checks
      items={variables.map((v) => ({ key: v.name, label: v.label }))}
      has={(name) => named.some((e) => e.var === name)}
      toggle={(name, on) => toggle(on, { var: name }, (e) => isVar(e) && e.var === name)}
    />
  );

  let control: React.ReactNode;
  if (field.type === 'choice' || field.type === 'multiChoice') {
    control = (
      <Checks
        items={(field.options ?? []).map((o) => ({
          key: o.id,
          label: (o.label && pickText(o.label, i18n.language)) || o.id,
        }))}
        has={(id) => literals.includes(id)}
        toggle={(id, on) => toggle(on, id, (e) => e === id)}
      />
    );
  } else if (
    (field.type === 'orgUnit' && lookups.units) ||
    (field.type === 'user' && lookups.people)
  ) {
    const nameFor = (id: string): string => {
      if (field.type === 'user') return nameOf(people, id, 'person');
      const unit = lookups.units?.find((u) => u.id === id);
      if (!unit) return t('condition.gone.unit');
      return unit.archived ? t('condition.archived', { name: unit.label }) : unit.label;
    };
    // Two nobody can name are told apart by their number.
    const names = literals.map(nameFor);
    const spoken = (index: number): string => {
      const name = names[index] ?? '';
      const alone = names.filter((other) => other === name).length === 1;
      return alone ? name : tr('user.numbered', { name, n: index + 1 });
    };
    control = (
      <>
        {literals.map((id, index) => (
          <span key={id} className="flex items-center gap-1 text-sm" data-slot="condition-chosen">
            {names[index]}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={t('condition.removeChosen', { name: spoken(index) })}
              onClick={() => set(entries.filter((e) => e !== id))}
            >
              ×
            </Button>
          </span>
        ))}
        {field.type === 'user' && lookups.people ? (
          <PeopleCombo
            people={lookups.people}
            onPick={(id) => {
              if (!literals.includes(id)) set([...entries, id]);
            }}
            className={className}
          />
        ) : lookups.units?.length === 0 ? (
          <span className="text-sm text-muted-foreground">{t('condition.noUnits')}</span>
        ) : (
          <Named title={t('condition.addUnit')}>
            <select
              aria-label={t('condition.addUnit')}
              className={cn(selectClass, 'w-auto max-w-full', className)}
              value=""
              onChange={(e) => {
                if (e.target.value !== '') set([...entries, e.target.value]);
              }}
            >
              <option value="">{t('condition.addUnit')}</option>
              {(lookups.units ?? [])
                .filter((u) => !u.archived && !literals.includes(u.id))
                .map((u) => (
                  <option key={u.id} value={u.id}>
                    {'\u00a0\u00a0'.repeat(u.depth) + u.label}
                  </option>
                ))}
            </select>
          </Named>
        )}
      </>
    );
  } else if (ID_TYPES[field.type]) {
    const shown = field.type === 'reference' || field.type === 'multiReference';
    control = (
      <span className="flex min-w-0 flex-col gap-1">
        <Named title={tr('list.editor.value')}>
          <Input
            aria-label={tr('list.editor.value')}
            title={tr('list.editor.value')}
            aria-describedby={hint}
            className={cn('h-9', className)}
            value={literals.join(',')}
            onChange={(e) =>
              set([...(e.target.value === '' ? [] : e.target.value.split(',')), ...named])
            }
          />
        </Named>
        <span id={hint} className="text-xs text-muted-foreground">
          {`${t(ID_TYPES[field.type] as string)}. ${t('condition.severalHint')}`}
        </span>
        {shown && lookups.recordLabels && literals.some((id) => id.trim() !== '') ? (
          <span className="text-sm" data-slot="condition-record-name">
            {literals
              .filter((id) => id.trim() !== '')
              .map((id) => nameOf(records, id.trim().toLowerCase(), 'record'))
              .join(', ')}
          </span>
        ) : null}
      </span>
    );
  } else {
    control = (
      <>
        {entries.map((entry, i) =>
          isVar(entry) ? null : (
            // An entry has no identity but its place.
            <span key={i} className="flex items-center gap-1">
              <Single
                {...props}
                value={entry}
                label={t('condition.valueAt', { position: i + 1 })}
                onValue={(next) => set(entries.map((old, j) => (j === i ? next : old)))}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={t('condition.removeValue', { position: i + 1 })}
                onClick={() => set(entries.filter((_, j) => j !== i))}
              >
                ×
              </Button>
            </span>
          ),
        )}
        <Button type="button" variant="outline" onClick={() => set([...entries, ''])}>
          {t('condition.addValue')}
        </Button>
      </>
    );
  }

  return (
    <fieldset
      aria-label={tr('list.editor.value')}
      data-slot="condition-values"
      className="m-0 flex min-w-0 flex-col flex-wrap gap-2 border-0 p-0 sm:flex-row"
    >
      {control}
      {variableChecks}
    </fieldset>
  );
}

/** The control of a line's right side. */
export function ValueControl(props: ValueProps) {
  const { field, op, value, onValue, lookups, className } = props;
  const { t } = useTranslation('builder');
  const { t: tr } = useTranslation('records');
  if (op === 'in' || op === 'hasAny' || op === 'hasAll') return <Several {...props} />;

  const label = tr('list.editor.value');
  const variables = offered(props.variables, field, op);
  const named = isVar(value) ? value.var : '';

  if (field.type === 'orgUnit' && lookups.units) {
    const selected = typeof value === 'string' ? value : '';
    return (
      <span className="flex min-w-0 flex-col gap-1">
        <Named title={label}>
          <select
            aria-label={label}
            title={label}
            className={cn(selectClass, 'w-auto max-w-full', className)}
            value={named || selected}
            onChange={(e) => {
              const next = e.target.value;
              onValue(variables.some((v) => v.name === next) ? { var: next } : next);
            }}
          >
            <option value="">{t('condition.chooseUnit')}</option>
            {variables.map((v) => (
              <option key={v.name} value={v.name}>
                {v.label}
              </option>
            ))}
            <UnitOptions lookups={lookups} selected={selected} />
          </select>
        </Named>
        {lookups.units.length === 0 ? (
          <span className="text-sm text-muted-foreground">{t('condition.noUnits')}</span>
        ) : null}
      </span>
    );
  }
  if (variables.length === 0) return <Single {...props} label={label} />;
  return (
    <span className="flex min-w-0 flex-col gap-2 sm:flex-row">
      <Named title={t('condition.compareWith')}>
        <select
          aria-label={t('condition.compareWith')}
          className={cn(selectClass, 'w-auto max-w-full')}
          value={named}
          onChange={(e) => onValue(e.target.value === '' ? '' : { var: e.target.value })}
        >
          <option value="">{t('condition.fixed')}</option>
          {variables.map((v) => (
            <option key={v.name} value={v.name}>
              {v.label}
            </option>
          ))}
        </select>
      </Named>
      {named === '' ? <Single {...props} label={label} /> : null}
    </span>
  );
}
