// Applying a country pack to a legal entity (design part 14, P10): the list of appliers, one per
// part of a pack, and the one change that runs them. Callers import `applyPack` from `./index.ts`,
// which loads every applier; only applier modules import this file directly.
import type { CountryPack } from '@erp/country-packs';
import {
  type Actor,
  commitChange,
  type OutboxEvent,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import type { LegalEntity } from '@erp/records/entities';
import {
  lockEntities,
  lockedEntity,
  type MoneyCallContext,
  MoneyEntityConflict,
  MoneyEntityNotFound,
} from '../money/entities.ts';
import {
  APPLIED_PACK_JSON,
  type AppliedPack,
  appliedPackIn,
  comparePackVersions,
} from './applied.ts';
import { packRegistry } from './registry.ts';

/** What a caller of `requirePack` wants to do for an entity. */
export type PackArea = 'invoicing' | 'accounting' | 'purchasing';

/** What an applier knows of the call. No database handle: it writes only through its `tx`. */
export interface PackApplierContext {
  actor: Actor;
  tenant: { id: string; name: string };
  limits: Readonly<Record<string, number>>;
  /** The pack version this part was last applied at to this entity; null when it never was. */
  appliedVersion: string | null;
}

/** Nothing, the events of what was written, or `'skipped'`. */
// biome-ignore lint/suspicious/noConfusingVoidType: an applier with no events returns nothing
export type PackApplierAnswer = void | readonly OutboxEvent[] | 'skipped';

/**
 * Installs one part of a pack as the entity's own starting rows. The contract:
 *
 * - it writes only through `tx`, the caller's transaction; a throw rolls the whole apply back and
 *   reaches the caller unchanged. Nothing at run time stops platform code that opens a transaction
 *   of its own, ends this one or changes its tenant, so no file that calls `definePackApplier` may
 *   name `getTenantDb`, `commitChange`, a `.db`, `set_config`, `app.tenant_id`, the database schema
 *   `hosting` (`hosting.enter` sets the tenant too), `search_path`, `reset all` or `commit` and its
 *   like as a statement (`test/packs/hardening.test.ts` reads every such file);
 * - it changes nothing when `ctx.appliedVersion` equals `pack.version` (it is called all the same:
 *   another part may be the reason of this apply);
 * - it answers nothing, or the events of what it wrote. A record written here reaches the change
 *   feed only through its returned event: `commitChange` writes `tenant.change_log` from the
 *   change's own events;
 * - it answers `'skipped'`, having written nothing, when it cannot install now (a record type it
 *   needs is not published): the part then stays as it was and the entity `outdated`;
 * - it takes the tenant's schema from `publishedSchemaIn(tx)` (`./schema.ts`), never from
 *   `publishedSchema`, which takes a second connection while this one holds the entity lock;
 * - `ctx` and `entity` are its own copies: changing them changes nothing of the apply.
 */
export interface PackApplier {
  /** The part's name, `^[a-z][a-z0-9_]{0,39}$`: the key in `AppliedPack.parts`. */
  part: string;
  /** The areas that need the part: `requirePack` refuses them until it is installed. */
  areas?: readonly PackArea[];
  /** `entity` is the locked row as stored (an empty name is not replaced). */
  apply(
    tx: TenantWriteTx,
    ctx: PackApplierContext,
    entity: LegalEntity,
    pack: CountryPack,
  ): Promise<PackApplierAnswer>;
}

const PART_FORM = /^[a-z][a-z0-9_]{0,39}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const registered: PackApplier[] = [];
let replaced: PackApplier[] | null = null;

function add(list: PackApplier[], applier: PackApplier): void {
  if (typeof applier.part !== 'string' || !PART_FORM.test(applier.part)) {
    throw new Error(`pack applier: malformed part ${JSON.stringify(applier.part)}`);
  }
  if (list.some((other) => other.part === applier.part)) {
    throw new Error(`pack applier: the part ${applier.part} is already registered`);
  }
  list.push(applier);
}

/** Registers an applier; they run in the order of these calls. A repeated or malformed part throws. */
export function definePackApplier(applier: PackApplier): void {
  add(replaced ?? registered, applier);
}

/** The registered appliers, in order; a copy. */
export function packAppliers(): PackApplier[] {
  return [...(replaced ?? registered)];
}

/** Replaces the list in a test; `null` puts the real one back. Not exported from the package. */
export function usePackAppliersForTests(list: readonly PackApplier[] | null): void {
  const next: PackApplier[] = [];
  for (const applier of list ?? []) add(next, applier);
  replaced = list === null ? null : next;
}

/** `id` in its stored form (lower case), or null when it is no UUID. */
export const entityIdOf = (id: unknown): string | null =>
  typeof id === 'string' && UUID.test(id) ? id.toLowerCase() : null;

/**
 * True when an apply of `pack` has nothing to do: the row holds the pack's version and every
 * registered part at it, or a newer version (this process runs an older build during a rollout).
 */
export function isUpToDate(row: AppliedPack, pack: CountryPack): boolean {
  if (row.packId !== pack.id) return false;
  const order = comparePackVersions(row.packVersion, pack.version);
  if (order !== 0) return order > 0;
  return packAppliers().every(
    ({ part }) => Object.hasOwn(row.parts, part) && row.parts[part] === pack.version,
  );
}

/** Rolls the transaction back when there is nothing to write; the caller is answered `row`. */
class NothingToApply extends Error {
  constructor(readonly row: AppliedPack) {
    super('the pack already is applied');
  }
}

const refuse = (path: string, code: string): never => {
  throw new ValidationError([{ path, code }]);
};

/** What `validate` read under the locks and `apply` works on. */
interface Judged {
  entity: LegalEntity;
  pack: CountryPack;
  stored: AppliedPack | null;
}
interface Applied {
  row: AppliedPack;
  /** The version of this pack before; null at its first apply. */
  before: string | null;
  events: OutboxEvent[];
}

/**
 * `money.pack.applied`: brings the entity to the shipped version of its country's pack, every
 * applier and the row in one change. Up to date already: nothing is written, the row is answered.
 * Who may apply is the caller's check.
 */
export async function applyPack(
  ctx: MoneyCallContext,
  input: { legalEntityId: string; expectedVersion?: number },
): Promise<AppliedPack> {
  const id = entityIdOf(input.legalEntityId);
  if (id === null) throw new MoneyEntityNotFound();
  let judged: Judged | null = null;
  try {
    const applied = await commitChange<Applied>(ctx.db, {
      actor: ctx.actor,
      action: 'money.pack.applied',
      object: { kind: 'legal_entity', id },
      authorize: async () => {},
      validate: async (tx) => {
        await lockEntities(tx);
        const entity = await lockedEntity(tx, id);
        const answer = packRegistry().packFor(entity.country);
        if (!answer.ok) {
          return refuse(
            'legalEntityId',
            answer.reason === 'no_country' ? 'entity_country_missing' : 'no_country_pack',
          );
        }
        const pack = answer.pack;
        const stored = await appliedPackIn(tx, id);
        if (
          input.expectedVersion !== undefined &&
          input.expectedVersion !== (stored?.version ?? 0)
        ) {
          throw new MoneyEntityConflict('version');
        }
        if (stored && isUpToDate(stored, pack)) throw new NothingToApply(stored);
        // Only at the first apply: a later version with fewer months must not block an update.
        const months = pack.fiscalYear?.allowedStartMonths;
        if (stored?.packId !== pack.id && months?.includes(entity.fiscalYearStartMonth) === false) {
          refuse('fiscalYearStartMonth', 'not_in_pack');
        }
        judged = { entity, pack, stored };
      },
      apply: async (tx) => {
        const { entity, pack, stored } = judged as unknown as Judged;
        // A row of another pack says nothing of this one's parts.
        const same = stored?.packId === pack.id ? stored : null;
        const parts = new Map(Object.entries(same?.parts ?? {}));
        const events: OutboxEvent[] = [];
        let changed = same?.packVersion !== pack.version;
        for (const applier of packAppliers()) {
          const appliedVersion = parts.get(applier.part) ?? null;
          const answer = await applier.apply(
            tx,
            {
              // Copies: the audit row and the row below name `ctx.actor` after the appliers ran.
              actor: { ...ctx.actor },
              tenant: { id: tx.tenantId, name: ctx.tenant.name },
              limits: { ...ctx.limits },
              appliedVersion,
            },
            structuredClone(entity),
            pack,
          );
          if (answer === 'skipped') continue;
          if (answer) events.push(...answer);
          if (appliedVersion !== pack.version) changed = true;
          parts.set(applier.part, pack.version);
        }
        if (!changed && same) throw new NothingToApply(same);
        const rows = await tx.query<{ applied: AppliedPack }>(
          `insert into tenant.country_pack_entities as p
             (tenant_id, legal_entity_id, pack_id, pack_version, parts, applied_by)
           values ($1::uuid, $2::uuid, $3, $4, $5::jsonb, $6::uuid)
           on conflict (tenant_id, legal_entity_id) do update
             set pack_id = excluded.pack_id,
                 pack_version = excluded.pack_version,
                 parts = excluded.parts,
                 applied_at = now(),
                 applied_by = excluded.applied_by,
                 version = p.version + 1
           returning ${APPLIED_PACK_JSON} as applied`,
          [
            tx.tenantId,
            id,
            pack.id,
            pack.version,
            JSON.stringify(Object.fromEntries(parts)),
            ctx.actor.userId,
          ],
        );
        const row = rows[0]?.applied;
        if (!row) throw new Error(`the pack row of legal entity ${id} was not written`);
        return { row, before: same?.packVersion ?? null, events };
      },
      audit: ({ row, before }) => ({
        packId: row.packId,
        packVersion: [before, row.packVersion],
        parts: row.parts,
      }),
      events: ({ row, events }) => [
        {
          topic: 'money.pack.applied',
          payload: { legalEntityId: id, packId: row.packId, packVersion: row.packVersion },
        },
        ...events,
      ],
    });
    return applied.row;
  } catch (error) {
    if (error instanceof NothingToApply) return error.row;
    throw error;
  }
}
