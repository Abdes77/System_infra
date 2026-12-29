// The alert `finder_canary_missing` (track TLFC, TLFCS23): the file that the import of the place
// catalogue needs to prove that its key reaches no tenant's file is not in the bucket
// (`finderCanaryMissing` of `@erp/server/adapters`). Asked once an hour by the `rules` part of the fleet
// tick, with the app's own key. Without a bucket there is nothing to tell. When the store does not
// answer the rule throws, and the engine then opens nothing and resolves nothing.
import { finderCanaryMissing } from '@erp/server/adapters';
import { type AlertRule, defineAlertRule } from './alerts.ts';

const CODE = 'finder_canary_missing';

export const finderCanaryRule = (look: () => Promise<boolean | null>): AlertRule =>
  defineAlertRule({
    code: CODE,
    severity: 'warning',
    subjectKind: 'platform',
    everySeconds: 3600,
    params: {},
    evaluate: async () => ((await look()) ? [{ key: CODE, subjectId: null, params: {} }] : []),
  });

export const FINDER_CANARY_RULE = finderCanaryRule(() => finderCanaryMissing());
