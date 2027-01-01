// The dispatcher of the tenant configuration store (docs/design/part-04.md 2.5, 4.1): the eight
// functions of docs/contracts/configuration.md §7.10 to §7.16, each calling the store of the
// form `config_state.storage` names: 1 `tenant-store.ts` (whole documents), 2 `object-store.ts`
// (rows per object). Callers notice no difference.
//
// Writes: the form read here is only a first guess. Each store locks the state row in the
// write's transaction and refuses, with `ConfigStorageMoved` and before writing anything, a
// tenant that is in the other form; the write then runs again in that one. So the decision that
// counts is the one read under the lock, and a write never lands half in each form.
// Reads: the form and the state they answer from come from one statement on the state row
// (`readHead`); what follows reads only versions, which never change and are read per version
// in either form (`readVersionDoc`), so a read never joins one form with a pointer of the other.
// Server only.
import type { Actor, TenantDb } from '@erp/db';
import { type ConfigDoc, parseConfigDoc } from '../index.ts';
import type {
  ApplyDraftOpsInput,
  CommitVersionInput,
  CommitVersionOptions,
  DiscardDraftInput,
  DraftOpsCheck,
  DraftView,
  PublishCheck,
  PublishedConfig,
  PublishInput,
  RollbackInput,
  VersionInfo,
} from './contract.ts';
import * as rows from './object-store.ts';
import * as documents from './tenant-store.ts';
import { ConfigStorageMoved, type TenantTx } from './version-doc.ts';

/** Where the seam runs: after a read's first statement, or after a write's first guess. */
export type StoreSeamPoint = 'read' | 'write';
type Seam = (point: StoreSeamPoint) => Promise<void>;
let seam: Seam | null = null;
/**
 * Tests only: runs `fn` between the dispatcher's first statement and the rest, so a test can
 * move the tenant to the other storage there. Null removes it.
 */
export function setStoreSeam(fn: Seam | null): void {
  seam = fn;
}

/** How often a write follows a tenant that was moved to the other form before giving up. */
const MOVES_MAX = 4;

/**
 * The state row, its form and (with `entries`) the draft's entries, in one statement; then the
 * seam. Only `getDraft` answers from a draft, so only it reads the entries.
 */
async function headOf(tx: TenantTx, entries: boolean): Promise<rows.Head | null> {
  const head = await rows.readHead(tx, entries);
  if (seam) await seam('read');
  return head;
}

/** configuration.md §7.10: the published version; null before the tenant has one. */
export function getPublished(db: TenantDb): Promise<PublishedConfig | null> {
  return db.read(async (tx) => {
    const head = await headOf(tx, false);
    if (!head) return null;
    // A version is read in the form it was written in, whatever the tenant's storage is now.
    return documents.loadVersion(tx, head.state.publishedVersion);
  });
}

/** configuration.md §7.10: every version, newest first, without documents. */
export function listVersions(db: TenantDb): Promise<VersionInfo[]> {
  // `tenant.config_versions` is the list of versions in both forms (design 3.1).
  return db.read(async (tx) => {
    await headOf(tx, false);
    return documents.versionsOf(tx);
  });
}

/**
 * A version of the tenant and the nearest lower one it has, each with its document; null without
 * such a version. For whoever asks what a version changed after it was published.
 */
export function getVersionPair(
  db: TenantDb,
  version: number,
): Promise<{ version: PublishedConfig; before: PublishedConfig | null } | null> {
  return db.read(async (tx) => {
    // A version is read in the form it was written in (`getPublished`).
    const found = await documents.loadVersion(tx, version);
    if (!found) return null;
    const [row] = await tx.query(
      `select max(version) as version from tenant.config_versions
        where tenant_id = $1::uuid and version < $2`,
      [tx.tenantId, version],
    );
    const lower = row?.version == null ? null : Number(row.version);
    return {
      version: found,
      before: lower === null ? null : await documents.loadVersion(tx, lower),
    };
  });
}

/** The state and the published version a draft is read from, in the tenant's form. */
async function loadedDraft(db: TenantDb) {
  return db.read(async (tx) => {
    const head = await headOf(tx, true);
    if (!head) return null;
    if (head.state.storage === 2) return { storage: 2, ...(await rows.draftOf(tx, head)) };
    // Storage 1: the whole draft is in the state row the head read.
    const published = await documents.loadVersion(tx, head.state.publishedVersion);
    return published ? { storage: 1, state: head.state, published } : null;
  });
}

