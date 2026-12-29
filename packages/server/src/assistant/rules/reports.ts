// The rows of `reports` (packages/api-contract/src/contract/reports.ts).
import { defineRules } from './registry.ts';

defineRules('reports', {
  export: {
    class: 'write',
    about: 'Makes a PDF or spreadsheet of a report page, kept for the user alone.',
    words: ['pdf', 'excel', 'xlsx', 'download'],
    repeat: 'command',
    ids: { pageId: 'page' },
  },
});
