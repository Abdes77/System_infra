// Server-side types of docs/contracts/configuration.md §7. Only files under `src/server` may
// import `@erp/db`, so the tenant store's types are not in `../contract.ts`.
import type { SqlRunner, TenantWriteTx } from '@erp/db';
import type {
  ConfigDoc,
  ConfigIssue,
  ConfigLayer,
  ConfigStack,
  DraftOp,
  LiveObject,
  Pin,
  VersionSource,
} from '../contract.ts';
import type { ConfigLimits } from '../limits.ts';

/** A row of `tenant.config_versions` without its document. */
export interface VersionInfo {
  version: number;
  source: VersionSource;
  note: string | null;
  pins: Pin[];
  /** `actor.userId` of the write; null for a staff or system write. */
  createdBy: string | null;
  /** ISO, UTC, ending in `Z`. */
  createdAt: string;
}
export interface PublishedConfig extends VersionInfo {
  doc: ConfigDoc;
}
/** The working draft; with `open: false` it shows the published version unchanged. */
export interface DraftView {
  open: boolean;
  /** The version the draft is based on. */
  baseVersion: number;
  /** The pins of that version. */
  pins: Pin[];
  doc: ConfigDoc;
  /** `draft_rev`: what the next write must name as `expectedRev`. */
  rev: number;
  updatedBy: string | null;
  updatedAt: string | null;
  /** The stack issues of `doc` on `pins` and its change issues against the published stack. */
  issues: ConfigIssue[];
  /**
   * The fair-use limits the builder shows (§6.7). The stores leave it out: the request handlers
   * set it from the plan and the override of the request (`ctx.limits`).
   */
  limits?: ConfigLimits;
}
export interface ApplyDraftOpsInput {
  expectedRev: number;
  ops: readonly DraftOp[];
  /** The fair-use limits of the tenant (§6.7), from the request; absent: the defaults. */
  limits?: ConfigLimits;
}
/**
 * The draft the operations of `applyDraftOps` are applied to, as its optional check sees it:
 * read under the lock of the write, after `expectedRev` matched, so the check and the write see
 * the same draft.
 */
export interface DraftOpsTarget {
  /** The draft (or, with none open, the published document) before the operations. */
  doc: ConfigDoc;
  /** The template layers under it, in the order of its pins. */
  layers: readonly ConfigLayer[];
  /**
   * The document of the published version, its bodies whole as those of `doc` are. A store makes
   * it only when the check reads it. Absent on a target no store made: nothing is published then.
   */
  readonly published?: ConfigDoc;
  /**
   * The object each of `ids` last was in the versions of the tenant: as the newest version that
   * has it has it, by that version's own document (a change of a template object whole) or,
   * where that document has no entry for it, live in a template layer that version pinned; a
   * version that has removed it does not have it. An id no version has is left out. Read from
   * both forms of a version, in the transaction of the write and under its lock, so no version is
   * written in between; nothing is read unless the check asks. Absent on a target no store made.
   */
  lastHeld?(ids: readonly string[]): Promise<Map<string, LiveObject>>;
}
/**
 * Refuses operations by throwing, or by a promise that rejects; runs before any of them is
 * applied, and the write waits for it.
 */
export type DraftOpsCheck = (
  target: DraftOpsTarget,
  ops: readonly DraftOp[],
) => void | Promise<void>;
export interface DiscardDraftInput {
  expectedRev: number;
}
export interface PublishInput {
  /** The version the caller saw the draft based on. */
  baseVersion: number;
  expectedRev: number;
  note?: string;
}
export interface RollbackInput {
  toVersion: number;
  /** The published version the caller decided on; any other, read under the lock, is `stale_base`. */
  expectedVersion?: number;
  note?: string;
}
/**
 * What the optional check of `publish` and `rollback` sees (§7.3, §7.14, §7.15): read under the
 * lock of the write, in its transaction, after every other refusal of the write was passed.
 */
export interface PublishCheckInput {
  /** The stack of the published version. */
  before: ConfigStack;
  /** The stack the write publishes: the draft's (publish) or the target version's (rollback). */
  after: ConfigStack;
  /** The role ids of a user in `tenant.user_roles`, ascending, read in the write's transaction. */
  roleIdsOf(userId: string): Promise<string[]>;
  /**
   * Runs `run` with the write's transaction, under the write's lock (design part 12, 2.13): the
   * caller takes the per-tenant lock of role assignments there and counts the holders of a role
   * (`last_admin`). The check only reads; what `run` throws refuses the write.
   */
  inTransaction<T>(run: (tx: PublishCheckTx) => Promise<T>): Promise<T>;
  /**
   * The ids of `ids` under which no version of the tenant holds an entry, in its document or in a
   * template layer it pinned. Read in the write's transaction, from the versions written so far.
   * Records of a record type among them may still exist: a preview could write them under a type
   * only the draft had until §8.3 gave previews the published types.
   */
  neverHeld(ids: readonly string[]): Promise<string[]>;
  /**
   * For each id of `ids` that a version of the tenant had live as a field: the stack of the newest
   * such version for every record type the field ever belonged to, newest first. Another object
   * under the id counts for nothing; an id that never was a field has no entry. Each says which
   * version came after it, so a caller can ask what was true when it ended. Read in the write's
   * transaction with one pass over what the versions store under these ids.
   */
  lastFields(ids: readonly string[]): Promise<Map<string, PastStack[]>>;
  /**
   * The object each of `ids` last was in the versions of the tenant, as `lastHeld` of
   * `DraftOpsTarget` gives it: read in the write's transaction, under its lock, and only when the
   * check asks.
   */
  lastHeld(ids: readonly string[]): Promise<Map<string, LiveObject>>;
}
/** The stack of a version and the number of the version after it; null for the newest one. */
export interface PastStack extends ConfigStack {
  endedBy: number | null;
}
/** The write's transaction as a publish check sees it: queries of the tenant of the write. */
export type PublishCheckTx = SqlRunner & { readonly tenantId: string };
/** Refuses the write by throwing; nothing is written then. */
export type PublishCheck = (input: PublishCheckInput) => Promise<void>;
/** Writes a version with given pins: the first one of a tenant, or a template upgrade. */
export interface CommitVersionInput {
  source: 'provision' | 'upgrade';
  /** The published version the caller saw; null exactly with `provision`. */
  expectedVersion: number | null;
  pins: readonly Pin[];
  doc: unknown;
  note?: string;
  /**
   * Read only with `source: 'provision'`: the form the new tenant starts in, 1 whole documents or
   * 2 rows per object (docs/design/part-04.md 2.5); absent means 1.
   */
  storage?: 1 | 2;
}
/** The options of `commitVersion`. */
export interface CommitVersionOptions {
  /**
   * Called once after the version is written, in the same transaction and still under the lock of the
   * state row, never for a refused write: what must follow from the version with it or not at all.
   * What it throws undoes the version.
   */
  alongside?: (tx: TenantWriteTx, info: VersionInfo) => Promise<void>;
}
