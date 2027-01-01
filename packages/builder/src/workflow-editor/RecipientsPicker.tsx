// Who a step tells or asks: people chosen by name (`people.list`), roles of the draft, and people
// the record itself names (user fields of the names at this place, or a formula). Without
// `api.people` (staff) stored people are shown by id and nobody can be added. An empty list is left
// out of the step, and at most 200 entries stand together.
import { checkerFor, type LiveObject } from '@erp/config';
import { useTranslation } from '@erp/i18n';
import { Badge, Button, cn, Input } from '@erp/ui';
import { type Recipients, scopeAt, WORKFLOW_LIMITS, type WorkflowIssue } from '@erp/workflow';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useBuilder } from '../context.tsx';
import { RolePicker } from '../forms/index.ts';
import { ErrorList, selectClass } from '../forms/parts.tsx';
import {
  workflowNameSchema,
  workflowNamesAt,
  workflowValues,
  workflowWords,
} from './inputs/names.ts';
import { useOffered } from './inputs/offered.tsx';
import { issueText } from './issue-text.ts';
import { memberRoleChoices } from './role-choices.ts';
import { StepFormula } from './steps/ValuesEditor.tsx';
import { useIssues } from './use-workflow-check.ts';
import { useWorkflowEditor } from './WorkflowEditor.tsx';

/** Characters of a search (`PEOPLE_QUERY_MAX` of the contract). */
export const PEOPLE_SEARCH_MAX = 80;
export const PEOPLE_SEARCH_DELAY_MS = 250;
/** People in one answer to a search, and ids in one call. */
const FOUND_MAX = 20;
const IDS_MAX = 100;

export interface RecipientsPickerProps {
  value: Recipients;
  onChange(next: Recipients): void;
  /** `steps.<step id>.<member>`. */
  path: string;
  label: string;
}

type List = keyof Recipients;

/** The value without its empty lists. */
function clean(value: Recipients): Recipients {
  return Object.fromEntries(
    Object.entries(value).filter(([, list]) => !Array.isArray(list) || list.length > 0),
  ) as Recipients;
}

export function RecipientsPicker({ value, onChange, path, label }: RecipientsPickerProps) {
  const { t } = useTranslation('workflowEditor');
  const { store, api } = useBuilder();
  const whole = useIssues(path);
  const below = useIssues(path, { below: true });
  const root = useRef<HTMLFieldSetElement>(null);

  const users = value.users ?? [];
  const roles = value.roles ?? [];
  const fields = value.userFields ?? [];
  const count = users.length + roles.length + fields.length;
  const max = WORKFLOW_LIMITS.recipients;
  const full = count >= max;
  const set = <K extends List>(key: K, list: NonNullable<Recipients[K]>) =>
    onChange(clean({ ...value, [key]: list }));
  const words = (issues: readonly WorkflowIssue[]) => [
    ...new Set(issues.map((i) => issueText(t, i))),
  ];
  const at = (member: string) => words(below.filter((i) => i.path === `${path}.${member}`));

  return (
    <fieldset
      ref={root}
      data-slot="recipients"
      data-path={path}
      tabIndex={-1}
      className="m-0 flex min-w-0 flex-col gap-3 rounded-md border p-3"
    >
      <legend className="px-1 text-sm font-semibold">{label}</legend>
      <ErrorList errors={words(whole)} />
      <People
        label={label}
        users={users}
        full={full}
        search={api.people ? (input) => api.people?.list(input) as never : undefined}
        problemsAt={(index) => at(`users.${index}`)}
        onChange={(list) => set('users', list)}
        focusFallback={() => root.current?.focus()}
      />
      <RolePicker
        label={t('recipients.roles', { label })}
        roles={memberRoleChoices(store.objects, roles)}
        value={roles}
        max={Math.max(0, max - users.length - fields.length)}
        onChange={(list) => set('roles', list)}
      />
      <ErrorList errors={[...new Set(roles.flatMap((_, i) => at(`roles.${i}`)))]} />
      <FromRecord
        label={label}
        value={fields}
        full={full}
        path={path}
        problemsAt={(index) => below.filter((i) => i.path === `${path}.userFields.${index}`)}
        onChange={(list) => set('userFields', list)}
      />
      {full ? (
        <p data-slot="recipients-full" role="status" className="m-0 text-sm text-muted-foreground">
          {t('recipients.full', { max })}
        </p>
      ) : null}
    </fieldset>
  );
}

