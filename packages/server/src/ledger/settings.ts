// The ledger settings of a legal entity (docs/design/part-18.md 3.1, 4.2 "Server", D11): the account
// of each role, whether documents post by themselves and from which day. One row of
// `tenant.ledger_settings` per entity; an entity without a row has the defaults at version 0.
// A role points only at an account of the entity's own country pack, read through the caller's
// store. Server only; the procedures `ledger.settings.*` call these (T18LS14).
import type { LedgerSettings } from '@erp/api-contract';
import {
  commitChange,
  type JsonObject,
  type TenantReadTx,
  type TenantWriteTx,
  ValidationError,
  type ValidationIssue,
} from '@erp/db';
import { ACCOUNT_ROLES } from '@erp/ledger';
import { isRealDay } from '../money/rates.ts';
import { requirePack } from '../packs/index.ts';
import { type LedgerCallContext, type LedgerTypes, requireLedgerTypes } from './context.ts';

/** The settings as stored: `accounts` holds the mapped roles only. */
export interface StoredLedgerSettings {
  legalEntityId: string;
  /** The chart installed; empty while none is. */
  chart: string;
  /** Role key to account id. */
  accounts: Record<string, string>;
  autoPost: boolean;
  /** `YYYY-MM-DD`, or null for no start day. */
  autopostFrom: string | null;
  /** 0 without a row; every write adds 1. */
  version: number;
}

export interface LedgerSettingsPatch {
  /** Role key to account id; `null` clears the role, a role left out keeps its account. */
  accounts?: Readonly<Record<string, string | null>>;
  autoPost?: boolean;
  autopostFrom?: string | null;
}

/** The settings were changed since the caller read them. */
export class LedgerSettingsConflict extends Error {
  readonly code = 'CONFLICT';
  readonly reason = 'version';
  constructor() {
    super('ledger settings conflict: version');
    this.name = 'LedgerSettingsConflict';
  }
}

/** A map, not an object: `constructor` has the form of a role key and names no role. */
const ROLES = new Map(ACCOUNT_ROLES.map((role) => [role.key, role]));

const SETTINGS_JSON = `json_build_object(
    'legalEntityId', legal_entity_id::text, 'chart', chart, 'accounts', accounts,
    'autoPost', auto_post, 'autopostFrom', autopost_from::text, 'version', version)`;

/** The members of a row a change compares and writes. */
type Members = Omit<StoredLedgerSettings, 'legalEntityId' | 'version'>;

/** A real day that the database can hold too: its calendar has no year 0. */
export const isStorableDay = (value: unknown): value is string =>
  isRealDay(value) && !value.startsWith('0000');

const answerOf = (stored: StoredLedgerSettings): LedgerSettings => ({
  ...stored,
  roles: ACCOUNT_ROLES.map(({ key, kinds, usedBy }) => ({ key, kinds: [...kinds], usedBy })),
});

// ---------- the row, inside a transaction ----------

/** The settings of `entityId` (a UUID) in the caller's transaction; without a row the defaults. */
export async function ledgerSettingsIn(
  tx: Pick<TenantReadTx, 'query' | 'tenantId'>,
  entityId: string,
): Promise<StoredLedgerSettings> {
  const rows = await tx.query<{ settings: StoredLedgerSettings }>(
    `select ${SETTINGS_JSON} as settings from tenant.ledger_settings
      where tenant_id = $1::uuid and legal_entity_id = $2::uuid`,
    [tx.tenantId, entityId],
  );
  return (
    rows[0]?.settings ?? {
      legalEntityId: entityId,
      chart: '',
      accounts: {},
      autoPost: true,
      autopostFrom: null,
      version: 0,
    }
  );
}

/**
 * The settings with their row locked. A missing row is made first, with the defaults at version 0:
 * of two first writers the second waits here for the first and then reads what it committed. The
 * caller writes the row (`writeRow`) or rolls back, so no row stays at version 0.
 */
async function lockedSettings(tx: TenantWriteTx, entityId: string): Promise<StoredLedgerSettings> {
  await tx.query(
    `insert into tenant.ledger_settings (tenant_id, legal_entity_id, version)
     values ($1::uuid, $2::uuid, 0) on conflict do nothing`,
    [tx.tenantId, entityId],
  );
  await tx.query(
    `select 1 from tenant.ledger_settings
      where tenant_id = $1::uuid and legal_entity_id = $2::uuid for update`,
    [tx.tenantId, entityId],
  );
  return ledgerSettingsIn(tx, entityId);
}

