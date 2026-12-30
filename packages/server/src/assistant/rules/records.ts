// The rows of `records` (packages/api-contract/src/contract/records.ts).
import type { TenantContract } from '@erp/api-contract';
import { membersOf, permitCovers } from '../decide.ts';
import { groundsOf, idsOf, mergeGrounds, rowGrounds, rowsGrounds } from './grounds.ts';
import { defineRules } from './registry.ts';
import type { CardOf, CardRow, CardTools, CardType, CardValue, CoversOf } from './types.ts';

type Records = TenantContract['records'];
type Field = CardType['fields'][number];
type Members = Record<string, unknown>;

/** The value of a field as people read it: whatever stands for something else by its name. */
async function shownValue(
  field: Field,
  value: unknown,
  tools: CardTools,
  beside: Members,
  otherwise?: string,
): Promise<CardValue> {
  if (value === null || value === undefined) return null;
  const named = async (id: unknown): Promise<string> => {
    switch (field.type) {
      case 'choice':
      case 'multiChoice': {
        const option = field.options?.find((o) => o.id === id);
        return option ? tools.text(option.label) : (otherwise ?? tools.hide());
      }
      case 'reference':
      case 'multiReference':
        return tools.name('record', id, { typeId: field.targetTypeId }, otherwise);
      case 'user':
        return tools.name('person', id, {}, otherwise);
      case 'orgUnit':
        return tools.name('unit', id, {}, otherwise);
      case 'attachment':
        return tools.name('file', id, beside, otherwise);
      default:
        return typeof id === 'string' ? id : JSON.stringify(id);
    }
  };
  if (Array.isArray(value)) {
    const names: string[] = [];
    for (const each of value) names.push(await named(each));
    return names;
  }
  if (field.type === 'money' && typeof value === 'object') {
    const { amount, currency, ...more } = value as Members;
    if (typeof amount === 'number' && typeof currency === 'string' && !Object.keys(more).length) {
      return { amount, currency };
    }
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  return named(value);
}

/**
 * The card of a change of one record: its type, its name as the caller reads it now, and every
 * field of `values` with the new value and, for a record that is there, the one it has now.
 */
const recordCard =
  (isNew: boolean): CardOf =>
  async (ctx, input, tools) => {
    const { typeId, id, values } = input as Members;
    const type = tools.type(typeId);
    const readonly = (ctx.policy.types[type.id] ?? ctx.policy.all)?.readonly ?? [];
    const rows: CardRow[] = [{ labelKey: 'assistant:card.type', value: tools.text(type.name) }];
    const used = ['typeId'];
    let now: Members | undefined;
    if (!isNew) {
      now = await tools.values(type.id, id);
      const name = await tools.name('record', id, { typeId: type.id });
      rows.push({ labelKey: 'assistant:card.record', value: name });
      used.push('id');
    }
    if (typeof values === 'object' && values !== null && !Array.isArray(values)) {
      used.push('values');
      const beside = isNew ? {} : { typeId: type.id, recordId: id };
      for (const [fieldId, value] of Object.entries(values)) {
        const field = type.fields.find((f) => f.id === fieldId.toLowerCase());
        // Hidden from the caller, or no field at all: the card does not say which. The save drops
        // the value of a field the caller may only read, and one sent for a field it numbers,
        // computes or fills itself, so a card of it would promise too much.
        if (!field || readonly.includes(field.id) || field.autoNumber || field.filled) {
          return 'hidden';
        }
        const old = now && {
          // What a name of the past stands for may be gone, or not be the caller's to see.
          old: await shownValue(field, now[field.id], tools, beside, tools.own('unknown')),
        };
        rows.push({
          label: field.name,
          type: field.type,
          value: await shownValue(field, value, tools, beside),
          ...old,
        });
      }
    }
    return { rows, used };
  };

/**
 * The card of a deletion. When a field of any type points to records of this one, it also says what
 * the deletion does to the records that point to it: they are deleted too, or lose the link. How
 * many there are it does not say: the caller may not be able to read them.
 */
const removalCard: CardOf = async (ctx, input, tools) => {
  const card = await recordCard(false)(ctx, input, tools);
  if (card === 'hidden') return card;
  const { id } = tools.type((input as Members).typeId);
  const links = ctx.config.recordTypes
    .flatMap((type) => type.fields)
    .filter((field) => !field.unpublished && field.targetTypeId === id);
  const also = (key: string, when: boolean): CardRow[] =>
    when ? [{ labelKey: `assistant:card.${key}`, value: true }] : [];
  return {
    ...card,
    rows: [
      ...card.rows,
      ...also(
        'linkedDeleted',
        links.some((field) => field.onDelete === 'cascade'),
      ),
      ...also(
        'linkedEmptied',
        links.some((field) => field.onDelete !== 'cascade' && field.onDelete !== 'block'),
      ),
    ],
  };
};

/**
 * The permit's entry for a save of one record. The command id and the version read say nothing about
 * what is saved; any other member the permit cannot hold means it is not covered. A create that
 * names its record is a change `permitCovers` never covers.
 */
const recordCovers =
  (kind: 'create' | 'update'): CoversOf =>
  (permit, input) => {
    const members = membersOf(input);
    if (!members) return null;
    const { typeId, id, values, commandId: _, expectedVersion: __, ...more } = members;
    const fields = membersOf(values);
    if (!fields || Object.keys(more).length > 0) return null;
    return permitCovers(permit, {
      kind,
      typeId: typeId as string,
      recordId: id as string | undefined,
      values: Object.entries(fields).map(([fieldId, value]) => ({ fieldId, value })),
    });
  };

defineRules('records', {
  list: {
    class: 'read',
    about:
      'Lists records of one type with a filter, a sort order and pages. Use it to find or show records.',
    words: ['find', 'show', 'table', 'filter', 'rows'],
    grounds: groundsOf<Records['list']>((output) => rowsGrounds(output.rows)),
  },
  get: {
    class: 'read',
    about: 'Reads one record with all fields the user may see. Use it when the record is known.',
    words: ['open', 'show', 'read', 'details'],
    grounds: groundsOf<Records['get']>((output) => rowGrounds(output)),
  },
  totals: {
    class: 'read',
    about:
      'Counts, sums or averages records of one type, in groups if asked. Use it for how many and how much.',
    words: ['count', 'sum', 'average', 'report', 'statistics', 'how many'],
    grounds: 'overflow',
  },
  labels: {
    class: 'read',
    about: 'Gives the names of records whose ids are known. Use it to name linked records.',
    words: ['names', 'titles'],
    grounds: groundsOf<Records['labels']>((output, input) =>
      idsOf(input.typeId, Object.keys(output)),
    ),
  },
  // A field computed on read takes its value from other records too, and the output does not say
  // which (docs/design/part-07.md 2.21).
  computed: {
    class: 'read',
    about:
      'Computes the formula fields of known records that a list leaves out. Use it when such a value is asked for.',
    words: ['formula', 'calculated'],
    grounds: 'overflow',
  },
  create: {
    class: 'write',
    about: 'Creates one record of a type with the given field values. Use it to add something new.',
    words: ['add', 'new', 'register', 'enter'],
    repeat: 'command',
    // The company the record is made for: a ledger account gets the country pack of it.
    ids: { legalEntityId: 'entity' },
    card: recordCard(true),
    covers: recordCovers('create'),
  },
  update: {
    class: 'write',
    about:
      'Changes field values of one record, from the version last read. Use it to correct or fill in a record.',
    words: ['change', 'edit', 'set', 'correct', 'assign', 'move'],
    repeat: 'command',
    card: recordCard(false),
    covers: recordCovers('update'),
  },
  remove: {
    class: 'always',
    about: 'Deletes one record, from the version last read. Use it only when the user asks for it.',
    words: ['delete', 'erase', 'trash'],
    repeat: 'command',
    card: removalCard,
  },
  search: {
    class: 'read',
    about:
      'Finds records of any type by words in their text fields, best match first. Use it when the type is unknown.',
    words: ['find', 'look up', 'full text'],
    grounds: groundsOf<Records['search']>((output) => rowsGrounds(output.rows)),
  },
  // A change made because another record was deleted names that record as its cause.
  history: {
    class: 'read',
    about:
      'Shows the earlier versions of one record: who changed which field, and when. Use it for what changed.',
    words: ['versions', 'changes', 'audit', 'who changed'],
    grounds: groundsOf<Records['history']>((output, input) =>
      mergeGrounds(
        idsOf(input.typeId, [input.id]),
        ...output.entries.map(({ cause }) =>
          cause?.typeId !== undefined && cause.recordId !== undefined
            ? idsOf(cause.typeId, [cause.recordId])
            : {},
        ),
      ),
    ),
  },
  exportCsv: {
    class: 'never',
    why: 'It hands over all records of a type in one call; a list or totals answer a question.',
  },
  importCsv: {
    class: 'never',
    why: 'It writes up to thousands of records in one call, more than a person can check on a card.',
  },
  importStart: {
    class: 'never',
    why: 'It starts writing thousands of records in one call, more than a person can check on a card.',
  },
  // Counts, short keys of fields and reason codes; no id and no value of a record.
  importStatus: {
    class: 'read',
    about:
      "Tells how far one of the user's own file imports is, and which rows failed. Use it to follow an import.",
    words: ['csv', 'progress', 'upload'],
    grounds: 'none',
  },
  importCancel: {
    class: 'always',
    about:
      "Stops one of the user's own file imports that is not finished; records already saved stay.",
    words: ['csv', 'stop', 'abort'],
    repeat: 'safe',
    ids: { importId: 'import' },
  },
  uniqueStatus: {
    class: 'read',
    about:
      'Tells for one record type whether its unique fields are enforced, with examples of duplicates.',
    words: ['duplicates', 'double'],
    grounds: groundsOf<Records['uniqueStatus']>((output, input) =>
      idsOf(
        input.typeId,
        output.fields.flatMap((field) => field.sample),
      ),
    ),
  },
  uniqueRecheck: {
    class: 'always',
    about:
      'Checks a unique field for duplicates again. Use it after the duplicates it found were repaired.',
    words: ['duplicates', 'double', 'check again'],
    repeat: 'safe',
    ids: { fieldId: 'field' },
  },
});
