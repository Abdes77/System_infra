// The rows of `ledger` (packages/api-contract/src/contract/ledger.ts). A posted entry is never changed
// or deleted, and the settings say where every amount is booked: the person confirms each change.
import { defineRules } from './registry.ts';
import type { CardOf, CardRow } from './types.ts';

/**
 * The company, the account of each role by the role's words, and a start day taken away by a word. A
 * role that is not there ends the card: its name would be the model's own words.
 */
const settingsCard: CardOf = async (_ctx, input, tools) => {
  const { legalEntityId, patch } = input as { legalEntityId?: unknown; patch?: unknown };
  const { accounts, autopostFrom } = (patch ?? {}) as {
    accounts?: unknown;
    autopostFrom?: unknown;
  };
  const rows: CardRow[] = [
    { labelKey: 'assistant:card.entity', value: await tools.name('entity', legalEntityId) },
  ];
  const used = ['legalEntityId'];
  const roles = Object.entries(accounts ?? {});
  for (const [key, id] of roles) {
    const label = tools.accountRole(key);
    rows.push({ label, value: id === null ? null : await tools.name('account', id) });
  }
  if (roles.length > 0) used.push('patch.accounts');
  if (autopostFrom === null) {
    rows.push({ labelKey: 'assistant:card.autopostFrom', value: tools.own('noStartDay') });
    used.push('patch.autopostFrom');
  }
  return { rows, used };
};

defineRules('ledger', {
  // The sums of the lines, and faults at their places: values of records nobody names.
  'entries.check': {
    class: 'read',
    about: 'Checks a journal entry: its debit, credit and difference, and what stops its posting.',
    words: ['bookkeeping', 'voucher', 'balance', 'accounting'],
    grounds: 'overflow',
  },
  // The accounts by their ids alone.
  'settings.get': {
    class: 'read',
    about:
      'Shows the ledger settings of a legal entity: the account of each role and automatic posting.',
    words: ['bookkeeping', 'accounting', 'chart of accounts'],
    grounds: 'overflow',
  },
  'chart.install': {
    class: 'always',
    about: 'Adds the missing accounts of the country pack to the chart of a legal entity.',
    words: ['chart of accounts', 'bookkeeping', 'accounting'],
    repeat: 'command',
    ids: { legalEntityId: 'entity' },
  },
  'entries.post': {
    class: 'always',
    about: 'Posts a draft journal entry: it gets its number and can never be changed after.',
    words: ['bookkeeping', 'voucher', 'book', 'accounting'],
    repeat: 'command',
    ids: { id: 'journalEntry' },
  },
  'entries.reverse': {
    class: 'always',
    about: 'Undoes a posted journal entry by a new entry with debit and credit swapped.',
    words: ['bookkeeping', 'voucher', 'cancel', 'correct', 'storno'],
    repeat: 'command',
    ids: { id: 'journalEntry' },
  },
  // It sets what it names: a second call changes nothing.
  'settings.set': {
    class: 'always',
    about: 'Changes the ledger settings of a legal entity: account roles and automatic posting.',
    words: ['bookkeeping', 'accounting', 'chart of accounts'],
    repeat: 'safe',
    ids: { legalEntityId: 'entity' },
    card: settingsCard,
  },
});