/**
 * configuration.md §7.11: the draft, or the published version as a draft that is not open. In
 * storage 2 the document is materialized: every override with its whole body (T04S15).
 */
export async function getDraft(db: TenantDb): Promise<DraftView | null> {
  const loaded = await loadedDraft(db);
  if (!loaded) return null;
  return loaded.storage === 2
    ? rows.rowsViewOf(loaded.state, loaded.published)
    : documents.viewOf(loaded.state, loaded.published);
}

/**
 * `getDraft` without the issues, for a preview (`loadConfigInput`), which draws the draft as it is
 * and shows none: finding them reads both whole stacks several times more, on every request.
 */
export async function getDraftShown(db: TenantDb): Promise<documents.Shown | null> {
  const loaded = await loadedDraft(db);
  if (!loaded) return null;
  return loaded.storage === 2
    ? rows.rowsShownOf(loaded.state, loaded.published)
    : documents.shownOf(loaded.state, loaded.published);
}

/**
 * The open draft as it is stored, its patch entries as patches (storage 2), or null when no
 * draft is open or the tenant has no configuration. For the upgrade and the conversion, which
 * must see what the store holds; never sent to a browser and called by no procedure (the API
 * reads `getDraft`).
 */
export async function getStoredDraft(db: TenantDb): Promise<ConfigDoc | null> {
  const loaded = await loadedDraft(db);
  const draft = loaded?.state.draft;
  return draft == null ? null : parseConfigDoc(draft);
}

/** The form of the tenant as a first guess, or `absent` when it has no state row. */
async function guessOf(db: TenantDb, absent: 1 | 2): Promise<1 | 2> {
  const found = await db.read((tx) =>
    tx.query(`select storage from tenant.config_state where tenant_id = $1::uuid`, [tx.tenantId]),
  );
  const storage = found[0] ? Number(found[0].storage) : absent;
  if (seam) await seam('write');
  return storage === 2 ? 2 : 1;
}

/** Runs a write in the store of the tenant's form, decided under the state row's lock. */
async function dispatch<T>(
  db: TenantDb,
  absent: 1 | 2,
  write: (store: typeof rows | typeof documents) => Promise<T>,
): Promise<T> {
  let storage = await guessOf(db, absent);
  for (let moves = 0; ; moves += 1) {
    try {
      return await write(storage === 2 ? rows : documents);
    } catch (error) {
      // Thrown under the lock before anything was written; the transaction was rolled back.
      if (!(error instanceof ConfigStorageMoved) || moves >= MOVES_MAX) throw error;
      storage = error.storage === 2 ? 2 : 1;
    }
  }
}

/** configuration.md §7.12. */
export function applyDraftOps(
  db: TenantDb,
  actor: Actor,
  input: ApplyDraftOpsInput,
  check?: DraftOpsCheck,
): Promise<DraftView> {
  return dispatch(db, 1, (store) => store.applyDraftOps(db, actor, input, check));
}

/** configuration.md §7.13. */
export function discardDraft(
  db: TenantDb,
  actor: Actor,
  input: DiscardDraftInput,
): Promise<DraftView> {
  return dispatch(db, 1, (store) => store.discardDraft(db, actor, input));
}

/** configuration.md §7.14; `check` runs last, under the lock (§7.3). */
export function publish(
  db: TenantDb,
  actor: Actor,
  input: PublishInput,
  check?: PublishCheck,
): Promise<VersionInfo> {
  return dispatch(db, 1, (store) => store.publish(db, actor, input, check));
}

/** configuration.md §7.15; `check` runs last, under the lock (§7.3). */
export function rollback(
  db: TenantDb,
  actor: Actor,
  input: RollbackInput,
  check?: PublishCheck,
): Promise<VersionInfo> {
  return dispatch(db, 1, (store) => store.rollback(db, actor, input, check));
}

/**
 * configuration.md §7.16. With `source: 'provision'`, `input.storage` is the form the new tenant
 * starts in (absent: 1); it is read for nothing else. `options.alongside` writes beside the version.
 */
export function commitVersion(
  db: TenantDb,
  actor: Actor,
  input: CommitVersionInput,
  options: CommitVersionOptions = {},
): Promise<VersionInfo> {
  const absent = input.source === 'provision' && input.storage === 2 ? 2 : 1;
  return dispatch(db, absent, (store) => store.commitVersion(db, actor, input, options));
}
