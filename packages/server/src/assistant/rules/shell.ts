// The rows of `shell` (packages/api-contract/src/contract/shell.ts).
import { defineRules } from './registry.ts';

defineRules('shell', {
  module: {
    class: 'never',
    why: 'It is the page of a module the workspace lacks: it asks the payment provider for prices.',
  },
});
