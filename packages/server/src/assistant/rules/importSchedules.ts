// The rows of `importSchedules` (packages/api-contract/src/contract/import-schedules.ts). What makes
// a schedule write is not offered, as `records.importStart` is not; stopping one is.
import { defineRules } from './registry.ts';

const WRITES =
  'It lets an outside system write thousands of records, more than a person can check on a card.';

const PAGE = '/settings/imports';

defineRules('importSchedules', {
  // The input of a definition is the customer's own JSON, which can hold the id of a record.
  list: {
    class: 'read',
    about: 'Lists the scheduled imports from outside systems with their next and latest runs.',
    words: ['sync', 'integrations', 'automatic import', 'csv'],
    grounds: 'overflow',
  },
  pause: {
    class: 'always',
    about: 'Stops a scheduled import from running until somebody starts it again.',
    words: ['stop', 'sync', 'disable'],
    repeat: 'safe',
    ids: { id: 'importSchedule' },
  },
  remove: {
    class: 'always',
    about: 'Deletes a scheduled import; the records it wrote stay. Use it only when the user asks.',
    words: ['delete', 'sync'],
    repeat: 'safe',
    ids: { id: 'importSchedule' },
  },
  create: { class: 'never', why: WRITES, page: PAGE },
  resume: { class: 'never', why: WRITES, page: PAGE },
  runNow: { class: 'never', why: WRITES, page: PAGE },
  update: { class: 'never', why: WRITES, page: PAGE },
  preview: {
    class: 'never',
    why: 'It calls the outside system to try a definition while a person sets up an import.',
    page: PAGE,
  },
});
