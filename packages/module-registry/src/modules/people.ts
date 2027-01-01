// The names of colleagues, for every member.
import { f } from '@erp/settings-registry';
import { defineModuleParts } from '../parts.ts';
import { defineView } from '../view.ts';

/**
 * Stands for `people.list` and answers a question as it does: at most 20 people for a text, up to
 * 100 for given ids, and no further page. It is no list of everybody: that is `members.all`, with
 * its grant (autobuild/SPEC.md, corrections, 18). The bounds are those of the twin,
 * `PEOPLE_QUERY_MAX` and `PEOPLE_IDS_MAX` of the API contract, which this package does not import.
 */
export const peopleAll = defineView({
  module: 'people',
  name: 'all',
  kind: 'rows',
  labelKey: 'people:all.label',
  columns: {
    name: { type: 'text', labelKey: 'people:all.columns.name' },
  },
  title: 'name',
  params: {
    query: {
      field: f.nullable(f.text({ maxLength: 80 }), 'people:all.params.noQuery'),
      labelKey: 'people:all.params.query',
    },
    ids: {
      field: f.nullable(f.list(f.text(), { maxItems: 100 }), 'people:all.params.noIds'),
      labelKey: 'people:all.params.ids',
    },
  },
});

export const people = defineModuleParts('people', { views: [peopleAll], operations: [] });
