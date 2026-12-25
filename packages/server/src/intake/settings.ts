// The intake module's setting (docs/design/part-40-core.md section 4.4, autobuild/SPEC.md Q40.109):
// what of an import may leave for the AI provider. Declared on the module settings registry, so
// `settings.module.set` (grant `customize`) stores and audits a change. `mayLeave` is the one
// answer every estimate, start and slice asks. This file imports nothing but
// `@erp/settings-registry`.
import { defineModule, defineSetting, f } from '@erp/settings-registry';

/** What may leave, from nothing to whole rows; each level includes the ones before it. */
export const AI_SENDS = ['off', 'names', 'examples', 'rows'] as const;
export type AiSends = (typeof AI_SENDS)[number];

/** The module and the key of its setting. */
export const INTAKE_MODULE = 'intake';
export const AI_SENDS_KEY = 'ai.sends';

export const intakeSettings = defineModule(INTAKE_MODULE, [
  defineSetting({
    module: INTAKE_MODULE,
    key: AI_SENDS_KEY,
    field: f.choice(AI_SENDS.map((value) => ({ value, labelKey: `intake:ai.options.${value}` }))),
    default: 'examples',
    tenantEditable: true,
    scopes: ['preset', 'tenant'],
    labelKey: 'intake:ai.sends',
    helpKey: 'intake:ai.sendsHelp',
  }),
]);

/**
 * Whether `what` may leave for the AI provider under the setting `sends`. `document` is any text or
 * picture of a document: it is full of values, so it leaves only with `examples` or `rows`, whatever
 * the document setting of another module says.
 */
export function mayLeave(
  sends: AiSends,
  what: 'names' | 'examples' | 'rows' | 'document',
): boolean {
  return AI_SENDS.indexOf(sends) >= AI_SENDS.indexOf(what === 'document' ? 'examples' : what);
}