type Search = (input: {
  query?: string;
  ids?: string[];
  limit?: number;
}) => Promise<{ people: { id: string; name: string }[] }>;

/** The chosen people, by name, and the box that finds more. */
function People({
  label,
  users,
  full,
  search,
  problemsAt,
  onChange,
  focusFallback,
}: {
  label: string;
  users: readonly string[];
  full: boolean;
  search: Search | undefined;
  problemsAt(index: number): string[];
  onChange(users: string[]): void;
  focusFallback(): void;
}) {
  const { t } = useTranslation('workflowEditor');
  const { t: tr } = useTranslation('records');
  const list = useRef<HTMLUListElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const focusAt = useRef<number | null>(null);
  /** Name by id; null: not a member any more. */
  const [names, setNames] = useState<Record<string, string | null>>({});
  const [namesFailed, setNamesFailed] = useState(false);
  const [namesAttempt, setNamesAttempt] = useState(0);
  const asked = useRef(new Set<string>());
  const call = useRef(search);
  call.current = search;
  const canSearch = search !== undefined;
  const ids = users.join(' ');

  useEffect(() => {
    const ask = call.current;
    if (!ask) return;
    const missing = [...new Set(users)].filter((id) => !(id in names) && !asked.current.has(id));
    // Names that failed are asked again with the next change too: then nothing has failed yet.
    if (missing.length > 0) setNamesFailed(false);
    for (let from = 0; from < missing.length; from += IDS_MAX) {
      const chunk = missing.slice(from, from + IDS_MAX);
      for (const id of chunk) asked.current.add(id);
      ask({ ids: chunk }).then(
        ({ people }) => {
          const found = new Map(people.map((p) => [p.id, p.name]));
          setNames((now) => ({
            ...now,
            ...Object.fromEntries(chunk.map((id) => [id, found.get(id) ?? null])),
          }));
        },
        () => {
          for (const id of chunk) asked.current.delete(id);
          setNamesFailed(true);
        },
      );
    }
  }, [ids, namesAttempt, canSearch]);

  // After a person is removed the focus goes to the button that took the place, else the one
  // before, else the box.
  useEffect(() => {
    const index = focusAt.current;
    if (index === null) return;
    focusAt.current = null;
    const buttons = list.current?.querySelectorAll<HTMLElement>('button') ?? [];
    const next = buttons[Math.min(index, buttons.length - 1)] ?? input.current;
    if (next) next.focus();
    else focusFallback();
  }, [ids]);

  // Somebody no name is known of is never shown by the id; the place in the list tells the
  // buttons of several of them apart.
  const nameOf = (id: string, index: number): { shown: string; spoken: string } => {
    const name = names[id];
    if (name) return { shown: name, spoken: name };
    const shown =
      name === null
        ? t('recipients.gone')
        : name === ''
          ? tr('user.unnamed')
          : tr(canSearch && !namesFailed ? 'user.loading' : 'user.unavailable');
    return { shown, spoken: t('recipients.numbered', { name: shown, n: index + 1 }) };
  };

  return (
    <div data-slot="recipient-people" className="flex min-w-0 flex-col gap-1.5">
      {users.length > 0 ? (
        <ul
          ref={list}
          aria-label={t('recipients.chosen', { label })}
          className="m-0 flex list-none flex-wrap gap-1 p-0"
        >
          {users.map((id, index) => {
            const name = nameOf(id, index);
            const problems = problemsAt(index);
            return (
              <li key={`${id} ${index}`} data-user-id={id} className="flex min-w-0 flex-col">
                <Badge variant="secondary" className="max-w-full gap-1 ps-2 pe-0.5">
                  <span className="min-w-0 truncate">{name.shown}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    className="size-5 rounded-full"
                    aria-label={t('recipients.remove', { name: name.spoken })}
                    onClick={() => {
                      focusAt.current = index;
                      onChange(users.filter((u) => u !== id));
                    }}
                  >
                    <span aria-hidden="true">×</span>
                  </Button>
                </Badge>
                <ErrorList errors={problems} />
              </li>
            );
          })}
        </ul>
      ) : null}
      {search ? (
        <>
          {namesFailed && users.some((id) => !(id in names)) ? (
            <div data-slot="names-failed" className="flex flex-wrap items-center gap-2">
              <p role="alert" className="m-0 text-sm text-destructive">
                {t('recipients.namesFailed')}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  // This button goes away: the focus must not go with it.
                  input.current?.focus();
                  setNamesAttempt((n) => n + 1);
                }}
              >
                {t('recipients.again')}
              </Button>
            </div>
          ) : null}
          <PeopleSearch
            input={input}
            label={label}
            search={search}
            chosen={users}
            full={full}
            onPick={(person) => {
              setNames((now) => ({ ...now, [person.id]: person.name }));
              onChange([...users, person.id]);
            }}
          />
        </>
      ) : (
        <p data-slot="people-inside" className="m-0 text-sm text-muted-foreground">
          {t('recipients.inside')}
        </p>
      )}
    </div>
  );
}