/** Writes every member of the locked row and raises its version. */
async function writeRow(
  tx: TenantWriteTx,
  entityId: string,
  next: Members,
  userId: string | null,
): Promise<StoredLedgerSettings> {
  const rows = await tx.query<{ settings: StoredLedgerSettings }>(
    `update tenant.ledger_settings
        set chart = $3, accounts = $4::jsonb, auto_post = $5::boolean, autopost_from = $6::date,
            version = version + 1, updated_at = now(), updated_by = $7::uuid
      where tenant_id = $1::uuid and legal_entity_id = $2::uuid
      returning ${SETTINGS_JSON} as settings`,
    [
      tx.tenantId,
      entityId,
      next.chart,
      JSON.stringify(next.accounts),
      next.autoPost,
      next.autopostFrom,
      userId,
    ],
  );
  const settings = rows[0]?.settings;
  if (!settings) throw new Error(`the ledger settings of ${entityId} were not written`);
  return settings;
}

/**
 * What a chart install writes, inside its own change: the chart's id and an account for each role
 * that has none or whose account is among `gone`; any other mapped role keeps its account. The roles
 * are judged under the lock of the row, so a role another change pointed at a new account meanwhile
 * keeps it. Nothing new writes nothing. The caller answers for the roles and accounts (`chartPlan`,
 * `accounts.ts`) and writes the audit row and the event.
 */
export async function writeLedgerRoles(
  tx: TenantWriteTx,
  input: {
    legalEntityId: string;
    /** The id of the installed chart, never empty. */
    chart: string;
    /** Role key to account id. */
    roles: Readonly<Record<string, string>>;
    /** Ids of accounts that are not live: a role on one of them counts as not mapped. */
    gone?: ReadonlySet<string>;
    userId: string | null;
  },
): Promise<{ settings: StoredLedgerSettings; rolesSet: string[] }> {
  if (input.chart === '') throw new Error('writeLedgerRoles: the chart has no id');
  const before = await lockedSettings(tx, input.legalEntityId);
  const keeps = (key: string): boolean => {
    const id = Object.hasOwn(before.accounts, key) ? before.accounts[key] : undefined;
    return id !== undefined && input.gone?.has(id) !== true;
  };
  const added = Object.entries(input.roles).filter(([key]) => !keeps(key));
  if (added.length === 0 && before.chart === input.chart) return { settings: before, rolesSet: [] };
  const accounts = { ...before.accounts, ...Object.fromEntries(added) };
  const next = { ...before, chart: input.chart, accounts };
  return {
    settings: await writeRow(tx, input.legalEntityId, next, input.userId),
    rolesSet: added.map(([key]) => key),
  };
}

// ---------- the procedures' functions ----------

/** `ledger.settings.get`: the settings of an entity whose pack is applied, and every role there is. */
export async function ledgerSettings(
  ctx: Pick<LedgerCallContext, 'db'>,
  legalEntityId: string,
): Promise<LedgerSettings> {
  const { entity } = await requirePack(ctx, legalEntityId, 'accounting');
  return answerOf(await ctx.db.read((tx) => ledgerSettingsIn(tx, entity.id)));
}

/**
 * Every reason a role cannot point at the account given for it. The accounts come from the caller's
 * own store: another tenant's, a removed and an unreadable one are all `unknown_account`, and a
 * field hidden from the caller counts as one that does not fit.
 */
async function accountIssues(
  store: LedgerCallContext['store'],
  { type, f }: LedgerTypes['account'],
  accounts: Readonly<Record<string, string | null>>,
  packId: string,
): Promise<ValidationIssue[]> {
  const given = Object.entries(accounts);
  const ids = given.flatMap(([key, id]) => (id !== null && ROLES.has(key) ? [id] : []));
  const rows = ids.length > 0 ? await store.getMany(type.id, ids) : [];
  const byId = new Map(rows.map((row) => [row.id, row.values]));
  const issues: ValidationIssue[] = [];
  for (const [key, id] of given) {
    const issue = (code: string) => issues.push({ path: `accounts.${key}`, code });
    const role = ROLES.get(key);
    if (!role) issue('unknown_role');
    else if (id !== null) {
      const account = byId.get(id);
      if (!account) {
        issue('unknown_account');
        continue;
      }
      if (account[f.active] !== true) issue('inactive_account');
      if (!role.kinds.some((kind) => kind === account[f.kind])) issue('role_kind');
      if (account[f.pack] !== packId) issue('account_other_pack');
    }
  }
  return issues;
}

