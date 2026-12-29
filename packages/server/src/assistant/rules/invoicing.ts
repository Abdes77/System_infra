// The rows of `invoicing` (packages/api-contract/src/contract/invoicing.ts): the invoicing settings of
// a legal entity. All of it concerns money.
import { defineRules } from './registry.ts';
import type { CardRow } from './types.ts';

defineRules('invoicing', {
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
