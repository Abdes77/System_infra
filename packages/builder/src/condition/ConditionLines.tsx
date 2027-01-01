// The lines of a condition: `react-querybuilder` with our value controls and buttons
// (autobuild/steps/TUI02-CONDITION.md, "Components"). `ConditionEditor` and `ExprEditor` share it.
// It hands on lines only; what they mean is the caller's reading.
import { decimalSign, moneyWithTwoReadings, named } from '@erp/blocks';
import { text as pickText, useTranslation } from '@erp/i18n';
import { FIELD_TYPES, type FieldTypeKey } from '@erp/records/model';
import { Button, buttonVariants, cn } from '@erp/ui';
import { createContext, useContext, useEffect, useMemo, useRef } from 'react';
import {
  type ActionProps,
  type CombinatorSelectorProps,
  type Field,
  type FieldSelectorProps,
  findPath,
  type OperatorSelectorProps,
  prepareRuleGroup,
  QueryBuilder,
  type RuleGroupType,
  type ValueEditorProps,
  ValueSelector,
} from 'react-querybuilder';
import { ErrorList, selectClass } from '../forms/parts.tsx';
import { fromLines } from './model.ts';
import type {
  ConditionField,
  ConditionIds,
  ConditionLookups,
  ConditionNames,
  ConditionVariable,
  Line,
  Lines,
  WordsNode,
  WordsValue,
} from './types.ts';
import { isVar, type Loaded, useLoaded, useNameOf, ValueControl } from './values.tsx';
import { idsIn, sentenceOf } from './words.ts';

export interface ConditionLinesProps {
  lines: Lines;
  onLines(lines: Lines): void;
  fields: readonly ConditionField[];
  variables?: readonly ConditionVariable[] | undefined;
  lookups?: ConditionLookups | undefined;
  label: string;
}

/**
 * What `ExprEditor` does otherwise: the operators its own conversion reads, and a new yes or no.
 * `ConditionEditor` gives the names its caller already knows, for ids no lookup answers for.
 */
export const LineOptions = createContext<{
  names?: ConditionNames | undefined;
  operators?: ((type: FieldTypeKey) => readonly string[]) | undefined;
  booleanDefault?: boolean | undefined;
}>({});

const allOperators = (type: FieldTypeKey): string[] => [
  ...(FIELD_TYPES[type].ops as readonly string[]),
  'empty',
  'notEmpty',
];

const NONE: readonly ConditionVariable[] = [];
const NO_LOOKUPS: ConditionLookups = {};

/**
 * The lines as a tree for words. A comparison keeps the variables and the literal ids it names;
 * an unfinished one is in it too. "Is empty" has no right side, whatever the line still holds.
 */
export function wordsOfLines(lines: Lines): WordsNode {
  const items = lines.rules.map((rule): WordsNode => {
    if ('rules' in rule) return wordsOfLines(rule);
    const unary = rule.operator === 'empty' || rule.operator === 'notEmpty';
    const entries = unary ? [] : Array.isArray(rule.value) ? rule.value : [rule.value];
    const values = entries.flatMap((e): WordsValue[] => {
      if (isVar(e)) return [{ var: e.var }];
      // An id as it is stored, however it was typed.
      return typeof e === 'string' && e !== '' ? [{ value: e.trim().toLowerCase() }] : [];
    });
    const line: WordsNode = {
      kind: 'line',
      field: rule.field,
      op: rule.operator === 'notEmpty' ? 'empty' : rule.operator,
      values,
    };
    return rule.operator === 'notEmpty' ? { kind: 'not', item: line } : line;
  });
  const group: WordsNode = { kind: lines.combinator === 'or' ? 'any' : 'all', items };
  return lines.not ? { kind: 'not', item: group } : group;
}

/** A line that lost what its value was for, when the operator changed, holds no hidden value. */
function tidy(group: Lines, variables: readonly ConditionVariable[]): Lines {
  let changed = false;
  const rules = group.rules.map((rule) => {
    const next = 'rules' in rule ? tidy(rule, variables) : tidyLine(rule, variables);
    changed ||= next !== rule;
    return next;
  });
  return changed ? { ...group, rules } : group;
}

