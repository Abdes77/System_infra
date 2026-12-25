// The names a formula of a workflow may use at a place, with the words to show for them, in the
// shape of TUI05's `FormulaName`. Whether a name answers is asked of `workflowFormulaEnv`, the
// environment the check itself reads, with the variables of `scopeAt`; this file only lists what
// to ask about.
import { type LiveObject, workflowFormulaEnv } from '@erp/config';
import { type LocalizedText, text, type useTranslation } from '@erp/i18n';
import { type RecordTypeDef, type SchemaView, SYSTEM_FIELDS } from '@erp/records/model';
import { type ScopeEntry, scopeAt, type Trigger } from '@erp/workflow';

export interface WorkflowName {
  name: string;
  label: string;
  kind: 'field' | 'system' | 'relation' | 'variable';
  options?: readonly { id: string; label: string }[];
  /** What may follow the name after a dot. */
  children?: () => readonly WorkflowName[];
}

type NamedField = RecordTypeDef['fields'][number] & {
  name: LocalizedText;
  optionLabels?: Record<string, LocalizedText | undefined>;
};

/** A `SchemaView` that keeps the names of types and fields, and the options' labels. */
export interface WorkflowNameSchema extends SchemaView {
  types: (RecordTypeDef & { fields: NamedField[] })[];
  /** The words of a system name or a variable of the trigger; absent: the name itself. */
  words?: (name: string) => string | undefined;
}

/** The `words` of `workflowNameSchema` from the catalog: the variables of the trigger and the system names. */
export function workflowWords(t: ReturnType<typeof useTranslation>['t']) {
  return (name: string): string => {
    if (name === 'old') return t('workflowEditor:inputs.names.old');
    if (name === 'trigger_user') return t('workflowEditor:inputs.names.trigger_user');
    if (name === 'input') return t('workflowEditor:inputs.names.input');
    return t(`records:list.system.${name}` as never, { defaultValue: name });
  };
}

/** The record types of the draft as `workflowNamesAt` reads them. */
export function workflowNameSchema(
  objects: readonly LiveObject[],
  words?: (name: string) => string | undefined,
): WorkflowNameSchema {
  const fields = objects.flatMap((o) => (o.kind === 'field' ? [o] : []));
  return {
    ...(words ? { words } : {}),
    types: objects.flatMap((o) =>
      o.kind === 'record_type'
        ? [
            {
              id: o.id,
              key: o.key,
              storage: o.body.storage,
              fields: fields
                .filter((f) => f.body.typeId === o.id)
                .sort((a, b) => a.body.order - b.body.order)
                .map((f) => ({
                  id: f.id,
                  key: f.key,
                  type: f.body.type,
                  name: f.body.name,
                  ...(f.body.targetTypeId === undefined
                    ? {}
                    : { targetTypeId: f.body.targetTypeId }),
                  ...(f.body.options === undefined
                    ? {}
                    : {
                        options: f.body.options.map((x) => ({ id: x.id })),
                        optionLabels: Object.fromEntries(
                          f.body.options.map((x) => [x.id, x.label]),
                        ),
                      }),
                })),
            },
          ]
        : [],
    ),
  };
}

/** A path walks at most two references (docs/FORMULAS.md, "Names"). */
const HOPS = 2;

/** The environment of the check, and what it answers. */
type Env = ReturnType<typeof workflowFormulaEnv>;
type Info = ReturnType<Env['field']>;

/** The trigger of a body that may be unfinished; one that names no record when it cannot be read. */
function triggerOf(body: unknown): Trigger {
  const trigger = (body as { trigger?: Trigger } | null | undefined)?.trigger;
  if (trigger?.kind === 'record' && !Array.isArray(trigger.on)) return { kind: 'button' };
  return trigger ?? { kind: 'button' };
}

