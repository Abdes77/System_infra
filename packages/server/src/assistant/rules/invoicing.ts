// The rows of `invoicing` (packages/api-contract/src/contract/invoicing.ts): what an invoice comes
// to, its posting, and the invoicing settings of a legal entity. All of it concerns money.
import { defineRules } from './registry.ts';
import type { CardRow } from './types.ts';

/** The total the user was shown, or null when the call names none that can be read. */
function shownTotal(input: unknown): { amount: number; currency: string } | null {
  const total = (input as { expectedTotal?: { amount?: unknown; currency?: unknown } })
    .expectedTotal;
  return typeof total?.amount === 'number' && typeof total.currency === 'string'
    ? { amount: total.amount, currency: total.currency }
    : null;
}

defineRules('invoicing', {
  // It names lines by their id and not by their type, and holds amounts of the invoice.
  'documents.calculate': {
    class: 'read',
    about:
      'Shows what an invoice comes to: net, tax and total, and for a draft what stands against posting it.',
    words: ['invoice total', 'vat', 'moms', 'check the invoice', 'faktura'],
    grounds: 'overflow',
  },
  // A posted invoice has its number and never changes again. The posting is refused when the total
  // is another one by then, but only when the call names it: without it there is no card, so nobody
  // confirms an amount they did not see.
  'documents.post': {
    class: 'always',
    about:
      'Posts a draft invoice for good: it gets its number and never changes again. Needs expectedTotal, the total worked out before.',
    words: ['book the invoice', 'finalise', 'issue the invoice', 'bokför'],
    repeat: 'command',
    ids: { id: 'invoice' },
    card: async (_ctx, input, tools) => {
      const value = shownTotal(input) ?? tools.hide();
      return {
        rows: [{ labelKey: 'assistant:card.expectedTotal', type: 'money', value }],
        used: ['expectedTotal'],
      };
    },
  },
  // It posts nothing, but it concerns money: the draft gives back what the invoice charged. The card
  // names the invoice; what is given back is on the card of the credit note's own posting.
  'documents.credit': {
    class: 'always',
    about:
      'Makes the draft of a credit note of a posted invoice, with all its lines, to be changed and then posted.',
    words: ['credit note', 'credit the invoice', 'correct the invoice', 'refund', 'kreditfaktura'],
    repeat: 'command',
    ids: { id: 'invoice' },
  },
  // Bank accounts are printed on every invoice; pages are those of the configuration, no records.
  'settings.get': {
    class: 'read',
    about:
      'Shows the invoicing settings of a legal entity: payment terms, bank accounts, pages and footer.',
    words: ['payment terms', 'iban', 'bankgiro', 'plusgiro', 'ocr', 'peppol'],
    grounds: 'none',
  },
  // The version read makes a second call a conflict, also one that named none before the first save.
  'settings.set': {
    class: 'always',
    about:
      'Changes the invoicing settings of a legal entity: payment terms, bank accounts, pages and footer.',
    words: ['payment terms', 'iban', 'bankgiro', 'plusgiro', 'ocr', 'peppol'],
    repeat: 'safe',
    ids: { legalEntityId: 'entity', 'patch.printPageId': 'page', 'patch.emailPageId': 'page' },
    card: async (_ctx, input, tools) => {
      const patch = (input as { patch?: Record<string, unknown> | null }).patch;
      const rows: CardRow[] = [];
      const used: string[] = [];
      for (const member of ['printPageId', 'emailPageId']) {
        if (patch?.[member] !== null) continue;
        rows.push({ labelKey: `assistant:card.${member}`, value: tools.own('builtInPage') });
        used.push(`patch.${member}`);
      }
      return { rows, used };
    },
  },
});
