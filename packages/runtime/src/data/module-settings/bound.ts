// The modules that keep their settings themselves (design part 60, 4.6): read and written as a whole
// with the module's own two procedures, whose answer and input the declaration translates.
import type { SettingInfo } from '@erp/blocks';
import type { CatalogueSettings } from '@erp/module-registry/catalogue';
import { RuntimeDataError } from '../errors.ts';
import type { RuntimeApi } from '../RuntimeDataProvider.tsx';
import { byKey, inForce, type Keeping } from './keeping.ts';
import { problemsOfForm } from './problems.ts';

type BoundModule = typeof import('@erp/module-registry/settings')['BOUND_SETTINGS'][number];

/** What was read, in the words of the settings, with the answer it came from. */
interface Form {
  /** Members a newer server sent go back as they came. */
  answer: unknown;
  descriptions: SettingInfo[];
  values: Record<string, unknown>;
  version: number | null;
  canEdit: boolean;
}

/** The declarations, loaded with the first read; whoever holds a `Form` has them. */
let declarations: readonly BoundModule[] = [];
function declarationOf(module: string): BoundModule {
  const found = declarations.find((one) => one.module === module);
  if (!found) throw new RuntimeDataError('UNKNOWN', `${module} has no declaration`);
  return found;
}

/** Names such as `constructor` are on every object. */
const has = (values: Readonly<Record<string, unknown>>, key: string): boolean =>
  Object.hasOwn(values, key) && values[key] !== undefined;
const isVersion = (version: unknown): version is number => Number.isInteger(version);

/** The answer through `pick`; it throws when a value is missing: a form of it would save nothing. */
function formOf({ settings, spec }: BoundModule, entry: CatalogueSettings, answer: unknown): Form {
  const { values, version, canEdit } = spec.read.pick(answer);
  for (const { key } of settings) {
    if (!has(values, key)) throw new RuntimeDataError('UNKNOWN', `No value of ${key}`);
  }
  if (version !== null && !isVersion(version)) throw new RuntimeDataError('UNKNOWN', 'No version');
  return {
    answer,
    descriptions: settings.map(({ key, field, labelKey, helpKey }) => {
      const elsewhere = entry.settings.find((one) => one.key === key)?.elsewhere;
      return {
        key,
        field: field.description,
        labelKey,
        ...(helpKey === null ? {} : { helpKey }),
        editable: true,
        ...(elsewhere ? { elsewhere } : {}),
      };
    }),
    values: byKey(settings, ({ key }) => values[key]),
    version,
    canEdit: canEdit !== false,
  };
}

export function boundKeeping(
  api: RuntimeApi,
  entry: CatalogueSettings,
  params: Readonly<Record<string, unknown>>,
): Keeping<Form> {
  const module = entry.name;
  const call = async (procedure: string, input: unknown): Promise<unknown> =>
    api.call?.(procedure, input);
  return {
    keeps: 'module',
    async read(ask) {
      ({ BOUND_SETTINGS: declarations } = await import('@erp/module-registry/settings'));
      const declaration = declarationOf(module);
      return formOf(declaration, entry, await ask(() => call(entry.read.procedure, params)));
    },
    show: ({ descriptions, values, version, canEdit }) => ({
      descriptions,
      values,
      sources: {},
      version,
      canEdit,
    }),
    writes: (press) => ({
      saveAll: (values, options) =>
        press({
          of: '',
          sent: [values, options],
          make(form) {
            const { spec } = declarationOf(module);
            const sent = byKey(
              form.descriptions,
              ({ key }) => (has(values, key) ? values : form.values)[key],
            );
            // A table without a version has none to name: the last save wins. Null where there is one now
            // means the person saw none: it is sent as that, and the server says what came in between.
            const expected = form.version === null || !options ? form.version : options.version;
            return {
              send: () =>
                call(entry.write.procedure, spec.write.input(sent, expected, params, form.answer)),
              patch: (before, answer) => {
                const { version } = (answer ?? {}) as { version?: unknown };
                return {
                  ...before,
                  values: sent,
                  // A write that says its new version: the next one names it also when no read follows.
                  ...(before.version !== null && isVersion(version) ? { version } : {}),
                };
              },
              landed: (now) =>
                (expected === null || now.version !== expected) && inForce(now.values, sent),
              problems: (error) => problemsOfForm(error, spec.write.paths),
            };
          },
        }),
    }),
  };
}