export function workflowNamesAt(
  body: unknown,
  stepId: string,
  schema: WorkflowNameSchema,
  lang: string,
): WorkflowName[] {
  const types = new Map(schema.types.map((t) => [t.id, t]));
  const words = (name: string) => schema.words?.(name) ?? name;

  /**
   * Fields, then system names, of a type, as far as `field` answers them; `hops` references may
   * still be walked from here.
   */
  function namesOf(typeId: string, field: (name: string) => Info, hops: number): WorkflowName[] {
    const type = types.get(typeId);
    if (!type) return [];
    const out: WorkflowName[] = [];
    const add = (name: string, label: string, kind: 'field' | 'system', def?: NamedField) => {
      const info = field(name);
      if (!info || info.unusable) return;
      const options = def?.options?.map((o) => ({
        id: o.id,
        label: text(def.optionLabels?.[o.id], lang) || o.id,
      }));
      const walk =
        hops > 0 && info.target && def?.targetTypeId
          ? { env: info.target, typeId: def.targetTypeId }
          : undefined;
      out.push({
        name,
        label,
        kind: walk ? 'relation' : kind,
        ...(options ? { options } : {}),
        ...(walk ? { children: () => namesOf(walk.typeId, walk.env.field, hops - 1) } : {}),
      });
    };
    for (const f of type.fields) add(f.key, text(f.name, lang) || f.key, 'field', f);
    // A formula names a system field by its column, an owner without `_id`. The environment decides:
    // `version` has no name there, and a field of the same key answers instead and is listed above.
    for (const [id, { column }] of Object.entries(SYSTEM_FIELDS)) {
      const name = column.replace(/_id$/, '');
      if (field(name)?.id === id) add(name, words(id), 'system');
    }
    return out;
  }

  const trigger = triggerOf(body);
  const scope = scopeAt(body, stepId);
  const env = workflowFormulaEnv(schema, trigger, scope);
  const typeId = 'typeId' in trigger ? trigger.typeId : undefined;
  const own = typeId === undefined ? [] : namesOf(typeId, env.field, HOPS);

  /** A variable; undefined where the check has none, or nothing of it can be named. */
  function variableOf(entry: ScopeEntry): WorkflowName | undefined {
    const value = env.variable(entry.name);
    if (value === undefined) return undefined;
    const name: WorkflowName = { name: entry.name, label: words(entry.name), kind: 'variable' };
    if (typeof value !== 'object' || !('record' in value) || typeof value.record !== 'object') {
      return name;
    }
    const { field } = value.record;
    const members = (list: { name: string }[]): WorkflowName[] =>
      list.flatMap((m) =>
        field(m.name) ? [{ name: m.name, label: m.name, kind: 'field' as const }] : [],
      );
    const children =
      entry.kind === 'record'
        ? () => namesOf(entry.typeId, field, 0)
        : entry.kind === 'inputs'
          ? () => members(entry.inputs)
          : entry.kind === 'outputs'
            ? () => members(entry.outputs)
            : () => [];
    return children().length > 0 ? { ...name, children } : undefined;
  }

  const taken = new Set<string>();
  const variables = scope.flatMap((entry) => {
    if (taken.has(entry.name)) return [];
    const variable = variableOf(entry);
    if (!variable) return [];
    taken.add(entry.name);
    return [variable];
  });
  return [...own, ...variables];
}

/** A name, or a name and one step below it, that stands as a value by itself. */
export interface WorkflowValue {
  path: string;
  labels: string[];
}

/** What "Insert a value" offers: longer paths are typed. */
export function workflowValues(names: readonly WorkflowName[]): WorkflowValue[] {
  return names.flatMap((n) => [
    // A record variable is only named with one of its fields.
    ...(n.kind === 'variable' && n.children ? [] : [{ path: n.name, labels: [n.label] }]),
    ...(n.children?.() ?? []).map((c) => ({
      path: `${n.name}.${c.name}`,
      labels: [n.label, c.label],
    })),
  ]);
}
