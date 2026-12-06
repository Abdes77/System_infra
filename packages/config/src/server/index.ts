// @erp/config/server: the tenant configuration store (docs/contracts/configuration.md §7).
// Server only. Stubs until step S031; the loader of S034 is added here by its own step.
import type { Actor, TenantDb } from '@erp/db';
import type {
  ApplyDraftOpsInput,
  CommitVersionInput,
  DiscardDraftInput,
  DraftView,
  PublishedConfig,
  PublishInput,
  RollbackInput,
  VersionInfo,
} from './contract.ts';

export type {
  ApplyDraftOpsInput,
  CommitVersionInput,
  DiscardDraftInput,
  DraftView,
  PublishedConfig,
  PublishInput,
  RollbackInput,
  VersionInfo,
} from './contract.ts';

const notBuilt = (name: string): Error =>
  new Error(`@erp/config/server: ${name} is not built yet (step S031)`);

/** configuration.md §7.10: the published version; null before the tenant has one. */
export async function getPublished(_db: TenantDb): Promise<PublishedConfig | null> {
  throw notBuilt('getPublished');
}

/** configuration.md §7.10: every version, newest first, without documents. */
export async function listVersions(_db: TenantDb): Promise<VersionInfo[]> {
  throw notBuilt('listVersions');
}

/** configuration.md §7.11: the draft, or the published version as a draft that is not open. */
export async function getDraft(_db: TenantDb): Promise<DraftView | null> {
  throw notBuilt('getDraft');
}

/** configuration.md §7.12. */
export async function applyDraftOps(
  _db: TenantDb,
  _actor: Actor,
  _input: ApplyDraftOpsInput,
): Promise<DraftView> {
  throw notBuilt('applyDraftOps');
}

/** configuration.md §7.13. */
export async function discardDraft(
  _db: TenantDb,
  _actor: Actor,
  _input: DiscardDraftInput,
): Promise<DraftView> {
  throw notBuilt('discardDraft');
}

/** configuration.md §7.14. */
export async function publish(
  _db: TenantDb,
  _actor: Actor,
  _input: PublishInput,
): Promise<VersionInfo> {
  throw notBuilt('publish');
}

/** configuration.md §7.15. */
export async function rollback(
  _db: TenantDb,
  _actor: Actor,
  _input: RollbackInput,
): Promise<VersionInfo> {
  throw notBuilt('rollback');
}

/** configuration.md §7.16: the first version of a tenant, or a template upgrade. */
export async function commitVersion(
  _db: TenantDb,
  _actor: Actor,
  _input: CommitVersionInput,
): Promise<VersionInfo> {
  throw notBuilt('commitVersion');
}
