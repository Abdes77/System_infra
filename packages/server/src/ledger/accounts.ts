// The accounts of a country pack's chart (docs/design/part-18.md D11, 4.2 "accounts.ts", L1, L3).
// Installing a chart adds the accounts whose number is free in the pack and points the entity's
// roles without a live account at them: when the pack is applied (`chart-applier.ts`) and on request
// (`installChart`, `ledger.chart.install`).
//
// The accounts are written as the system, in the one change of the install: a create of the record
// store opens a change of its own, so a chart would be about a hundred transactions and a failure
// would leave half of it. So this file answers for who asked: `installChart` refuses a caller who may
// not create accounts; `applyPack` runs for a holder of `customize` only.
//
// LOCKS. The accounts belong to the pack, not to the entity, so two entities of one pack installed at
// once would both add the same numbers. Every install therefore holds the tenant's entity lock
// (`lockEntities`) and then the entity's row (`lockedEntity`), in this order. A person who creates an
// account takes neither: whoever comes second is refused `not_unique`.
//
// A read of `systemReads` is awaited before the next write on the same `tx`: a write sent while it
// runs would be undone with its savepoint.
import type { CountryPack } from '@erp/country-packs';
import {
  type Actor,
  claimCommand,
  commitChange,
  completeCommand,
  ForbiddenError,
  type OutboxEvent,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import { ACCOUNT_ROLES } from '@erp/ledger';
import {
  type AccessPolicy,
  type FieldValue,
  GET_MANY_IDS_MAX,
  LIST_LIMIT_MAX,
  type RecordRow,
  type SchemaView,
  savedEvents,
} from '@erp/records';
import {
  insertSystemRows,
  type SystemCtx,
  type SystemReadCtx,
  systemReads,
} from '@erp/records/system';
import { lockEntities, lockedEntity } from '../money/entities.ts';
import { publishedSchemaIn, requirePack } from '../packs/index.ts';
import { chartPlan } from './chart-plan.ts';
import { type LedgerCallContext, type LedgerTypes, requireLedgerTypes } from './context.ts';
import type { PostingAccount } from './lines.ts';
import { ledgerSettingsIn, writeLedgerRoles } from './settings.ts';

type AccountType = LedgerTypes['account'];
type ChartAccount = NonNullable<CountryPack['chart']>['accounts'][number];

/** What an install did: account numbers and role keys. */
export interface ChartInstall {
  added: string[];
  /** The numbers of the chart that a live account of the pack has already. */
  skipped: string[];
  rolesSet: string[];
}

/** An account a role may point at. */
interface Candidate {
  id: string;
  kind: FieldValue | undefined;
  active: boolean;
}

const KINDS_OF = new Map(ACCOUNT_ROLES.map((role) => [role.key, role.kinds as readonly string[]]));

/**
 * The live accounts of the pack `packId` by number, with what this change wrote. Read as the system:
 * nothing of the answer goes to a person whose right to it was not checked.
 */
export async function liveAccounts(
  c: SystemReadCtx,
  { type, f }: AccountType,
  packId: string,
): Promise<Map<string, Candidate>> {
  const reads = systemReads(c);
  const found = new Map<string, Candidate>();
  let cursor: string | null = null;
  do {
    const page: { rows: RecordRow[]; nextCursor: string | null } = await reads.list({
      typeId: type.id,
      filter: {
        v: 1,
        root: { op: 'eq', left: { field: f.pack }, right: { value: packId } },
      },
      limit: LIST_LIMIT_MAX,
      ...(cursor === null ? {} : { cursor }),
    });
    for (const { id, values } of page.rows) {
      const account = { id, kind: values[f.kind], active: values[f.active] === true };
      found.set(String(values[f.number]), account);
    }
    cursor = page.nextCursor;
  } while (cursor !== null);
  return found;
}

/**
 * The accounts `ids` for the posting checks, by id: number, kind, report line, pack and active, read
 * as the system in the caller's transaction. An id without an entry names no live account of the
 * tenant (removed, unknown, another tenant's), so `deleted` is never true. Nobody's right to an
 * account is checked: nothing of the answer goes to a person who was not.
 */
export async function accountsByIds(
  c: SystemReadCtx,
  ids: readonly string[],
): Promise<Map<string, PostingAccount>> {
  const { type, f } = requireLedgerTypes(c.schema).account;
  const shown = new Set([f.number, f.kind, f.report_line, f.pack, f.active]);
  const reads = systemReads(c);
  const wanted = [...new Set(ids)];
  const found = new Map<string, PostingAccount>();
  for (let from = 0; from < wanted.length; from += GET_MANY_IDS_MAX) {
    for (const row of await reads.getMany(type.id, wanted.slice(from, from + GET_MANY_IDS_MAX))) {
      const values = Object.fromEntries(Object.entries(row.values).filter(([id]) => shown.has(id)));
      found.set(row.id, { ...row, values, deleted: false });
    }
  }
  return found;
}

/** The values of a new account of the chart, by field id. */
function valuesOf({ f }: AccountType, account: ChartAccount, packId: string) {
  const name = account.name.en ?? Object.values(account.name)[0];
  if (!name) throw new Error(`account ${account.number} of the pack ${packId} has no name`);
  return {
    [f.number]: account.number,
    [f.name]: name,
    [f.kind]: account.kind,
    [f.report_line]: account.reportLine,
    [f.active]: true,
    [f.pack]: packId,
    ...(f.sru_code && account.sruCode ? { [f.sru_code]: account.sruCode } : {}),
    ...(f.tax_code && account.taxCode ? { [f.tax_code]: account.taxCode } : {}),
  };
}

/**
 * The refusal of an insert without its field ids: neither caller sent an account, and a field's id
 * may be hidden from the person who gets the answer (the head of the system writes asks for this).
 */
const withoutPaths = (error: unknown): unknown =>
  error instanceof ValidationError
    ? new ValidationError(error.issues.map(({ code }) => ({ path: '', code })))
    : error;

/**
 * Installs the chart of `pack` for `entity` inside the caller's change. The caller holds
 * `lockEntities` and `lockedEntity` (the head of this file), has checked who asked, and emits
 * `events`: one per account made (`savedEvents`), and `ledger.settings.changed` when the settings
 * were written. Installed again it adds and sets nothing.
 *
 * A number a live account of the pack has is skipped, whoever made that account. A role is set when
 * it has no account or a removed one, and only to an active account of a kind the role allows (a
 * person may have made that number an account of another kind); otherwise it stays as it was.
 */
export async function installChartIn(
  tx: TenantWriteTx,
  input: {
    schema: SchemaView;
    actor: Actor;
    entity: { id: string };
    pack: CountryPack;
  },
): Promise<ChartInstall & { settingsVersion: number; events: OutboxEvent[] }> {
  const { schema, actor, entity, pack } = input;
  const { chart } = pack;
  if (!chart) throw new Error(`the pack ${pack.id} has no chart`);
  const account = requireLedgerTypes(schema).account;
  const c: SystemCtx = { tx, schema, actor };

  const accounts = await liveAccounts(c, account, pack.id);
  const before = await ledgerSettingsIn(tx, entity.id);
  const mapped = Object.values(before.accounts);
  const live = await accountsByIds(c, mapped);
  const gone = new Set(mapped.filter((id) => !live.has(id)));
  // Each read has its own snapshot: an account a person removed between the two is free again.
  for (const [number, { id }] of accounts) if (gone.has(id)) accounts.delete(number);
  const plan = chartPlan(
    chart,
    new Set(accounts.keys()),
    Object.fromEntries(Object.entries(before.accounts).filter(([, id]) => !gone.has(id))),
  );
  if (plan.issues.length > 0) {
    // The registry validated the chart when it was created.
    throw new Error(`the chart ${chart.id} is not sound: ${JSON.stringify(plan.issues[0])}`);
  }

  const ids = await insertSystemRows(
    c,
    account.type.id,
    plan.add.map((a) => ({ values: valuesOf(account, a, pack.id) })),
  ).catch((error: unknown) => {
    throw withoutPaths(error);
  });
  plan.add.forEach((a, i) => {
    accounts.set(a.number, { id: ids[i] as string, kind: a.kind, active: true });
  });

  const roles: Record<string, string> = {};
  for (const [role, number] of Object.entries(plan.roles)) {
    const found = accounts.get(number);
    const fits = KINDS_OF.get(role)?.some((kind) => kind === found?.kind);
    if (found?.active && fits) roles[role] = found.id;
  }
  const { settings, rolesSet } = await writeLedgerRoles(tx, {
    legalEntityId: entity.id,
    chart: chart.id,
    roles,
    gone,
    userId: actor.userId,
  });

  const events = savedEvents(
    'created',
    account.type.id,
    ids.map((id) => ({ id, version: 1 })),
  );
  if (rolesSet.length > 0 || before.chart !== chart.id) {
    events.push({ topic: 'ledger.settings.changed', payload: { legalEntityId: entity.id } });
  }
  return {
    added: plan.add.map((a) => a.number),
    skipped: plan.skipped,
    rolesSet,
    settingsVersion: settings.version,
    events,
  };
}

/**
 * Whether `policy` lets its holder do `action` with every record of the type `typeId`. A rule with a
 * condition does not: whoever asks judges no condition.
 */
export function mayAll(policy: AccessPolicy, typeId: string, action: 'read' | 'create'): boolean {
  const own = Object.hasOwn(policy.types, typeId) ? policy.types[typeId] : undefined;
  const rule = (own ?? policy.all)?.[action];
  return rule?.allow === true && rule.when === undefined && rule.via === undefined;
}

/** Rolls the change of a repeated command back: nothing is written. */
class Replayed extends Error {
  constructor() {
    super('the chart was installed by this command');
  }
}

/**
 * `ledger.chart.install`: the chart of the entity's applied pack, installed again. The caller must be
 * allowed to create accounts; whether they hold `customize` is the procedure's check. The same
 * `commandId` again writes nothing, also when an account was removed since, and answers every number
 * as skipped.
 *
 * The audit row holds counts and role keys, no value of an account, and names the account type:
 * `auditDetailsFor` then shows it as `{}` to a reader who may not read accounts. The accounts'
 * values are in their own history.
 */
export async function installChart(
  ctx: LedgerCallContext,
  input: { legalEntityId: string; commandId: string },
): Promise<ChartInstall> {
  // Before the change: `requirePack` takes a connection of its own. The entity keeps its country, and
  // so its pack, from the moment a pack is applied (`money/entities.ts`).
  const { entity, pack } = await requirePack(ctx, input.legalEntityId, 'accounting');
  const typeId = requireLedgerTypes(ctx.schema).account.type.id;
  if (!mayAll(ctx.policy, typeId, 'create')) throw new ForbiddenError();

  const { commandId } = input;
  const { actor } = ctx;
  const action = 'ledger.chart.install';
  const object = { kind: 'ledger_settings', id: entity.id };
  try {
    const { added, skipped, rolesSet } = await commitChange(ctx.db, {
      actor,
      action,
      object,
      authorize: async () => {},
      validate: async (tx) => {
        await lockEntities(tx);
        await lockedEntity(tx, entity.id);
        const claim = await claimCommand(tx, { commandId, actor, action, object });
        if (claim.replay) throw new Replayed();
      },
      apply: async (tx) => {
        const schema = await publishedSchemaIn(tx);
        const done = await installChartIn(tx, { schema, actor, entity, pack });
        const version = done.settingsVersion;
        await completeCommand(tx, commandId, { typeId, id: entity.id, version });
        return done;
      },
      audit: (done) => ({
        typeId,
        packId: pack.id,
        chart: pack.chart?.id ?? '',
        added: done.added.length,
        skipped: done.skipped.length,
        rolesSet: done.rolesSet,
      }),
      events: (done) => [
        { topic: 'ledger.chart.installed', payload: { legalEntityId: entity.id, packId: pack.id } },
        ...done.events,
      ],
    });
    return { added, skipped, rolesSet };
  } catch (error) {
    if (!(error instanceof Replayed)) throw error;
    const skipped = (pack.chart?.accounts ?? []).map((account) => account.number);
    return { added: [], skipped, rolesSet: [] };
  }
}
