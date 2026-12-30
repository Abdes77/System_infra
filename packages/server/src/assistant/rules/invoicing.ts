// The rows of `invoicing` (packages/api-contract/src/contract/invoicing.ts): what an invoice comes
// to, its posting, and the invoicing settings of a legal entity. All of it concerns money.
import { defineRules } from './registry.ts';
import type { CardRow } from './types.ts';

/** The money in a member of the input, or null when the call names none that can be read. */
function moneyIn(input: unknown, member: string): { amount: number; currency: string } | null {
  const money = (input as Record<string, { amount?: unknown; currency?: unknown } | undefined>)[
    member
  ];
  return typeof money?.amount === 'number' && typeof money.currency === 'string'
    ? { amount: money.amount, currency: money.currency }
    : null;
}

defineRules('invoicing', {
  // It names lines by their id and not by their type, and holds amounts of the invoice.
  'documents.calculate': {
    class: 'read',
    about:
      'Shows what an invoice comes to, and for a draft what stands against posting it. With taxPending the tax is not known; it is not 0.',
    words: ['invoice total', 'vat', 'moms', 'check the invoice', 'faktura'],
    grounds: 'overflow',
  },
  // It asks a tax provider that is paid per question, and each one counts against the day's limit: a
  // second call asks and counts again. So it never runs unasked, though it changes nothing.
  'documents.quote': {
    class: 'always',
    about:
      'Asks the paid tax service for the sales tax of a draft invoice whose tax is pending. Only when the user wants it.',
    words: ['sales tax', 'tax quote', 'tax pending', 'invoice total'],
    repeat: 'once',
    ids: { id: 'invoice' },
  },
  // A posted invoice has its number and never changes again. The posting is refused when the total
  // is another one by then, but only when the call names it: without it there is no card, so nobody
  // confirms an amount they did not see.
  'documents.post': {
    class: 'always',
    about:
      'Posts a draft invoice for good, with its number. Needs expectedTotal, the total worked out before. waiting_tax_provider means it is not posted yet.',
    words: ['book the invoice', 'finalise', 'issue the invoice', 'bokför'],
    repeat: 'command',
    ids: { id: 'invoice' },
    card: async (_ctx, input, tools) => {
      const value = moneyIn(input, 'expectedTotal') ?? tools.hide();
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
  // Amounts of an invoice that the answer names by its id and not by its type.
  'payments.list': {
    class: 'read',
    about: 'Lists the payments and refunds of an invoice, the newest day first, voided ones too.',
    words: ['paid', 'is the invoice paid', 'refunds', 'betalningar', 'inbetalning'],
    grounds: 'overflow',
  },
  // One row for the money, so that nobody reads an amount without its currency; minus is easily
  // overlooked, so a refund is said in words too.
  'payments.record': {
    class: 'always',
    about:
      'Records money received for a posted invoice, or with a negative amount money paid back. It moves no money itself.',
    words: ['invoice was paid', 'register a payment', 'refund', 'betalning', 'återbetalning'],
    repeat: 'command',
    ids: { documentId: 'invoice' },
    card: async (_ctx, input, tools) => {
      const value = moneyIn(input, 'amount') ?? tools.hide();
      const { paidOn } = input as { paidOn?: unknown };
      const day = typeof paidOn === 'string' ? paidOn : tools.hide();
      const rows: CardRow[] = [
        { labelKey: 'assistant:card.amount', type: 'money', value },
        ...(value.amount < 0 ? [{ labelKey: 'assistant:card.paysBack', value: true }] : []),
        { labelKey: 'assistant:card.paidOn', type: 'date', value: day },
      ];
      return { rows, used: ['amount', 'paidOn'] };
    },
  },
  // Never given back: a payment voided by mistake is recorded again. A second call is refused.
  'payments.void': {
    class: 'always',
    about:
      'Voids a payment of an invoice that was recorded by mistake; it stays in the list, with the reason.',
    words: ['undo a payment', 'cancel the payment', 'wrong payment', 'makulera betalning'],
    repeat: 'safe',
    ids: { id: 'payment' },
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