/** The settings with `patch` applied. */
function patched(before: StoredLedgerSettings, patch: LedgerSettingsPatch): Members {
  const accounts = { ...before.accounts };
  for (const [key, id] of Object.entries(patch.accounts ?? {})) {
    if (id === null) delete accounts[key];
    else accounts[key] = id;
  }
  return {
    chart: before.chart,
    accounts,
    autoPost: patch.autoPost ?? before.autoPost,
    autopostFrom: patch.autopostFrom === undefined ? before.autopostFrom : patch.autopostFrom,
  };
}

/** `[old, new]` of what differs, a role as `accounts.<role>`. */
function changesOf(before: Members, after: Members): JsonObject {
  const changes: JsonObject = {};
  for (const key of ROLES.keys()) {
    const [old, next] = [before.accounts[key] ?? null, after.accounts[key] ?? null];
    if (old !== next) changes[`accounts.${key}`] = [old, next];
  }
  for (const key of ['autoPost', 'autopostFrom'] as const) {
    if (before[key] !== after[key]) changes[key] = [before[key], after[key]];
  }
  return changes;
}

/** Rolls the change back when the patch holds nothing new; the caller is answered `settings`. */
class Unchanged extends Error {
  constructor(readonly settings: StoredLedgerSettings) {
    super('the ledger settings are unchanged');
  }
}

/**
 * `ledger.settings.set`: the members of `patch`, when `expectedVersion` (left out: any) is the
 * stored version, 0 without a row. A patch that changes nothing writes nothing. Who may change the
 * settings is the caller's check.
 */
export async function setLedgerSettings(
  ctx: LedgerCallContext,
  input: { legalEntityId: string; expectedVersion?: number; patch: LedgerSettingsPatch },
): Promise<LedgerSettings> {
  const { patch, expectedVersion } = input;
  // Before the change: `requirePack` and the store take a connection of their own. The pack cannot
  // become another one before the write, since an entity with an applied pack keeps its country
  // (`money/entities.ts`). An account can be removed, switched off or changed before the write, and
  // at any time after it: that is allowed. Every posting asks again whether an account is live,
  // active and of the entity's pack (`postingIssues`), but not whether its kind still is one the role
  // allows: a manual entry names accounts, not roles. Automatic posting (T18A) picks accounts by
  // role, so it must compare the kind with `ACCOUNT_ROLES` itself.
  const { entity, pack } = await requirePack(ctx, input.legalEntityId, 'accounting');
  const { account } = requireLedgerTypes(ctx.schema);
  const issues = await accountIssues(ctx.store, account, patch.accounts ?? {}, pack.id);
  const from = patch.autopostFrom ?? null;
  if (from !== null && !isStorableDay(from)) {
    issues.push({ path: 'autopostFrom', code: 'invalid_day' });
  }
  if (issues.length > 0) throw new ValidationError(issues);

  let before = {} as StoredLedgerSettings;
  let changes: JsonObject = {};
  try {
    const after = await commitChange<StoredLedgerSettings>(ctx.db, {
      actor: ctx.actor,
      action: 'ledger.settings.set',
      object: { kind: 'ledger_settings', id: entity.id },
      authorize: async () => {},
      validate: async (tx) => {
        before = await lockedSettings(tx, entity.id);
        if (expectedVersion !== undefined && expectedVersion !== before.version) {
          throw new LedgerSettingsConflict();
        }
        changes = changesOf(before, patched(before, patch));
        if (Object.keys(changes).length === 0) throw new Unchanged(before);
      },
      apply: (tx) => writeRow(tx, entity.id, patched(before, patch), ctx.actor.userId),
      audit: () => ({ changes }),
      events: () => [{ topic: 'ledger.settings.changed', payload: { legalEntityId: entity.id } }],
    });
    return answerOf(after);
  } catch (error) {
    if (error instanceof Unchanged) return answerOf(error.settings);
    throw error;
  }
}
