// pnpm modules:catalogue: writes the two catalogues of names (design part 60, 4.1), one for the
// client and one for the staff app: per view, operation and module with settings
// (settings-entries.ts) what it needs and who may use it, the rights read from the `meta` of its
// procedure and from nowhere else. The check `module-catalogue` (tools/checks/module-catalogue.mjs)
// fails when a file differs from a fresh run or when `catalogueProblems` finds a fault. Nothing
// heavy is imported at the top: the check loads this file for its fixtures too, which bring their
// own parts and procedures.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { ContractJson } from '../../packages/api-contract/src/json.ts';
import type {
  CatalogueEntry,
  CatalogueField,
  CatalogueOperation,
  CatalogueRights,
  CatalogueSettings,
  CatalogueView,
} from '../../packages/module-registry/src/catalogue.ts';
import type {
  ModuleOperationSpec,
  ModuleParts,
  ModuleViewSpec,
  PartFields,
} from '../../packages/module-registry/src/index.ts';
import {
  type DeclaredSettings,
  settingsEntries,
  settingsFaults,
  settingsProblems,
} from './settings-entries.ts';

export type CatalogueList = 'client' | 'staff';

export const CATALOGUE_FILES: Readonly<Record<CatalogueList, string>> = {
  client: 'packages/module-registry/src/catalogue.json',
  staff: 'packages/api-contract-admin/src/modules/catalogue.json',
};

export interface CatalogueInput {
  readonly parts: readonly ModuleParts[];
  /** `contractToJson(...).procedures`. */
  readonly procedures: readonly Pick<ContractJson['procedures'][number], 'path' | 'meta'>[];
  /** The modules with settings; the staff list has none. */
  readonly settings?: DeclaredSettings;
}

const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** The object without the members that are undefined. */
export function present<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;
}

function rightsOf(meta: unknown): CatalogueRights {
  if (typeof meta !== 'object' || meta === null) return {};
  const { feature, effect, scope, grant, permission } = meta as CatalogueRights;
  // A tenant procedure (it has a scope) without `effect` counts as `change` (`ProcedureMeta`).
  const counted = effect ?? (scope === undefined ? undefined : 'change');
  return { feature, effect: counted, scope, grant, permission };
}

export const fieldsOf = (fields: PartFields): Record<string, CatalogueField> =>
  Object.fromEntries(
    Object.entries(fields).map(([name, { field, labelKey, helpKey }]) => [
      name,
      present({ field: field.description, labelKey, helpKey }),
    ]),
  );

function viewEntry(view: ModuleViewSpec, rights: CatalogueRights): CatalogueView {
  return present({
    name: view.fullName,
    kind: view.kind,
    procedure: view.procedure,
    labelKey: view.labelKey,
    retired: view.retired,
    ...rights,
    columns: view.columns,
    title: view.title,
    params: Object.keys(view.params).length === 0 ? undefined : fieldsOf(view.params),
    defaultSort: view.defaultSort,
  });
}

function operationEntry(
  operation: ModuleOperationSpec,
  rights: CatalogueRights,
): CatalogueOperation {
  return present({
    name: operation.fullName,
    kind: 'operation',
    procedure: operation.procedure,
    labelKey: operation.labelKey,
    helpKey: operation.helpKey,
    retired: operation.retired,
    ...rights,
    args: fieldsOf(operation.args),
    toInput: operation.ownInput,
    row: operation.row,
    batchArg: operation.batchArg,
    commandId: operation.commandId,
    confirm: operation.confirm,
    quiet: operation.quiet,
    refresh: operation.refresh,
    doneKey: operation.doneKey,
    errors: operation.errors,
    result: operation.result,
    redirectHosts: operation.redirectHosts,
  });
}

/** One entry per view, operation and module with settings, sorted by name. */
export function buildCatalogue({ parts, procedures, settings }: CatalogueInput): CatalogueEntry[] {
  const metas = new Map(procedures.map(({ path, meta }) => [path, meta]));
  const rights = (part: { procedure: string }) => rightsOf(metas.get(part.procedure));
  return parts
    .flatMap(({ views, operations }): CatalogueEntry[] => [
      ...views.map((view) => viewEntry(view, rights(view))),
      ...operations.map((operation) => operationEntry(operation, rights(operation))),
    ])
    .concat(settingsEntries(settings, rights))
    .sort((a, b) => byText(a.name, b.name));
}

/** The exact text of a file: two-space JSON and a trailing newline. */
export function catalogueText(list: readonly CatalogueEntry[]): string {
  return `${JSON.stringify(list, null, 2)}\n`;
}

/**
 * Every catalog key in an entry with its place: a member `…Key`, also deep in the description of a
 * field, and the texts of `errors`. A catalog key always has a colon.
 */
