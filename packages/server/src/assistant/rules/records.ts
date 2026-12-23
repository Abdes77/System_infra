// The rows of `records` (packages/api-contract/src/contract/records.ts).
import type { TenantContract } from '@erp/api-contract';
import { groundsOf, idsOf, mergeGrounds, rowGrounds, rowsGrounds } from './grounds.ts';
import { defineRules } from './registry.ts';

type Records = TenantContract['records'];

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
  },
  update: {
    class: 'write',
    about:
      'Changes field values of one record, from the version last read. Use it to correct or fill in a record.',
    words: ['change', 'edit', 'set', 'correct', 'assign', 'move'],
    repeat: 'command',
  },
  remove: {
    class: 'always',
    about: 'Deletes one record, from the version last read. Use it only when the user asks for it.',
    words: ['delete', 'erase', 'trash'],
    repeat: 'command',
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
  },
});
