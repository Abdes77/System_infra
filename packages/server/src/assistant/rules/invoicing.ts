// The rows of `invoicing` (packages/api-contract/src/contract/invoicing.ts): what an invoice amounts
// to, its posting, and the invoicing settings of a legal entity. All of it concerns money.
import { defineRules } from './registry.ts';
import type { CardOf, CardRow } from './types.ts';

/** A page set back to null is the built-in page, not nothing. */
const settingsCard: CardOf = async (_ctx, input, tools) => {
  const { patch } = input as { patch?: Record<string, unknown> };
  const rows: CardRow[] = [];
  const used: string[] = [];
  for (const member of ['printPageId', 'emailPageId']) {
    if (patch?.[member] !== null) continue;
    rows.push({ labelKey: `assistant:card.${member}`, value: tools.own('builtInPage') });
    used.push(`patch.${member}`);
  }
  return { rows, used };
};

defineRules('invoicing', {
  // The amounts and the lines are of records, and the output does not name their types.
  'documents.calculate': {
    class: 'read',
    about:
      'Gives what an invoice amounts to, with its tax and with what still keeps it from posting.',
    words: ['total', 'vat', 'sales tax', 'draft', 'bill', 'check'],
    grounds: 'overflow',
  },
  // The input names the invoice by its id alone, so a card could not say which one it is.
  'documents.post': {
    class: 'never',
    why: 'A posted invoice can never be changed; no card here can name the invoice and its customer.',
  },
  'settings.get': {
    class: 'read',
    about:
      'Shows the invoicing settings of a legal entity: payment days, bank accounts and footer.',
    words: ['payment terms', 'iban', 'bankgiro', 'peppol'],
    grounds: 'none',
  },
  // After the first save the version it must name makes a second call a conflict.
  'settings.set': {
    class: 'always',
    about:
      'Changes the invoicing settings of a legal entity, such as payment days or bank accounts.',
    words: ['payment terms', 'iban', 'bankgiro', 'peppol', 'footer'],
    repeat: 'safe',
    ids: {
      legalEntityId: 'entity',
      'patch.printPageId': 'page',
      'patch.emailPageId': 'page',
    },
    card: settingsCard,
  },
});
