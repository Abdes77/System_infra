// The rows of `finance` (packages/api-contract/src/contract/finance.ts): the locked periods, tax
// codes, tax settings and tax registrations of a legal entity, its account with the US tax provider,
// and VAT number checks. All of it concerns money.
import { defineRules } from './registry.ts';
import { type CardOf, nullMeans } from './types.ts';

/** The areas with a word of their own at `assistant.card.area<Name>`; another shows as stored. */
const AREA_WORDS: Readonly<Record<string, string>> = {
  sales: 'areaSales',
  purchases: 'areaPurchases',
  inventory: 'areaInventory',
  ledger: 'areaLedger',
  all: 'areaAll',
};
/**
 * The company, the area by its word, the day with the day its lock stands at now, and what the
 * change does. A reopening speaks of its own lock only: an area is also closed by the lock of `all`,
 * and one of its own can still stand when that is reopened.
 */
const periodCard =
  (effect: 'periodCloses' | 'periodOpens'): CardOf =>
  async (_ctx, input, tools) => {
    const { legalEntityId, area, through } = input as Record<string, unknown>;
    if (typeof area !== 'string' || typeof through !== 'string') return 'hidden';
    const word = Object.hasOwn(AREA_WORDS, area) ? AREA_WORDS[area] : undefined;
    const card = 'assistant:card';
    return {
      rows: [
        { labelKey: `${card}.entity`, value: await tools.name('entity', legalEntityId) },
        { labelKey: `${card}.area`, value: word ? tools.own(word) : area },
        {
          labelKey: `${card}.through`,
          type: 'date',
          value: through,
          old: await tools.lockedThrough(legalEntityId, area),
        },
        { labelKey: `${card}.${effect}`, value: true },
      ],
      used: ['legalEntityId', 'area', 'through'],
    };
  };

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
    card: periodCard('periodCloses'),
  },
  // The version it must name makes a second call a conflict.
  'periods.reopen': {
    class: 'always',
    about: 'Reopens locked periods of a legal entity, back to an earlier day, with a reason.',
    words: ['unlock', 'open the month', 'accounting period'],
    repeat: 'safe',
    ids: { legalEntityId: 'entity' },
    card: periodCard('periodOpens'),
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
  'taxProvider.get': {
    class: 'read',
    about: 'Shows the tax provider account a US legal entity calculates its sales tax with.',
    words: ['stripe tax', 'us sales tax', 'connected'],
    grounds: 'none',
  },
  // The version it must name makes a second call a conflict.
  'taxProvider.set': {
    class: 'always',
    about: 'Sets the Stripe account a US legal entity calculates its sales tax with.',
    words: ['stripe tax', 'us sales tax', 'connect'],
    repeat: 'safe',
    ids: { legalEntityId: 'entity' },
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
