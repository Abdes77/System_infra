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
