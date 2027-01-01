// The generated catalogue of names (design part 60, 4.1): what `catalogue.json` beside this file and
// the one of @erp/api-contract-admin hold, written by `pnpm modules:catalogue`. It has an entry of
// its own (`@erp/module-registry/catalogue`) and imports types only, so an app that reads the
// catalogue loads no declaration.
import type { FieldDescription } from '@erp/settings-registry';
import type { NamedThing } from './check.ts';
import type { ModuleOperationSpec } from './operation.ts';
import type { ModuleViewSpec } from './view.ts';

/** A param or an arg: its field as JSON, without the schema. */
export interface CatalogueField {
  readonly field: FieldDescription;
  readonly labelKey: string;
  readonly helpKey?: string;
  /** Of an arg only: what the id in it belongs to. */
  readonly names?: NamedThing;
}

/**
 * Who may use the part, read from the `meta` of its procedure. Only a retired part may lack
 * `feature` and `effect`: its procedure may be gone.
 */
export interface CatalogueRights {
  readonly feature?: string;
  readonly effect?: 'read' | 'change' | 'spend';
  /** Tenant procedures only. */
  readonly scope?: 'tenant' | 'app' | 'public';
  /** Tenant procedures only: a list means any of them, an empty list nobody. */
  readonly grant?: string | readonly string[];
  /** Staff procedures only. */
  readonly permission?: string;
}

interface CatalogueBase extends CatalogueRights {
  /** `<module>.<name>`: how a page names it. */
  readonly name: string;
  readonly procedure: string;
  readonly labelKey: string;
  readonly retired?: true;
}

export interface CatalogueView
  extends CatalogueBase,
    Pick<ModuleViewSpec, 'kind' | 'columns' | 'title' | 'defaultSort'> {
  /** Left out when the view takes none. */
  readonly params?: Readonly<Record<string, CatalogueField>>;
}

export interface CatalogueOperation
  extends CatalogueBase,
    Pick<
      ModuleOperationSpec,
      | 'helpKey'
      | 'row'
      | 'batchArg'
      | 'commandId'
      | 'confirm'
      | 'quiet'
      | 'refresh'
      | 'doneKey'
      | 'errors'
      | 'result'
      | 'redirectHosts'
    > {
  readonly kind: 'operation';
  readonly args: Readonly<Record<string, CatalogueField>>;
  /** The declaration has its own `toInput`, which JSON cannot hold: load the declaration to run it. */
  readonly toInput?: true;
}

/** The kinds are open: TBLK4 adds `settings`, a bound module with its two procedures. */
export type CatalogueEntry = CatalogueView | CatalogueOperation;

/**
 * Every procedure that an entry which is not retired names: the only ones an app calls by name.
 * An entry has one today; TBLK4 extends this function for `settings`, whose entries have two,
 * `read` and `write`.
 */
export function catalogueProcedures(entries: readonly CatalogueEntry[]): ReadonlySet<string> {
  return new Set(entries.filter((entry) => !entry.retired).map((entry) => entry.procedure));
}
