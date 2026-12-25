// The rows of `finance` (packages/api-contract/src/contract/finance.ts): the locked periods, tax
// codes, tax settings and tax registrations of a legal entity, and VAT number checks. All of it
// concerns money.
import { defineRules } from './registry.ts';
import { nullMeans } from './types.ts';

defineRules('finance', {
  'periods.list': {
    class: 'read',
    about: 'Lists up to which day the books of a legal entity are locked, for each area.',
    words: ['closed month', 'month end', 'close', 'accounting period'],
    grounds: 'none',
  },
  // Without the version it read, a second call would lock again what was reopened after the first.
  'periods.lock': {
    class: 'always',
    about:
      'Locks the periods of a legal entity up to a day: nothing dated until then can be posted.',
    words: ['close the month', 'month end', 'close the books', 'accounting period'],
    repeat: 'once',
    ids: { legalEntityId: 'entity' },
  },
  // The version it must name makes a second call a conflict.
  'periods.reopen': {
    class: 'always',
    about: 'Reopens locked periods of a legal entity, back to an earlier day, with a reason.',
    words: ['unlock', 'open the month', 'accounting period'],
    repeat: 'safe',
    ids: { legalEntityId: 'entity' },
  },
  'tax.codes.list': {
    class: 'read',
    about: 'Lists the tax codes of a legal entity with their rates on a day.',
    words: ['vat', 'rate', 'sales tax', 'moms'],
    grounds: 'none',
  },
  'tax.settings.get': {
    class: 'read',
    about: 'Shows which tax codes a legal entity offers, and its default codes.',
    words: ['vat', 'default', 'exemption'],
    grounds: 'none',
  },
  'tax.registrations.list': {
    class: 'read',
    about: 'Lists where a legal entity is registered for tax, with VAT numbers and days.',
    words: ['vat', 'oss', 'one-stop shop', 'sales tax permit'],
    grounds: 'none',
  },
  // The number of a customer and what the tax office says of it can stand in a record too.
  'vat.history': {
    class: 'read',
    about: 'Shows the stored checks of a VAT number, newest first.',
    words: ['valid', 'evidence', 'vies'],
    grounds: 'overflow',
  },
  // It asks the EU's service in the name of the workspace, and each call counts against the day's
  // limit; one without an answer is not stored, so a second call asks and counts again.
  'vat.check': {
    class: 'always',
    about: 'Checks with the EU service whether a VAT number is valid, and stores the answer.',
    words: ['vies', 'valid', 'customer number'],
    repeat: 'once',
    ids: { legalEntityId: 'entity' },
  },
  // The version read makes a second call a conflict.
  'tax.settings.set': {
    class: 'always',
    about: 'Changes which tax codes a legal entity offers, and its default codes.',
    words: ['vat', 'default', 'exemption'],
    repeat: 'safe',
    ids: { legalEntityId: 'entity' },
    card: nullMeans({
      offeredCodes: { label: 'offeredCodes', word: 'everything' },
      defaultSalesCode: { label: 'defaultSalesCode', word: 'packDefault' },
      defaultPurchaseCode: { label: 'defaultPurchaseCode', word: 'packDefault' },
    }),
  },
  // One per country, region and scheme: a second call is a conflict.
  'tax.registrations.create': {
    class: 'always',
    about: 'Adds a tax registration of a legal entity in a country.',
    words: ['vat', 'oss', 'one-stop shop', 'sales tax permit', 'register'],
    repeat: 'safe',
    ids: { legalEntityId: 'entity' },
    card: nullMeans({ validTo: { label: 'validTo', word: 'unlimited' } }),
  },
  'tax.registrations.update': {
    class: 'always',
    about: 'Changes the VAT number or the days of a tax registration.',
    words: ['vat', 'end', 'edit'],
    repeat: 'safe',
    ids: { id: 'registration' },
    card: async (_ctx, input, tools) =>
      (input as { patch?: { validTo?: unknown } }).patch?.validTo === null
        ? {
            rows: [{ labelKey: 'assistant:card.validTo', value: tools.own('unlimited') }],
            used: ['patch.validTo'],
          }
        : { rows: [], used: [] },
  },
  'tax.registrations.remove': {
    class: 'always',
    about:
      'Deletes a tax registration. Use it only when the user asks; one that ended gets an end day.',
    words: ['vat', 'oss', 'delete'],
    repeat: 'safe',
    ids: { id: 'registration' },
  },
});
