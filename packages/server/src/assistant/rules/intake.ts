// The rows of `intake` (packages/api-contract/src/contract/intake/). The assistant uses none of it:
// a project, its tables and its plan belong to one person, not even an administrator reads them, and
// they hold the rows and values of the customer's old system. The import has no screen yet, so no
// row names a `page`; the track that draws one adds it.
import { defineRules } from './registry.ts';

const WRITES =
  'It belongs to preparing an import of up to thousands of records, too many to check on a card.';
const PRIVATE =
  'It holds what one person stages from an old system: mass data that nobody else may read.';
const DELETES = 'It ends or deletes work on an import that the person has to see to judge.';
const LINK = 'It answers or completes a link that takes an export file by itself.';

defineRules('intake', {
  'projects.list': { class: 'never', why: PRIVATE },
  'projects.get': { class: 'never', why: PRIVATE },
  'projects.create': { class: 'never', why: WRITES },
  'projects.update': { class: 'never', why: WRITES },
  'projects.remove': { class: 'never', why: DELETES },
  'runs.get': { class: 'never', why: PRIVATE },
  'runs.cancel': { class: 'never', why: DELETES },
  'files.start': { class: 'never', why: LINK },
  'files.complete': { class: 'never', why: LINK },
  'files.remove': { class: 'never', why: DELETES },
  'collect.start': { class: 'never', why: WRITES },
  'tables.get': { class: 'never', why: PRIVATE },
  'plan.get': { class: 'never', why: PRIVATE },
  'plan.propose': { class: 'never', why: WRITES },
  'plan.save': { class: 'never', why: WRITES },
  'setup.get': { class: 'never', why: PRIVATE },
  'setup.propose': { class: 'never', why: WRITES },
  'setup.save': { class: 'never', why: WRITES },
  'setup.ops': { class: 'never', why: PRIVATE },
  'setup.settle': { class: 'never', why: WRITES },
  'setup.revert': { class: 'never', why: DELETES },
  'preview.start': { class: 'never', why: WRITES },
  'preview.get': { class: 'never', why: PRIVATE },
  'load.start': { class: 'never', why: WRITES },
  'report.get': { class: 'never', why: PRIVATE },
  'report.skipped': { class: 'never', why: PRIVATE },
});
