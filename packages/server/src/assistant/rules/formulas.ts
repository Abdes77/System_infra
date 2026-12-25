// The rows of `formulas` (packages/api-contract/src/contract/formulas.ts). None of them reads a
// record: they answer about the configuration.
import { defineRules } from './registry.ts';

defineRules('formulas', {
  check: {
    class: 'read',
    about: "Checks a formula against the draft's fields and lists its problems, without saving it.",
    words: ['calculate', 'validate', 'expression'],
    grounds: 'none',
  },
  functions: {
    class: 'read',
    about:
      'Lists the functions of the formula language with their parameters. Use it before writing a formula.',
    words: ['calculate', 'syntax', 'help'],
    grounds: 'none',
  },
  plans: {
    class: 'read',
    about:
      'Gives the published computed fields, defaults, show conditions and rules of the record types.',
    words: ['calculate', 'rules', 'computed', 'validation'],
    grounds: 'none',
  },
  status: {
    class: 'read',
    about:
      'Tells how far the recalculation of stored computed fields is, and which of them failed.',
    words: ['calculate', 'recalculation', 'progress'],
    grounds: 'none',
  },
  retry: {
    class: 'always',
    about:
      'Starts the failed recalculation of a computed field again, over all records of its type.',
    words: ['calculate', 'recalculate', 'again'],
    repeat: 'safe',
    ids: { fieldId: 'field' },
  },
});