function tidyLine(line: Line, variables: readonly ConditionVariable[]): Line {
  const { operator: op, value } = line;
  if (op === 'in') {
    if (Array.isArray(value)) return line;
    return { ...line, value: value === '' || value === undefined ? [] : [value] };
  }
  if (op === 'hasAny' || op === 'hasAll' || op === 'empty' || op === 'notEmpty') return line;
  if (Array.isArray(value)) {
    return tidyLine({ ...line, value: value.length === 1 ? value[0] : '' }, variables);
  }
  if (!isVar(value)) return line;
  const variable = variables.find((v) => v.name === value.var);
  const refused = variable?.kind === 'list' || (op === 'ne' && variable?.mayBeEmpty);
  return refused ? { ...line, value: '' } : line;
}

interface Context {
  fields: ReadonlyMap<string, ConditionField>;
  variables: readonly ConditionVariable[];
  lookups: ConditionLookups;
  people: Loaded;
  records: Loaded;
  removeLabel(line: Line): string;
}

function LineValue(props: ValueEditorProps) {
  const context = props.context as Context;
  const field = context.fields.get(props.field);
  if (!field || props.operator === 'empty' || props.operator === 'notEmpty') return null;
  return (
    <ValueControl
      field={field}
      op={props.operator}
      value={props.value}
      onValue={props.handleOnChange}
      variables={context.variables}
      lookups={context.lookups}
      people={context.people}
      records={context.records}
      className={props.className}
    />
  );
}

/**
 * A button that shows a cross. Its text for a screen reader is what it does (`text`); its name,
 * where there is more to say, also what it takes away (`label`).
 */
function Remove({
  className,
  label,
  text,
  handleOnClick,
}: ActionProps & { label: string; text: string }) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className={cn('ms-auto', className)}
      aria-label={label}
      title={label}
      onClick={(e) => handleOnClick(e)}
    >
      <span aria-hidden="true">×</span>
      <span className="sr-only">{text}</span>
    </Button>
  );
}

function RemoveLine(props: ActionProps) {
  const { t } = useTranslation('records');
  const context = props.context as Context;
  const label = context.removeLabel(props.ruleOrGroup as Line);
  return <Remove {...props} label={label} text={t('list.editor.removeRule')} />;
}

function RemoveGroup(props: ActionProps) {
  const { t } = useTranslation('records');
  const label = t('list.editor.removeGroup');
  return <Remove {...props} label={label} text={label} />;
}

/** The library names its selects with a `title` alone, which not every screen reader reads. */
const CONTROLS = {
  combinatorSelector: named<CombinatorSelectorProps>(ValueSelector),
  fieldSelector: named<FieldSelectorProps>(ValueSelector),
  operatorSelector: named<OperatorSelectorProps>(ValueSelector),
  valueEditor: LineValue,
  removeRuleAction: RemoveLine,
  removeGroupAction: RemoveGroup,
};

const select = cn(selectClass, 'w-auto max-w-full');
const add = buttonVariants({ variant: 'outline' });
/**
 * At phone width a line's controls stand under each other, each stretched over the column (hence
 * `w-auto`).
 */
const CLASSES = {
  ruleGroup: 'flex min-w-0 flex-col gap-2 rounded-lg border bg-card p-3',
  header: 'flex flex-col flex-wrap gap-2 sm:flex-row',
  body: 'flex min-w-0 flex-col gap-4 sm:gap-2.5',
  rule: 'flex min-w-0 flex-col flex-wrap gap-2 sm:flex-row',
  fields: select,
  operators: select,
  combinators: select,
  notToggle: 'flex items-center gap-2 py-2',
  addRule: add,
  addGroup: add,
};

