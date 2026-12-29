// The rows of `money` (packages/api-contract/src/contract/money.ts).
// Whatever changes entities, currencies or rates concerns money.
import { defineRules } from './registry.ts';

defineRules('money', {
  context: {
    class: 'read',
    about:
      'Gives the legal entities by name, the base currency and the currencies money can be entered in.',
    words: ['currency', 'business'],
    grounds: 'none',
  },
  'currencies.list': {
    class: 'read',
    about: 'Lists the currencies the workspace has chosen and those that can be used.',
    words: ['money'],
    grounds: 'none',
  },
  'entities.list': {
    class: 'read',
    about: 'Lists the legal entities with registration, tax number, address and base currency.',
    words: ['business', 'vat', 'organisation number'],
    grounds: 'none',
  },
  'rates.list': {
    class: 'read',
    about: 'Lists the exchange rates entered by hand, newest day first, with a filter and pages.',
    words: ['currency', 'fx'],
    grounds: 'none',
  },
  'rates.table': {
    class: 'read',
    about:
      'Gives the rates of the usable currencies against one base on a day. Use it to convert an amount.',
    words: ['currency', 'fx', 'convert'],
    grounds: 'none',
  },
  // A counter can be kept per record: its scope then holds the id of one, without its type.
  'numbering.list': {
    class: 'read',
    about: 'Lists the number counters, such as invoice numbers, with the next number of each.',
    words: ['invoice number', 'sequence', 'series'],
    grounds: 'overflow',
  },
  'packs.defaults': {
    class: 'read',
    about: 'Gives what a country pack proposes for a new legal entity: currency, time zone, year.',
    words: ['country', 'localisation'],
    grounds: 'none',
  },
  'packs.list': {
    class: 'read',
    about: 'Lists the country packs with their countries, version and tax rules.',
    words: ['country', 'localisation', 'vat', 'tax'],
    grounds: 'none',
  },
  'packs.status': {
    class: 'read',
    about: 'Tells whether a legal entity has the pack of its country, and if a newer one exists.',
    words: ['country', 'localisation', 'update'],
    grounds: 'none',
  },
  'currencies.set': {
    class: 'always',
    about: 'Replaces the list of currencies the workspace uses.',
    words: ['add currency', 'money'],
    repeat: 'safe',
  },
  'entities.create': {
    class: 'always',
    about: 'Adds a legal entity with its code, name and base currency.',
    words: ['business', 'new'],
    repeat: 'safe',
  },
  'entities.setArchived': {
    class: 'always',
    about: 'Archives a legal entity, or brings an archived one back.',
    words: ['business', 'close'],
    repeat: 'safe',
    ids: { id: 'entity' },
  },
  'entities.setDefault': {
    class: 'always',
    about: 'Makes one legal entity the default, which sets the base currency of the workspace.',
    words: ['business', 'main'],
    repeat: 'safe',
    ids: { id: 'entity' },
  },
  'entities.update': {
    class: 'always',
    about: 'Changes details of a legal entity, from the version last read.',
    words: ['business', 'edit', 'address', 'vat'],
    repeat: 'safe',
    ids: { id: 'entity' },
  },
  'numbering.setNext': {
    class: 'always',
    about: 'Moves a number counter forward to a chosen next number; it never goes back.',
    words: ['invoice number', 'sequence', 'series', 'start'],
    repeat: 'safe',
    ids: { fieldId: 'field', scope: 'counter' },
  },
  // Up to date already: nothing is written.
  'packs.apply': {
    class: 'always',
    about: 'Applies the pack of its country to a legal entity, or its newer version.',
    words: ['country', 'localisation', 'vat', 'tax'],
    repeat: 'safe',
    ids: { legalEntityId: 'entity' },
  },
  'rates.remove': {
    class: 'always',
    about: 'Deletes one exchange rate that was entered by hand.',
    words: ['currency', 'fx'],
    repeat: 'safe',
  },
  'rates.set': {
    class: 'always',
    about: 'Enters or replaces the exchange rate of a currency pair for one day.',
    words: ['currency', 'fx'],
    repeat: 'safe',
  },
});
