// The modules of the settings registry (`settings.module.*`): every setting has a source, a version
// and a write of its own.
import type { ModuleField } from '@erp/blocks';
import type { CatalogueSettings } from '@erp/module-registry/catalogue';
import { RuntimeDataError } from '../errors.ts';
import type { RuntimeApi } from '../RuntimeDataProvider.tsx';
import { byKey, inForce, type Keeping } from './keeping.ts';
import { problemsOfValue } from './problems.ts';

type Client = NonNullable<RuntimeApi['settings']>['module'];
type View = Awaited<ReturnType<Client['get']>>;
type Setting = View['settings'][number];

/** The layers whose stored value was skipped. */
function skippedOf(view: View, setting: Setting): ('preset' | 'tenant')[] {
  const layers = view.issues
    .filter((issue) => issue.key === setting.key && issue.reason !== 'unknown_key')
    .map((issue) => issue.layer);
  if (setting.tenant?.valid === false) layers.push('tenant');
  return [...new Set(layers)];
}

/** The setting this person is about to change. */
function editableOf(view: View, key: string): Setting {
  const setting = view.settings.find((one) => one.key === key);
  if (!setting) throw new RuntimeDataError('NOT_FOUND', 'No such setting');
  if (!setting.tenantEditable) throw new RuntimeDataError('FORBIDDEN', 'Set by us');
  return setting;
}

/** The view after a write of the tenant's own value: what was skipped of it is gone. */
const patched = (view: View, key: string, change: (setting: Setting) => Setting): View => ({
  ...view,
  settings: view.settings.map((one) => (one.key === key ? change(one) : one)),
  issues: view.issues.filter((issue) => !(issue.key === key && issue.layer === 'tenant')),
});

const valuesOf = (view: View) => byKey(view.settings, (setting) => setting.value);

/** `api` is read at each call: an oRPC client answers each property with a proxy of its own. */
export function registryKeeping(
  api: RuntimeApi,
  module: string,
  entry: CatalogueSettings | undefined,
): Keeping<View> {
  const client = (): Client => {
    if (!api.settings) throw new RuntimeDataError('NOT_FOUND', 'The client has no settings');
    return api.settings.module;
  };
  const landed = (view: View, key: string, test: (now: Setting) => boolean): boolean => {
    const now = view.settings.find((one) => one.key === key);
    return now !== undefined && test(now);
  };
  return {
    keeps: 'registry',
    read: (ask) => ask(() => client().get({ module })),
    show: (view) => ({
      descriptions: view.settings.map((setting) => {
        const { key, labelKey, helpKey, field, tenantVersion, tenantEditable, inherited } = setting;
        const elsewhere = entry?.settings.find((one) => one.key === key)?.elsewhere;
        return {
          key,
          field: field as unknown as ModuleField,
          labelKey,
          ...(helpKey === null ? {} : { helpKey }),
          version: tenantVersion,
          editable: tenantEditable,
          inherited: { value: inherited.value, source: inherited.source },
          own: setting.tenant !== null,
          skipped: skippedOf(view, setting),
          ...(elsewhere ? { elsewhere } : {}),
        };
      }),
      values: valuesOf(view),
      sources: byKey(view.settings, (setting) => setting.source),
      version: null,
      canEdit: true,
      unknownKeys: [
        ...new Set(view.issues.filter((i) => i.reason === 'unknown_key').map((i) => i.key)),
      ],
    }),
    writes: (press) => ({
      saveOne: (key, value, options) =>
        press({
          of: key,
          sent: ['set', value, options],
          make(view) {
            const setting = editableOf(view, key);
            const expectedVersion = options ? options.version : setting.tenantVersion;
            return {
              send: () => client().set({ module, key, value, expectedVersion }),
              patch: (before, answer) => {
                const { version } = answer as Awaited<ReturnType<Client['set']>>;
                return patched(before, key, (one) => ({
                  ...one,
                  value,
                  source: 'tenant',
                  tenant: { value, version, valid: true },
                  tenantVersion: version,
                }));
              },
              landed: (after) =>
                landed(
                  after,
                  key,
                  (now) =>
                    now.tenantVersion !== expectedVersion &&
                    now.tenant !== null &&
                    inForce(now.value, value),
                ),
              problems: (error) => problemsOfValue(error, key),
            };
          },
        }),
      reset: (key, options) =>
        press({
          of: key,
          sent: ['reset', options],
          make(view) {
            const setting = editableOf(view, key);
            const expectedVersion = options ? options.version : setting.tenantVersion;
            if (expectedVersion === null) {
              // There was no own value: either there is none now, or somebody's first one came in
              // while this person typed, which is the same choice as after a save.
              return setting.tenant === null
                ? { status: 'saved' }
                : { status: 'conflict', current: valuesOf(view) };
            }
            return {
              send: () => client().reset({ module, key, expectedVersion }),
              patch: (before) =>
                patched(before, key, (one) => ({
                  ...one,
                  value: one.inherited.value,
                  source: one.inherited.source,
                  tenant: null,
                })),
              landed: (after) => landed(after, key, (now) => now.tenant === null),
              problems: (error) => problemsOfValue(error, key),
            };
          },
        }),
    }),
  };
}
