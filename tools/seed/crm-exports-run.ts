// A fixture export the whole way a customer's file goes (design part 40, M15): read, recognised,
// planned, applied. Wiring only: what is right is judged by `score` (`crm-exports-score.ts`).
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  type AppliedRow,
  applyPlan,
  detectColumns,
  loadDictionary,
  matchProfile,
  type OpenItem,
  type PlanField,
  type PlanObject,
  type Profile,
  type ProfileMatch,
  planFromProfile,
  type SourceTable,
  type TargetType,
} from '../../packages/intake/src/index.ts';
import { type ReadResult, readSource } from '../../packages/intake-files/src/index.ts';
import type { VendorExport } from '../../templates/crm/intake/fixtures/types.ts';
import type { ExportRun, TableRun } from './crm-exports-score.ts';
import { readIntake, targetsOf } from './template-intake.ts';

export interface RunOptions {
  /** Those of `templates/crm`. */
  profiles?: Profile[];
  /** `readSource`. */
  read?: (input: { bytes: Uint8Array; fileName?: string }) => Promise<ReadResult>;
}

export interface ReadExport {
  tables: SourceTable[];
  /** The files no reader knows yet; their tables are those of the generator. */
  unread: string[];
}

export interface PlannedExport extends ReadExport {
  /** `null`: no profile is the single best one, and there is no plan. */
  match: ProfileMatch | null;
  objects: PlanObject[];
  open: OpenItem[];
}

const crm = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'templates', 'crm');
let targets: TargetType[] | undefined;
/** The record types of the workspace the exports go into: those of the template, read once. */
export function crmTargets(): TargetType[] {
  targets ??= targetsOf(crm);
  return targets;
}
export const crmProfiles = (): Profile[] => readIntake(crm).profiles;

/** The workspace the expected values are written for, by the language of the export. */
export const WORKSPACES = {
  en: { defaultCountry: 'US', defaultCurrency: 'USD' },
  sv: { defaultCountry: 'SE', defaultCurrency: 'SEK' },
} as const;
const ZONE = 'Europe/Stockholm';

/** The only files a reader may not know: any other refusal is a fault of the file or the reader. */
const MAY_BE_UNREAD = /\.(?:vcf|zip)$/i;

/** The tables of every file. A file that cannot be read stops the run with the reader's code. */
export async function readExport(
  made: VendorExport,
  { read = readSource }: Pick<RunOptions, 'read'> = {},
): Promise<ReadExport> {
  const tables: SourceTable[] = [];
  const unread: string[] = [];
  for (const { name, content } of made.files) {
    const result = await read({ bytes: content, fileName: name });
    if (result.ok) {
      tables.push(...result.bundle.tables);
    } else if (result.code === 'unknown_format' && MAY_BE_UNREAD.test(name)) {
      unread.push(name);
      for (const table of made.tables) {
        if (table.file !== name) continue;
        const columns = table.columns.map(({ header }) => header);
        tables.push({ name: table.name, columns, rows: table.rows });
      }
    } else {
      const detail = result.detail === undefined ? '' : ` (${result.detail})`;
      throw new Error(`${made.id}: ${name}: ${result.code}${detail}`);
    }
  }
  return { tables, unread };
}

/** The export read, held against all profiles and planned by the one that recognises it. */
export async function planExport(
  made: VendorExport,
  { profiles = crmProfiles(), read }: RunOptions = {},
): Promise<PlannedExport> {
  const source = await readExport(made, { read });
  const match = matchProfile(source.tables, profiles);
  const profile = profiles.find(({ id }) => id === match?.profileId);
  if (match === null || profile === undefined) {
    return { ...source, match: null, objects: [], open: [] };
  }
  const { plan, open } = planFromProfile(
    profile,
    match,
    source.tables.map((table) => ({ table, profiles: detectColumns(table) })),
    crmTargets(),
    {
      dictionary: loadDictionary(['en', 'sv']),
      hints: { ...WORKSPACES[made.language], zone: ZONE, allowNewFields: true },
    },
  );
  return { ...source, match, objects: plan.objects, open };
}

/** What `score` measures, and the files that went in by the generator's tables. */
export async function runExport(
  made: VendorExport,
  options: RunOptions = {},
): Promise<ExportRun & { unread: string[] }> {
  const { tables, unread, match, objects } = await planExport(made, options);
  return {
    id: made.id,
    unread,
    tables: tables.map((table): TableRun => {
      const found = match?.tables.find((one) => one.table === table.name);
      const object = objects.find(({ source }) => source === table.name);
      return {
        table: table.name,
        got: match && found ? { profile: match.profileId, profileTable: found.profileTable } : null,
        mapped: object ? mappedOf(object) : {},
        rows: object ? applied(object, table, WORKSPACES[made.language]) : [],
      };
    }),
  };
}

function applied(
  object: PlanObject,
  { columns, rows }: SourceTable,
  workspace: (typeof WORKSPACES)['en' | 'sv'],
): (AppliedRow | { exception: string })[] {
  return rows.map((row) => {
    try {
      return applyPlan(object, columns, row, workspace);
    } catch (error) {
      return { exception: error instanceof Error ? error.message : String(error) };
    }
  });
}

function valueKey(to: PlanField['to']): string {
  if ('fieldKey' in to) return to.fieldKey;
  return 'newField' in to ? to.newField.key : 'ownerId';
}

/**
 * Header -> the value keys the object fills from it. The columns that override a choice are among
 * those of its field, joined to one by `planFromProfile`.
 */
export function mappedOf({ sourceId, fields }: PlanObject): Record<string, string[]> {
  const mapped = new Map<string, Set<string>>();
  const add = (header: string, key: string) => {
    mapped.set(header, (mapped.get(header) ?? new Set()).add(key));
  };
  if (sourceId !== undefined) add(sourceId, 'sourceId');
  for (const { to, from, transform } of fields) {
    const headers = 'column' in from ? [from.column] : 'columns' in from ? from.columns : [];
    for (const header of headers) add(header, valueKey(to));
    if (transform.kind === 'money' && 'column' in transform.currency) {
      add(transform.currency.column, 'currency');
    }
  }
  return Object.fromEntries([...mapped].map(([header, keys]) => [header, [...keys]]));
}
