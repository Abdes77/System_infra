// The knowledge base's setting (Q45.505): what of the business's facts may leave for an AI
// provider. Declared on the module settings registry: a workspace administrator sets it with
// `settings.module.set`, and `may-leave.ts` reads it. Only the tenant sets it: no staff preset or
// plan decides what leaves a company. The settings screen shows the default with an issue when a
// stored value is not valid; `may-leave.ts` treats such a row as `off`.
// This file imports nothing but `@erp/settings-registry`.
import { defineModule, defineSetting, f } from '@erp/settings-registry';

/** What leaves: no fact, the facts for everyone, or the internal facts too. */
export const AI_SENDS_VALUES = ['off', 'public', 'all'] as const;
export type AiSends = (typeof AI_SENDS_VALUES)[number];

/** The module and the key of the setting. */
export const KNOWLEDGE_MODULE = 'knowledge';
export const AI_SENDS = 'ai.sends';
/** The value without a row of the tenant. */
export const AI_SENDS_DEFAULT: AiSends = 'public';

export const knowledgeSettings = defineModule(KNOWLEDGE_MODULE, [
  defineSetting({
    module: KNOWLEDGE_MODULE,
    key: AI_SENDS,
    field: f.choice([
      { value: 'off', labelKey: 'knowledge:settings.aiSendsModes.off' },
      { value: 'public', labelKey: 'knowledge:settings.aiSendsModes.public' },
      { value: 'all', labelKey: 'knowledge:settings.aiSendsModes.all' },
    ]),
    default: AI_SENDS_DEFAULT,
    scopes: ['tenant'],
    tenantEditable: true,
    labelKey: 'knowledge:settings.aiSends',
    helpKey: 'knowledge:settings.aiSendsHelp',
  }),
]);
