// The rows of `views` (packages/api-contract/src/contract/views.ts), by `<module>.<name>`. A view
// has the class of the procedure it stands for, and the words of both may not make the model use both.
import { defineRules } from './registry.ts';

defineRules('views', {
  'audit.entries': {
    class: 'never',
    why: 'It shows the rows of the log that `audit.list` keeps from the assistant.',
  },
});
