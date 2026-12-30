// The tax provider's account of a legal entity (design part 15, R5; Q15.136): the row of
// `tenant.tax_provider_accounts` (migration 1542), which holds the account's public id and never a
// key: the platform's key stays in the adapter. Only an entity whose country pack leaves the tax to
// a provider has one. The two functions of the settings refuse with `requirePack` first; an
// archived entity can be read, not set. Who may call is the caller's check. Server only.
import { commitChange, type TenantDb, type TenantReadTx, ValidationError } from '@erp/db';
import { lockEntities, lockedEntity, type MoneyCallContext } from '../money/entities.ts';
import { entityIdOf } from '../packs/apply.ts';
import { requirePack } from '../packs/index.ts';
import { FinanceConflict } from './errors.ts';

/** The one provider there is; the column's check and the packs' `tax.provider` say the same. */
const PROVIDER = 'stripe_tax';

/** The stored account, as the tax engine reads it. */
export interface ProviderAccount {
  provider: typeof PROVIDER;
  accountRef: string;
  version: number;
}
/** The account as the settings show it. */
export interface ProviderAccountSetting {
  legalEntityId: string;
  provider: typeof PROVIDER;
  /** Null while none is stored. */
  accountRef: string | null;
  /** 0 before the first one; above 0 without one after a restore. A set sends what was read. */
  version: number;
}
export interface ProviderAccountInput {
  legalEntityId: string;
  /** `acct_...`; the contract's schema and the column's check hold its form. */
  accountRef: string;
  /** The `version` of `getProviderAccount` the choice was made on. */
  expectedVersion: number;
}

/** The row as stored. No account: the empty form a tenant restore leaves, which keeps the version. */
type StoredAccount = Omit<ProviderAccount, 'accountRef'> & { accountRef: string | null };

const ROW_JSON = `json_build_object(
    'provider', provider, 'accountRef', account_ref, 'version', version)`;

/** The row of `entityId` (a UUID), read in the caller's transaction. */
async function accountIn(
  tx: Pick<TenantReadTx, 'query' | 'tenantId'>,
  entityId: string,
): Promise<StoredAccount | null> {
  const rows = await tx.query<{ account: StoredAccount }>(
    `select ${ROW_JSON} as account from tenant.tax_provider_accounts
      where tenant_id = $1::uuid and legal_entity_id = $2::uuid`,
    [tx.tenantId, entityId],
  );
  return rows[0]?.account ?? null;
}

const settingOf = (id: string, account: StoredAccount | null): ProviderAccountSetting => ({
  legalEntityId: id,
  provider: PROVIDER,
  accountRef: account?.accountRef ?? null,
  version: account?.version ?? 0,
});

/** The id of the entity as stored, when its applied pack leaves the tax to a provider. */
async function providerEntity(db: TenantDb, legalEntityId: string): Promise<string> {
  const { entity, pack } = await requirePack({ db }, legalEntityId, 'invoicing');
  if (pack.tax?.engine !== 'provider') {
    throw new ValidationError([{ path: 'legalEntityId', code: 'not_provider_pack' }]);
  }
  return entity.id;
}

/**
 * The stored account of an entity, for the tax engine, which has judged the entity and its pack
 * already; null when none is stored, and for an id the tenant does not hold.
 */
export async function providerAccount(
  db: TenantDb,
  legalEntityId: string,
): Promise<ProviderAccount | null> {
  const id = entityIdOf(legalEntityId);
  const row = id === null ? null : await db.read((tx) => accountIn(tx, id));
  return row === null || row.accountRef === null ? null : { ...row, accountRef: row.accountRef };
}

/** The entities of the tenant with the same account as `legalEntityId`, itself among them if it has one. */
export async function entitiesWithSameAccount(
  db: TenantDb,
  legalEntityId: string,
): Promise<string[]> {
  const rows = await db.read((tx) =>
    tx.query<{ id: string }>(
      `select other.legal_entity_id::text as id
         from tenant.tax_provider_accounts own
         join tenant.tax_provider_accounts other
           on other.tenant_id = own.tenant_id and other.provider = own.provider
          and other.account_ref = own.account_ref
        where own.tenant_id = $1::uuid and own.legal_entity_id = $2::uuid`,
      [tx.tenantId, legalEntityId],
    ),
  );
  return rows.map(({ id }) => id);
}

/** `finance.taxProvider.get`: the account of an entity, `version` 0 before it had one. */
export async function getProviderAccount(
  ctx: Pick<MoneyCallContext, 'db'>,
  input: { legalEntityId: string },
): Promise<ProviderAccountSetting> {
  const id = await providerEntity(ctx.db, input.legalEntityId);
  return settingOf(id, await ctx.db.read((tx) => accountIn(tx, id)));
}

/** Ends the change when the row already holds what was sent: nothing is written. */
class NothingToSet extends Error {
  constructor(readonly account: StoredAccount) {
    super('the tax provider account is unchanged');
  }
}

/**
 * `finance.taxProvider.set`: writes the account. It takes the tenant's entity lock, so two sets,
 * the first ones too, or a set and an archive of the entity run one after the other and each judges
 * what the other left. The gate runs before: it takes a connection of its own, and an applied
 * entity keeps its country, so the pack cannot change in between.
 */
export async function setProviderAccount(
  ctx: MoneyCallContext,
  input: ProviderAccountInput,
): Promise<ProviderAccountSetting> {
  const id = await providerEntity(ctx.db, input.legalEntityId);
  let before: StoredAccount | null = null;
  try {
    const account = await commitChange<StoredAccount>(ctx.db, {
      actor: ctx.actor,
      action: 'finance.taxProvider.set',
      object: { kind: 'legal_entity', id },
      authorize: async () => {},
      validate: async (tx) => {
        await lockEntities(tx);
        const { archivedAt } = await lockedEntity(tx, id);
        if (archivedAt !== null) {
          throw new ValidationError([{ path: 'legalEntityId', code: 'archived' }]);
        }
        before = await accountIn(tx, id);
        if ((before?.version ?? 0) !== input.expectedVersion) {
          throw new FinanceConflict('stale_version');
        }
        if (before?.accountRef === input.accountRef) throw new NothingToSet(before);
      },
      apply: async (tx) => {
        const rows = await tx.query<{ account: StoredAccount }>(
          `insert into tenant.tax_provider_accounts as a
             (tenant_id, legal_entity_id, provider, account_ref, updated_by)
           values ($1::uuid, $2::uuid, $3, $4, $5::uuid)
           on conflict (tenant_id, legal_entity_id) do update
             set provider = excluded.provider,
                 account_ref = excluded.account_ref,
                 version = a.version + 1,
                 updated_at = now(),
                 updated_by = excluded.updated_by
           returning ${ROW_JSON} as account`,
          [tx.tenantId, id, PROVIDER, input.accountRef, ctx.actor.userId],
        );
        const row = rows[0]?.account;
        if (!row) throw new Error(`the tax provider account of entity ${id} was not written`);
        return row;
      },
      audit: (after) => ({
        changes: { accountRef: [before?.accountRef ?? null, after.accountRef] },
      }),
      events: () => [{ topic: 'finance.taxProvider.changed', payload: { legalEntityId: id } }],
    });
    return settingOf(id, account);
  } catch (error) {
    if (error instanceof NothingToSet) return settingOf(id, error.account);
    throw error;
  }
}
