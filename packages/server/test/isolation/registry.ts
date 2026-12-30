// The generator's sources: the tenant contract (every procedure, its scope), the portal contract
// (every procedure, its meta), the registries of packages/server/test/isolation-inputs (loaded whole, so a later step adds a file there without
// touching this folder) and the row factories of packages/db/test/tenant-rows.ts.
import {
  contract,
  eachProcedure,
  type PortalProcedureMeta,
  type ProcedureMeta,
  portalContract,
} from '@erp/api-contract';
import { newId } from '@erp/db/id';
import { testJsonTypeId } from '@erp/records/testing';
import { tenantRows as baseRows, type TenantRowFactory } from '../../../db/test/tenant-rows.ts';
import type {
  DefinerInputs,
  PlatformEntry,
  PlatformInputs,
  ProcedureEntry,
  ProcedureInputs,
} from '../isolation-inputs/types.ts';
import { RUN_TABLE } from './own-tables.ts';

/**
 * In a run of `pnpm test:moved` the catalog has one table more, the generated one of the sample json
 * type, which all test tenants of the run share.
 */
const movedRows: Record<string, TenantRowFactory> =
  RUN_TABLE === null
    ? {}
    : {
        [RUN_TABLE]: (tenantId) => ({
          row: { tenant_id: tenantId, id: newId(), type_id: testJsonTypeId() },
        }),
      };

/** The row factory of every tenant table, by table name. */
export const tenantRows: Record<string, TenantRowFactory> = { ...baseRows, ...movedRows };

interface InputsModule {
  procedures?: ProcedureInputs;
  functions?: PlatformInputs;
  definers?: DefinerInputs;
  /** The procedures of the portal contract (`portal.ts`). */
  portalProcedures?: ProcedureInputs;
}
const modules = import.meta.glob<InputsModule>('../isolation-inputs/*.ts', { eager: true });

/** Every procedure entry of the registry, in file order, then in the order of each file. */
export const procedureInputs: [string, ProcedureEntry][] = Object.keys(modules)
  .sort()
  .flatMap((file) => Object.entries(modules[file]?.procedures ?? {}));

/** Every platform function entry of the registry. */
export const platformInputs: Record<string, PlatformEntry> = Object.assign(
  {},
  ...Object.values(modules).map((m) => m.functions ?? {}),
);

/**
 * Every definer function entry of the registry (`<schema>.<function>`): the definer functions
 * `erp_client` may not execute, for definer-temp-types.test.ts.
 */
export const definerInputs: DefinerInputs = Object.assign(
  {},
  ...Object.values(modules).map((m) => m.definers ?? {}),
);

/**
 * Path and meta of every procedure of a contract, in path order: the procedures `contractToJson`
 * names, without the JSON Schema of each input and output, which every file of the suite would
 * build at its import.
 */
function proceduresOf<Meta>(router: Parameters<typeof eachProcedure>[0]) {
  const out: { path: string; meta: Meta }[] = [];
  eachProcedure(router, (path, procedure) => {
    const { meta } = (procedure as unknown as { '~orpc': { meta: Meta } })['~orpc'];
    out.push({ path: path.join('.'), meta });
  });
  return out;
}

/** The procedures of the tenant contract: path and meta, in path order. */
export const tenantProcedures = proceduresOf<ProcedureMeta>(contract);

export const entryOf = (path: string): ProcedureEntry | undefined =>
  procedureInputs.find(([p]) => p === path)?.[1];

/** Every portal procedure entry of the registry (`portalProcedures` of `portal.ts`), in file order. */
export const portalProcedureInputs: [string, ProcedureEntry][] = Object.keys(modules)
  .sort()
  .flatMap((file) => Object.entries(modules[file]?.portalProcedures ?? {}));

/** The procedures of the portal contract: path (`portal.me`) and meta, in path order. */
export const portalContractProcedures = proceduresOf<PortalProcedureMeta>(portalContract);

export const portalEntryOf = (path: string): ProcedureEntry | undefined =>
  portalProcedureInputs.find(([p]) => p === path)?.[1];