type Found =
  | { state: 'loading' | 'failed'; people: [] }
  | { state: 'done'; people: { id: string; name: string }[] };

/** A labelled combobox: the focus stays in the box, the arrows move, Enter chooses. */
function PeopleSearch({
  input,
  label,
  search,
  chosen,
  full,
  onPick,
}: {
  input: React.RefObject<HTMLInputElement | null>;
  label: string;
  search: Search;
  chosen: readonly string[];
  full: boolean;
  onPick(person: { id: string; name: string }): void;
}) {
  const { t } = useTranslation('workflowEditor');
  const { t: tr } = useTranslation('records');
  const base = useId();
  const listId = `${base}-list`;
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [found, setFound] = useState<Found>({ state: 'loading', people: [] });
  const call = useRef(search);
  call.current = search;
  const term = query.trim().slice(0, PEOPLE_SEARCH_MAX);

  // One request per pause; an answer to an earlier term is dropped.
  useEffect(() => {
    setFound({ state: 'loading', people: [] });
    if (term === '') return;
    let current = true;
    const timer = setTimeout(() => {
      call.current({ query: term, limit: FOUND_MAX }).then(
        ({ people }) => current && setFound({ state: 'done', people }),
        () => current && setFound({ state: 'failed', people: [] }),
      );
    }, PEOPLE_SEARCH_DELAY_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [term, attempt]);

  const shown = open && term !== '';
  const people = found.people;
  const current = shown && people.length > 0 ? Math.min(active, people.length - 1) : -1;
  const optionId = (i: number) => `${base}-o-${i}`;
  const activeId = current >= 0 ? optionId(current) : undefined;
  const list = useRef<HTMLDivElement>(null);
  // Twenty people are more than the list shows at once: the one the keys are on stays in sight.
  useEffect(() => {
    if (activeId === undefined) return;
    list.current
      ?.querySelector('[role="option"][data-active]')
      ?.scrollIntoView({ block: 'nearest' });
  }, [activeId]);
  const pick = (person: { id: string; name: string }) => {
    if (!chosen.includes(person.id)) {
      if (full) return;
      onPick(person);
    }
    setQuery('');
    setOpen(false);
    setActive(0);
  };
  const status =
    found.state === 'loading'
      ? t('recipients.searching')
      : found.state === 'failed'
        ? t('recipients.searchFailed')
        : people.length === 0
          ? t('recipients.noMatch')
          : t('recipients.found', { count: people.length });

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: only watches where the focus goes.
    <div
      className="relative flex min-w-0 flex-col gap-1"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <label htmlFor={base} className="text-sm font-semibold">
        {t('recipients.search', { label })}
      </label>
      <Input
        ref={input}
        id={base}
        type="text"
        role="combobox"
        autoComplete="off"
        maxLength={PEOPLE_SEARCH_MAX}
        aria-expanded={shown}
        aria-controls={shown ? listId : undefined}
        aria-autocomplete="list"
        aria-activedescendant={activeId}
        value={query}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            if (!open) setOpen(true);
            else if (people.length > 0) {
              const step = e.key === 'ArrowDown' ? 1 : -1;
              setActive((current + step + people.length) % people.length);
            }
          } else if (e.key === 'Enter' && shown) {
            e.preventDefault();
            const person = people[current];
            if (person) pick(person);
          } else if (e.key === 'Escape' && shown) {
            e.preventDefault();
            e.stopPropagation();
            setOpen(false);
          }
        }}
      />
      {shown ? (
        <div className="absolute inset-x-0 top-full z-20 mt-1 rounded-md border bg-popover p-1 text-popover-foreground shadow-md">
          <div
            ref={list}
            id={listId}
            role="listbox"
            aria-label={t('recipients.search', { label })}
            className="max-h-60 overflow-y-auto"
          >
            {people.map((p, i) => (
              // biome-ignore lint/a11y/useFocusableInteractive: focus stays in the box (aria-activedescendant)
              // biome-ignore lint/a11y/useKeyWithClickEvents: the box handles the keys
              <div
                key={p.id}
                id={optionId(i)}
                role="option"
                aria-selected={chosen.includes(p.id)}
                aria-disabled={(full && !chosen.includes(p.id)) || undefined}
                data-active={i === current ? 'true' : undefined}
                className={cn(
                  'flex cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-sm',
                  i === current && 'bg-accent text-accent-foreground',
                )}
                // The box keeps the focus while the mouse chooses.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(p)}
              >
                <span aria-hidden="true" className="w-4 text-center">
                  {chosen.includes(p.id) ? '✓' : ''}
                </span>
                <span className="min-w-0 truncate">{p.name || tr('user.unnamed')}</span>
              </div>
            ))}
          </div>
          <p
            data-slot="people-status"
            role="status"
            className={cn(
              'm-0 px-2 py-1 text-xs',
              found.state === 'failed' ? 'text-destructive' : 'text-muted-foreground',
            )}
          >
            {status}
          </p>
          {found.state === 'failed' ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              // Where a pressed button takes no focus (Safari), the list would close before the click.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                input.current?.focus();
                setAttempt((n) => n + 1);
              }}
            >
              {t('recipients.again')}
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/**
 * The names at this place that give a person, as "Insert a value" words them: those to offer, and
 * all of the draft: what is stored already of a name the person may not see is said without it.
 */
function useUserNames(stepId: string) {
  const { t, i18n } = useTranslation(['workflowEditor', 'records']);
  const { store } = useBuilder();
  const { body } = useWorkflowEditor();
  const { objects, unnamed } = useOffered();
  return useMemo(() => {
    const scope = scopeAt(body, stepId);
    const namesIn = (objects: readonly LiveObject[]) => {
      const schema = workflowNameSchema(objects, workflowWords(t));
      const check = checkerFor(schema, body.trigger);
      return workflowValues(workflowNamesAt(body, stepId, schema, i18n.language)).filter(
        (v) =>
          check({ path: '', formula: v.path, purpose: 'value', expect: 'user', scope }).length ===
          0,
      );
    };
    return { offered: namesIn(objects), all: namesIn(store.objects), unnamed };
  }, [objects, unnamed, store.objects, body, stepId, t, i18n.language]);
}

/** People the record itself names: a user field picked from the list, or a formula. */
function FromRecord({
  label,
  value,
  full,
  path,
  problemsAt,
  onChange,
}: {
  label: string;
  value: NonNullable<Recipients['userFields']>;
  full: boolean;
  path: string;
  problemsAt(index: number): WorkflowIssue[];
  onChange(value: NonNullable<Recipients['userFields']>): void;
}) {
  const { t } = useTranslation('workflowEditor');
  const stepId = path.split('.')[1] ?? '';
  const { offered, all, unnamed } = useUserNames(stepId);
  const root = useRef<HTMLDivElement>(null);
  const choose = useRef<HTMLSelectElement>(null);
  const select = useId();
  const nextKey = useRef(value.length);
  const focusAt = useRef<number | null>(null);
  const wordsOf = (formula: string) => {
    const named = offered.find((v) => v.path === formula)?.labels.join(' / ');
    return named ?? (all.some((v) => v.path === formula) ? unnamed : undefined);
  };
  // Which rows are typed: fixed when a row appears, so that typing a name does not change the row.
  const [rows, setRows] = useState(() =>
    value.map((f, key) => ({ key, typed: wordsOf(f.formula) === undefined })),
  );
  const free = offered.filter((v) => !value.some((f) => f.formula === v.path));

  useEffect(() => {
    const index = focusAt.current;
    if (index === null) return;
    focusAt.current = null;
    const buttons =
      root.current?.querySelectorAll<HTMLElement>('[data-slot="record-remove"]') ?? [];
    (buttons[Math.min(index, buttons.length - 1)] ?? choose.current)?.focus();
  }, [value.length]);

  const add = (formula: string, typed: boolean) => {
    if (full) return;
    setRows((now) => [...now.slice(0, value.length), { key: nextKey.current++, typed }]);
    onChange([...value, { formula }]);
  };

  return (
    <div ref={root} data-slot="recipient-record" className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={select} className="text-sm font-semibold">
        {t('recipients.record', { label })}
      </label>
      {value.length > 0 ? (
        <ul
          aria-label={t('recipients.recordChosen', { label })}
          className="m-0 flex list-none flex-col gap-2 p-0"
        >
          {value.map((f, i) => {
            const row = rows[i] ?? { key: -i - 1, typed: true };
            const named = row.typed ? undefined : wordsOf(f.formula);
            const issues = problemsAt(i);
            const name = named ?? t('recipients.formulaName', { n: i + 1 });
            return (
              <li key={row.key} className="flex min-w-0 flex-col gap-1.5">
                {named === undefined ? (
                  <StepFormula
                    label={name}
                    value={f.formula}
                    path={`${path}.userFields.${i}`}
                    stepId={stepId}
                    required
                    onChange={(formula) =>
                      onChange(value.map((v, j) => (j === i ? { ...v, formula } : v)))
                    }
                  />
                ) : (
                  <>
                    <span className="text-sm">{named}</span>
                    <ErrorList
                      errors={[
                        ...new Set(
                          issues.map((issue) =>
                            offered.some((v) => v.path === f.formula)
                              ? issueText(t, issue, f.formula.slice(issue.from, issue.to))
                              : issue.code === 'unknown_name'
                                ? issueText(t, { path: issue.path, code: 'missing_ref' })
                                : issueText(t, issue, unnamed),
                          ),
                        ),
                      ]}
                    />
                  </>
                )}
                <div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    data-slot="record-remove"
                    aria-label={t('recipients.remove', { name })}
                    onClick={() => {
                      focusAt.current = i;
                      setRows((now) => now.filter((_, j) => j !== i));
                      onChange(value.filter((_, j) => j !== i));
                    }}
                  >
                    {t('recipients.removeShort')}
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}
      <select
        ref={choose}
        id={select}
        className={selectClass}
        value=""
        aria-disabled={full || undefined}
        onChange={(e) => {
          if (e.target.value) add(e.target.value, false);
        }}
      >
        <option value="">{t('recipients.choose')}</option>
        {free.map((v) => (
          <option key={v.path} value={v.path}>
            {v.labels.join(' / ')}
          </option>
        ))}
      </select>
      <div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          data-slot="record-formula"
          aria-disabled={full || undefined}
          onClick={() => add('', true)}
        >
          {t('recipients.addFormula')}
        </Button>
      </div>
    </div>
  );
}