export function ConditionLines({
  lines,
  onLines,
  fields,
  variables = NONE,
  lookups = NO_LOOKUPS,
  label,
}: ConditionLinesProps) {
  const { t, i18n } = useTranslation('builder');
  const { t: tr } = useTranslation('records');
  const lang = i18n.language;
  const options = useContext(LineOptions);

  const byId = useMemo(() => new Map(fields.map((f) => [f.id, f])), [fields]);
  const nameOfField = useMemo(
    () => (f: ConditionField) =>
      (typeof f.name === 'string' ? f.name : pickText(f.name, lang)) || t('condition.gone.field'),
    [lang, t],
  );
  const qbFields: Field[] = useMemo(
    () =>
      fields.map((f) => ({
        name: f.id,
        value: f.id,
        label: nameOfField(f),
        operators: (options.operators ?? allOperators)(f.type).map((op) => ({
          name: op,
          value: op,
          label: op === 'in' ? t('condition.op.in') : tr(`list.op.${op}`),
          ...(op === 'empty' || op === 'notEmpty' ? { arity: 'unary' as const } : {}),
        })),
        ...(f.type === 'boolean' && options.booleanDefault !== undefined
          ? { defaultValue: options.booleanDefault }
          : {}),
      })),
    [fields, nameOfField, options, t, tr],
  );

  // Ids stay as they are, so a line keeps its controls (and their focus) from render to render.
  const query = useMemo(() => prepareRuleGroup(lines as unknown as RuleGroupType), [lines]);

  // The names the chosen ids have.
  const fieldNames: ConditionNames['fields'] = useMemo(
    () =>
      Object.fromEntries(
        fields.map((f) => [
          f.id,
          {
            name: nameOfField(f),
            type: f.type,
            ...(f.targetTypeId === undefined ? {} : { targetTypeId: f.targetTypeId }),
            options: Object.fromEntries(
              (f.options ?? []).map((o) => [o.id, (o.label && pickText(o.label, lang)) || o.id]),
            ),
          },
        ]),
      ),
    [fields, nameOfField, lang],
  );
  // The same object as long as the same ids are chosen: what the lines are given hangs on it.
  const idsText = JSON.stringify(idsIn(wordsOfLines(lines), fieldNames));
  const ids = useMemo(() => JSON.parse(idsText) as ConditionIds, [idsText]);
  const people = useLoaded(ids.people, lookups.people?.names);
  const typeOf = useMemo(
    () =>
      new Map(
        Object.entries(ids.records).flatMap(([type, list]) =>
          list.map((id) => [id, type] as const),
        ),
      ),
    [ids],
  );
  const recordLabels = lookups.recordLabels;
  const records = useLoaded(
    [...typeOf.keys()],
    recordLabels &&
      (async (wanted) => {
        const types = [...new Set(wanted.map((id) => typeOf.get(id) as string))];
        const found = await Promise.all(
          types.map((type) =>
            recordLabels(
              type,
              wanted.filter((id) => typeOf.get(id) === type),
            ),
          ),
        );
        return Object.assign({}, ...found) as Record<string, string>;
      }),
  );

  // A remove button says what its line shows: a name that is still loading, or that nobody here can
  // look up, does not make a person or a unit "not here any more".
  const nameOf = useNameOf();
  const names: ConditionNames = useMemo(() => {
    const known = (map: Readonly<Record<string, string>> | undefined, id: string) =>
      (map && Object.hasOwn(map, id) ? map[id] : undefined) ?? t('condition.gone.value');
    return {
      fields: fieldNames,
      variables: Object.fromEntries(variables.map((v) => [v.name, v.label])),
      units: Object.fromEntries(
        lookups.units
          ? lookups.units.map((u) => [u.id, u.label])
          : ids.units.map((id) => [id, known(options.names?.units, id)]),
      ),
      people: Object.fromEntries(
        ids.people.map((id) => [
          id,
          lookups.people ? nameOf(people, id, 'person') : known(options.names?.people, id),
        ]),
      ),
      records: recordLabels
        ? Object.fromEntries([...typeOf.keys()].map((id) => [id, nameOf(records, id, 'record')]))
        : (options.names?.records ?? {}),
    };
  }, [
    fieldNames,
    variables,
    lookups,
    ids,
    options,
    people,
    records,
    recordLabels,
    typeOf,
    nameOf,
    t,
  ]);
  // The library draws a line again when it is given anything new, and a condition may have a hundred
  // lines: what they share (this, the buttons' callbacks, the texts) is new only when it changed.
  const context: Context = useMemo(
    () => ({
      fields: byId,
      variables,
      lookups,
      people,
      records,
      removeLabel(line) {
        const done = fromLines({ combinator: 'and', rules: [line] }, fields, variables, lang);
        if (done.status !== 'complete') {
          const field = byId.get(line.field);
          return t('condition.removeOpen', {
            field: field ? nameOfField(field) : t('condition.gone.field'),
          });
        }
        // The literals in their stored form: an amount, a number, a whole instant.
        const root = done.value.root as unknown as { op: string; right?: unknown; arg?: unknown };
        const node = root.op === 'not' ? (root.arg as typeof root) : root;
        const item: WordsNode = {
          kind: 'line',
          field: line.field,
          op: node.op,
          values: node.right === undefined ? [] : ([node.right].flat() as WordsValue[]),
        };
        const shown: WordsNode = root.op === 'not' ? { kind: 'not', item } : item;
        const what = sentenceOf(shown, names, (key, values) => String(t(key, values ?? {})), lang);
        return t('condition.remove', { what });
      },
    }),
    [byId, fields, variables, lookups, people, records, names, nameOfField, lang, t],
  );

  // Where the focus goes after a line or a group was added or removed.
  const root = useRef<HTMLDivElement>(null);
  const focus = useRef<{ path: number[]; removed: boolean }>(undefined);
  useEffect(() => {
    const next = focus.current;
    if (!next || !query) return;
    focus.current = undefined;
    const at = (path: number[]) =>
      root.current?.querySelector<HTMLElement>(`[data-path="${JSON.stringify(path)}"]`);
    const target =
      at(next.path)?.querySelector<HTMLElement>('select, input, button') ??
      (next.removed
        ? at(next.path.slice(0, -1))?.querySelector<HTMLElement>('.ruleGroup-addRule')
        : undefined);
    target?.focus();
  }, [query]);
  const latest = useRef(onLines);
  latest.current = onLines;
  const changes = useMemo(() => {
    const adding = (_what: unknown, parent: number[], all: RuleGroupType) => {
      const group = findPath(parent, all) as RuleGroupType | null;
      focus.current = { path: [...parent, group?.rules.length ?? 0], removed: false };
      return true;
    };
    return {
      onAddRule: adding,
      onAddGroup: adding,
      onRemove: (_what: unknown, path: number[]) => {
        focus.current = { path, removed: true };
        return true;
      },
      onQueryChange: (next: RuleGroupType) =>
        latest.current(tidy(next as unknown as Lines, variables)),
    };
  }, [variables]);

  const words = useMemo(
    () => ({
      combinators: [
        { name: 'and', value: 'and', label: tr('list.editor.and') },
        { name: 'or', value: 'or', label: tr('list.editor.or') },
      ],
      translations: {
        addRule: { label: tr('list.editor.addRule'), title: tr('list.editor.addRule') },
        addGroup: { label: tr('list.editor.addGroup'), title: tr('list.editor.addGroup') },
        removeRule: { label: '×', title: tr('list.editor.removeRule') },
        removeGroup: { label: '×', title: tr('list.editor.removeGroup') },
        fields: { title: tr('list.editor.fields') },
        operators: { title: tr('list.editor.operators') },
        value: { title: tr('list.editor.value') },
        combinators: { title: tr('list.editor.combinators') },
        notToggle: { label: tr('list.editor.not'), title: tr('list.editor.not') },
      },
    }),
    [tr],
  );

  return (
    <div
      ref={root}
      data-slot="condition-lines"
      {...(label ? { role: 'group', 'aria-label': label } : {})}
      className="min-w-0 text-sm"
    >
      <QueryBuilder
        fields={qbFields}
        query={query}
        context={context}
        enableMountQueryChange={false}
        showNotToggle
        controlElements={CONTROLS}
        controlClassnames={CLASSES}
        {...words}
        {...changes}
      />
      {moneyWithTwoReadings(lines, fields, lang) ? (
        <ErrorList errors={[tr('field.twoReadings', { sign: decimalSign(lang) })]} />
      ) : null}
    </div>
  );
}