export function* labelKeys(
  value: object,
  path: readonly string[] = [],
): Generator<[string, string]> {
  for (const [name, member] of Object.entries(value)) {
    const place = [...path, name];
    if (typeof member === 'object' && member !== null) yield* labelKeys(member, place);
    else if (typeof member !== 'string' || !member.includes(':')) continue;
    else if (name.endsWith('Key') || (path.length === 1 && path[0] === 'errors')) {
      yield [place.join('.'), member];
    }
  }
}

const isView = (entry: CatalogueEntry | undefined): entry is CatalogueView =>
  entry?.kind === 'rows' || entry?.kind === 'one';

function* procedureFaults(
  entry: Exclude<CatalogueEntry, CatalogueSettings>,
  exists: boolean,
): Generator<string> {
  const { name, procedure, effect } = entry;
  if (!exists) {
    if (!entry.retired) yield `${name}: there is no procedure "${procedure}"`;
  } else if (effect === undefined) {
    yield `${name}: the meta of the staff procedure "${procedure}" names no effect, which a part needs`;
  } else if (isView(entry) && effect !== 'read') {
    yield `${name}: a view only reads, but the effect of "${procedure}" is "${effect}"`;
  } else if (entry.kind === 'operation' && effect === 'read') {
    yield `${name}: an operation changes something, but the effect of "${procedure}" is "read"`;
  }
}

function* referenceFaults(
  { name, refresh, confirm }: CatalogueOperation,
  byName: ReadonlyMap<string, CatalogueEntry>,
): Generator<string> {
  for (const target of refresh) {
    // `defineOperation` has checked what follows `records:`.
    if (!target.startsWith('records:') && !isView(byName.get(target))) {
      yield `${name}: refresh names "${target}", which is no view of this list`;
    }
  }
  if (confirm?.preview === undefined) return;
  const preview = byName.get(confirm.preview);
  const says = `${name}: the preview of confirm names "${confirm.preview}", which is`;
  if (!isView(preview)) yield `${says} no view of this list`;
  else if (preview.retired) yield `${says} retired`;
  else if (preview.kind !== 'one') yield `${says} of kind "${preview.kind}" and not "one"`;
}

/** What is wrong with the parts of one list, a sentence per fault. */
export function catalogueProblems({
  parts,
  procedures,
  settings,
  labels,
  main,
}: CatalogueInput & {
  /** The English text of a catalog key. */
  readonly labels: (key: string) => string | undefined;
  /** The entries of the file in `main`; null when they are not known or there are none. */
  readonly main: readonly { readonly name: string }[] | null;
}): string[] {
  const entries = buildCatalogue({ parts, procedures, settings });
  const byName = new Map(entries.map((entry) => [entry.name, entry]));
  const paths = new Set(procedures.map(({ path }) => path));
  const problems: string[] = [];
  for (const entry of entries) {
    if (entry.kind === 'settings') problems.push(...settingsFaults(entry, paths));
    else problems.push(...procedureFaults(entry, paths.has(entry.procedure)));
    if (entry.kind === 'operation') problems.push(...referenceFaults(entry, byName));
    for (const [place, key] of labelKeys(entry)) {
      if (!labels(key)?.trim()) {
        problems.push(`${entry.name}: "${key}" (${place}) has no English text`);
      }
    }
  }
  problems.push(...settingsProblems(settings, labels));
  for (const { name } of main ?? []) {
    if (!byName.has(name)) {
      problems.push(
        `${name}: main has this name and it is gone here; a name is permanent, so keep the part and mark it retired: true`,
      );
    }
  }
  return problems;
}

/** The parts of both lists with the procedures of their contract, as this repository has them. */
export async function repositoryInput(): Promise<Record<CatalogueList, CatalogueInput>> {
  const [
    { contract, contractToJson },
    { adminContract },
    client,
    staff,
    { MODULE_SETTINGS },
    { BOUND_SETTINGS },
  ] = await Promise.all([
    import('../../packages/api-contract/src/index.ts'),
    import('../../packages/api-contract-admin/src/index.ts'),
    import('../../packages/module-registry/src/index.ts'),
    import('../../packages/api-contract-admin/src/modules/index.ts'),
    // Not registry.ts: it refuses a name that is bound too, and the check is to say so itself.
    import('../../packages/server/src/settings-module/modules.ts'),
    import('../../packages/module-registry/src/settings/index.ts'),
  ]);
  return {
    client: {
      parts: client.MODULE_PARTS,
      procedures: contractToJson(contract).procedures,
      settings: { registry: MODULE_SETTINGS, bound: BOUND_SETTINGS },
    },
    staff: {
      parts: staff.STAFF_MODULE_PARTS,
      procedures: contractToJson(adminContract).procedures,
    },
  };
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) {
  const input = await repositoryInput();
  for (const list of ['client', 'staff'] as const) {
    const file = CATALOGUE_FILES[list];
    const entries = buildCatalogue(input[list]);
    writeFileSync(fileURLToPath(new URL(`../../${file}`, import.meta.url)), catalogueText(entries));
    console.log(`modules:catalogue wrote ${file} (${entries.length} names)`);
  }
}
