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

const PAGE = '/settings/data-imports';

defineRules('intake', {
  'projects.list': { class: 'never', why: PRIVATE, page: PAGE },
  'projects.get': { class: 'never', why: PRIVATE, page: PAGE },
  'projects.create': { class: 'never', why: WRITES, page: PAGE },
  'projects.update': { class: 'never', why: WRITES, page: PAGE },
  'projects.remove': { class: 'never', why: DELETES, page: PAGE },
  'runs.get': { class: 'never', why: PRIVATE, page: PAGE },
  'runs.cancel': { class: 'never', why: DELETES, page: PAGE },
  'files.start': { class: 'never', why: LINK, page: PAGE },
  'files.complete': { class: 'never', why: LINK, page: PAGE },
  'files.remove': { class: 'never', why: DELETES, page: PAGE },
  'collect.start': { class: 'never', why: WRITES, page: PAGE },
  'tables.get': { class: 'never', why: PRIVATE, page: PAGE },
  'plan.get': { class: 'never', why: PRIVATE, page: PAGE },
  'plan.propose': { class: 'never', why: WRITES, page: PAGE },
  'plan.save': { class: 'never', why: WRITES, page: PAGE },
  'plan.suggest': { class: 'never', why: PRIVATE, page: PAGE },
});
