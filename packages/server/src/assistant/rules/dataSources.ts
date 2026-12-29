// The rows of `dataSources` (packages/api-contract/src/contract/data-sources.ts).
import { defineRules } from './registry.ts';

defineRules('dataSources', {
  // It sends the parameters to a system outside the workspace, with the workspace's credentials, and
  // each call counts against the month's limit, so it is asked although it saves nothing here.
  rows: {
    class: 'always',
    about: 'Gets the rows of a data source from the outside system it is connected to.',
    words: ['integrations', 'external', 'table', 'live data'],
    repeat: 'once',
    ids: { dataSourceId: 'dataSource' },
  },
});
