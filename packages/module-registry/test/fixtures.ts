// Good declarations with every optional member, for the tests of this package.
import { f } from '@erp/settings-registry';
import { defineOperation, defineView } from '../src/index.ts';

const id = f.text({ minLength: 1 });

export const allMembers = defineView({
  module: 'members',
  name: 'all',
  kind: 'rows',
  labelKey: 'members:views.all',
  columns: {
    name: { type: 'text', labelKey: 'members:columns.name', sort: true, filter: true },
    state: {
      type: 'choice',
      labelKey: 'members:columns.state',
      filter: true,
      options: [
        { value: 'active', labelKey: 'members:states.active', tone: 'good' },
        { value: 'off', labelKey: 'members:states.off' },
      ],
    },
    teams: {
      type: 'multiChoice',
      labelKey: 'members:columns.teams',
      options: [{ value: 'sales', labelKey: 'members:teams.sales', tone: 'neutral' }],
    },
  },
  title: 'name',
  params: {
    unit: { field: id, labelKey: 'members:params.unit', helpKey: 'members:params.unit_help' },
    since: { field: f.nullable(f.time(), 'members:params.any'), labelKey: 'members:params.since' },
  },
  defaultSort: { column: 'name', dir: 'asc' },
  retired: true,
});

export const seats = defineView({
  module: 'members',
  name: 'seats',
  kind: 'one',
  labelKey: 'members:views.seats',
  columns: { used: { type: 'number', labelKey: 'members:columns.used' } },
  title: 'used',
});

export const removeMember = defineOperation({
  module: 'members',
  name: 'remove',
  procedure: 'members.remove',
  labelKey: 'members:operations.remove',
  helpKey: 'members:operations.remove_help',
  args: {
    userId: { field: id, labelKey: 'members:args.user' },
    ids: { field: f.list(id), labelKey: 'members:args.users', helpKey: 'members:args.users_help' },
    reason: {
      field: f.nullable(f.text(), 'members:args.no_reason'),
      labelKey: 'members:args.reason',
    },
  },
  row: { idArg: 'userId', version: true },
  batchArg: 'ids',
  commandId: true,
  confirm: {
    titleKey: 'members:confirm.title',
    textKey: 'members:confirm.text',
    tone: 'danger',
    typed: true,
    preview: 'members.seats',
  },
  refresh: ['members.all', 'records:contact', 'records:x_job'],
  doneKey: 'members:done.removed',
  errors: { last_admin: 'members:errors.last_admin' },
  result: 'redirect',
  redirectHosts: ['checkout.stripe.com', 'xn--bcher-kva.example'],
  retired: true,
});

export const readAgain = defineOperation({
  module: 'members',
  name: 'readAgain',
  procedure: 'members.refresh',
  labelKey: 'members:operations.read_again',
  args: { page: { field: f.number({ min: 1, max: 9 }), labelKey: 'members:args.page' } },
  toInput: ({ page }, { commandId }) => ({ page: page + 1, key: commandId }),
  quiet: true,
  refresh: [],
  doneKey: 'members:done.read_again',
  result: 'row',
});
