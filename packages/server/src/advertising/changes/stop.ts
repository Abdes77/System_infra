// The stop (Q41.1141, step TADSS15b): one transaction that everybody uses: the tenant, staff, the
// watchdog, a part of the system. It notes the stop, cancels what has not left, writes one safety pause for
// each campaign of ours that may be active and queues the job that sends them. Beside it the pause of one
// campaign, the removal of one on an account that is left, and the end of a stop of the system.
//
// All of them only close: nothing here starts, raises or creates anything. Each takes the tenant's lock
// first; the caller holds nothing that comes after it, and its `commitChange` writes the audit row
// (`stopAudit`) and an event.
import { type Change, type ChangeBasis, changeKey } from '@erp/ads';
import { type Json, type TenantWriteTx, ValidationError } from '@erp/db';
import { enqueueJob } from '@erp/jobs';
import {
  type AdsAccountRow,
  accountsIn,
  isAccountId as isId,
  lockAccount,
  lockAccounts,
} from '../accounts/rows.ts';
import { localDayOf } from '../core/clock.ts';
import { lockSettings } from '../core/settings.ts';
import { cancelOpen } from './journal.ts';
import { runnerBasis, type WrittenChange, writeChanges } from './write.ts';

type SafetyBasis = Extract<ChangeBasis, { kind: 'safety' }>;
/** A part of the system that stops an account for a reason of its own; it alone ends that stop. */
export type SystemCause = `system_${string}`;
/** Why something is paused. What is finer stands in the reason's `code`. */
export type StopCause = SafetyBasis['cause'] | SystemCause;

const KERNEL_CAUSES: Readonly<Record<SafetyBasis['cause'], true>> = {
  stopped: true,
  limit: true,
  total: true,
  funds: true,
  blind: true,
  changed_outside: true,
};
/** With the 40 characters of a code of the journal. */
const SYSTEM_CAUSE = /^system_[a-z][a-z0-9_]{0,32}$/;
const isSystem = (cause: string): cause is SystemCause => SYSTEM_CAUSE.test(cause);

function checkCause(cause: string): void {
  if (!Object.hasOwn(KERNEL_CAUSES, cause) && !isSystem(cause)) {
    throw new ValidationError([{ path: 'cause', code: 'invalid' }]);
  }
}
/** The kernel's list of causes is closed: a part of the system stops, and its code goes into the reason. */
const kernelCause = (cause: StopCause): SafetyBasis['cause'] =>
  isSystem(cause) ? 'stopped' : (cause as SafetyBasis['cause']);

// ---------- which stop stands ----------

/** What `ads_accounts.stop_cause` holds: the cause, but for a person's stop who made it. */
export const STOPPED_BY_STAFF = 'stopped_by_staff';
export const STOPPED_BY_TENANT = 'stopped_by_tenant';

/**
 * How strong a stop of an account is: staff's, somebody else's change, the tenant's, a part of the
 * system's, the watchdog's. The tenant's stands below `changed_outside`, which only staff may end: else
 * the tenant could end that one by stopping and going on.
 */
function strengthOf(stopCause: string): number {
  if (stopCause === STOPPED_BY_STAFF) return 5;
  if (stopCause === 'changed_outside') return 4;
  if (stopCause === STOPPED_BY_TENANT) return 3;
  return isSystem(stopCause) ? 2 : 1;
}

/** Whether a stop was noted, and since when the one that stands now does. */
interface Noted {
  noted: boolean;
  at: string;
}

/** Notes the stop of an account, unless one that is as strong stands. */
async function noteAccountStop(
  tx: TenantWriteTx,
  account: AdsAccountRow,
  stopCause: string,
  now: string,
): Promise<Noted> {
  const { stoppedAt, stopCause: standing } = account;
  if (stoppedAt !== null && strengthOf(standing ?? '') >= strengthOf(stopCause)) {
    return { noted: false, at: stoppedAt };
  }
  await tx.query(
    `update tenant.ads_accounts
        set stopped_at = $3::timestamptz, stop_cause = $4, updated_at = now()
      where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, account.id, now, stopCause],
  );
  return { noted: true, at: now };
}

const TENANT_STRENGTH: Readonly<Record<StopBy, number>> = {
  staff: 3,
  tenant: 2,
  system: 1,
  safety: 1,
};

/**
 * Notes the stop of the tenant, unless one that is as strong stands: staff's, then a member's, then the
 * watch's. What was starting or on is `stopping` until every pause is confirmed.
 */
async function noteTenantStop(
  tx: TenantWriteTx,
  input: { by: StopBy; person: string | null; reason: string; now: string },
): Promise<Noted> {
  const { by, person, reason, now } = input;
  const [standing] = await tx.query<{ at: Date | null; strength: number }>(
    `select stopped_at as at, case when stopped_by_staff then 3 when stopped_by is not null then 2
                                   else 1 end as strength
       from tenant.ads_settings where tenant_id = $1::uuid`,
    [tx.tenantId],
  );
  const at = standing?.at ?? null;
  const isKept = at !== null && (standing?.strength ?? 0) >= TENANT_STRENGTH[by];
  await tx.query(
    `update tenant.ads_settings
        set state = case when state in ('starting', 'on') then 'stopping' else state end,
            ${isKept ? '' : 'stopped_at = $2::timestamptz, stopped_by = $3::uuid, stopped_by_staff = $4::boolean, stop_reason = $5,'}
            updated_at = now()
      where tenant_id = $1::uuid`,
    isKept ? [tx.tenantId] : [tx.tenantId, now, person, by === 'staff', reason],
  );
  return { noted: !isKept, at: isKept ? at.toISOString() : now };
}

// ---------- the pauses ----------

interface Campaign {
  id: string;
  accountId: string;
  platform: Change['platform'];
  /** The instant of the stop the pause belongs to. */
  at: string;
}

/**
 * One safety pause for each of these campaigns, but for one that has a pause of ours open or under way.
 * The key holds the instant of the stop, so a stop that is asked for again finds its own pause: one that
 * failed, was refused or cancelled goes back to `ready`. One that is applied has had its effect, and a campaign that
 * may be active again gets a new one: a key never holds a pause back.
 */
async function pauseAll(
  tx: TenantWriteTx,
  campaigns: readonly Campaign[],
  input: { cause: SafetyBasis['cause']; reason: Change['reason']; now: string },
): Promise<WrittenChange[]> {
  if (campaigns.length === 0) return [];
  const { cause, reason, now } = input;
  const ids = campaigns.map(({ id }) => id);
  const rows = await tx.query<{
    id: string;
    key: string;
    objectId: string;
    state: WrittenChange['state'];
    at: string;
  }>(
    `select id, change_key as key, action->>'objectId' as "objectId", state, basis->>'at' as at
       from tenant.ads_changes
      where tenant_id = $1::uuid and account_id = any($2::uuid[])
        and state in ('ready', 'waiting', 'sending', 'unknown', 'applied')
        and basis->>'kind' = 'safety' and action->>'kind' = 'set_status'
        and action->>'status' = 'paused' and action->>'objectId' = any($3::text[])`,
    [tx.tenantId, [...new Set(campaigns.map(({ accountId }) => accountId))], ids],
  );
  const open = new Map<string, WrittenChange>();
  /** The instants of the pauses that had their effect, by campaign. */
  const spent = new Set<string>();
  for (const { objectId, at: instant, id, key, state } of rows) {
    if (state === 'applied') spent.add(`${objectId} ${Date.parse(instant)}`);
    else open.set(objectId, { id, key, state, outcome: 'there' });
  }
  const freeInstant = ({ id, at }: Campaign): string => {
    if (!spent.has(`${id} ${Date.parse(at)}`)) return new Date(at).toISOString();
    let instant = Date.parse(now);
    while (spent.has(`${id} ${instant}`)) instant += 1;
    return new Date(instant).toISOString();
  };
  const changes = campaigns
    .filter(({ id }) => !open.has(id))
    .map((campaign): Change => {
      const { id, accountId, platform } = campaign;
      const action = { kind: 'set_status', objectId: id, planKey: null, status: 'paused' } as const;
      const basis = { kind: 'safety', cause, at: freeInstant(campaign) } as const;
      return {
        key: changeKey(accountId, basis, action),
        accountId,
        platform,
        action,
        basis,
        reason,
      };
    });
  const written = await writeChanges(tx, { changes, state: 'ready', by: 'safety', now });
  return [...open.values(), ...written];
}

/** Our campaign with this id, of an account of this tenant; a `ValidationError` for any other. */
async function ourCampaign(
  tx: TenantWriteTx,
  objectId: string,
): Promise<Omit<Campaign, 'at'> & { timeZone: string }> {
  const [found] = await tx.query<Omit<Campaign, 'at'> & { timeZone: string; ours: boolean }>(
    `select o.id, o.account_id as "accountId", a.platform, a.time_zone as "timeZone", o.ours
       from tenant.ads_objects o
       join tenant.ads_accounts a on a.tenant_id = o.tenant_id and a.id = o.account_id
      where o.tenant_id = $1::uuid and o.id = $2::uuid and o.kind = 'campaign'`,
    [tx.tenantId, objectId],
  );
  if (found === undefined) throw new ValidationError([{ path: 'objectId', code: 'not_found' }]);
  if (!found.ours) throw new ValidationError([{ path: 'objectId', code: 'not_ours' }]);
  return found;
}

// ---------- what is offered ----------

export type StopBy = 'staff' | 'tenant' | 'system' | 'safety';

export type StopInput = {
  cause: StopCause;
  by: StopBy;
  /** Why, finer than the cause: `unpaid`, `feature_off`, `collection_ended`. Left out: the cause. */
  reason?: Change['reason'];
  now: string;
} /** `person`: the member, who must be given, or the one of our staff who stops. */ & (
  | { level: 'tenant'; person?: string }
  /** Several at once are locked in the order of their ids: never two calls for two accounts. */
  | { level: 'account'; accountId: string | readonly string[] }
);

export interface Stopped {
  /** False: a stop as strong stood already, and it is kept. */
  noted: boolean;
  cancelled: string[];
  /** One for each campaign of ours that may be active, also those that were open already. */
  pauses: WrittenChange[];
}

/** Whether the stop changed anything: a repeated one may write nothing. */
export const changedBy = ({ noted, cancelled, pauses }: Stopped): boolean =>
  noted || cancelled.length > 0 || pauses.some(({ outcome }) => outcome !== 'there');

/** The audit detail of a stop: ids and codes. */
export const stopAudit = (
  input: StopInput,
  { noted, cancelled, pauses }: Stopped,
): Record<string, Json> => ({
  level: input.level,
  ...(input.level === 'account' ? { accountId: input.accountId as Json } : {}),
  cause: input.cause,
  reason: input.reason?.code ?? input.cause,
  by: input.by,
  noted,
  cancelled,
  pauses: pauses.filter(({ outcome }) => outcome !== 'there').map(({ id }) => id),
});

/**
 * Stops the tenant or some of its accounts, in the caller's transaction. From its commit on the claim
 * refuses everything but what closes. A change that is half done stays: it is finished or paused at the
 * platform; one that was sent is read back. Repeated, it writes only what is missing.
 *
 * A person's stop, `by` `staff` or `tenant`, has the cause `stopped`, and so has every stop of the tenant:
 * a limit or the funds stop accounts. Ending a stop starts nothing by itself.
 */
export async function stopIn(tx: TenantWriteTx, input: StopInput): Promise<Stopped> {
  const { cause, by, now } = input;
  checkCause(cause);
  if (cause !== 'stopped' && (input.level === 'tenant' || by === 'staff' || by === 'tenant')) {
    throw new ValidationError([{ path: 'cause', code: 'invalid' }]);
  }
  if (input.level === 'tenant' && by === 'tenant' && input.person === undefined) {
    throw new ValidationError([{ path: 'person', code: 'required' }]);
  }
  const reason = input.reason ?? { code: cause, figures: {} };
  await lockSettings(tx);

  let accounts: AdsAccountRow[];
  let noted = false;
  /** Since when each open account is stopped by this. */
  const since = new Map<string, string>();
  if (input.level === 'tenant') {
    accounts = await accountsIn(tx);
    const person = by === 'staff' || by === 'tenant' ? (input.person ?? null) : null;
    const stop = await noteTenantStop(tx, { by, person, reason: reason.code, now });
    noted = stop.noted;
    for (const { id, status } of accounts) if (status !== 'closed') since.set(id, stop.at);
  } else {
    const { accountId } = input;
    const ids = new Set(typeof accountId === 'string' ? [accountId] : accountId);
    accounts = await lockAccounts(tx, [...ids]);
    if (ids.size === 0 || accounts.length !== ids.size) {
      throw new ValidationError([{ path: 'accountId', code: 'not_found' }]);
    }
    const byPerson = {
      staff: STOPPED_BY_STAFF,
      tenant: STOPPED_BY_TENANT,
      system: null,
      safety: null,
    };
    for (const account of accounts) {
      // A closed account has no route: nothing of it can be sent.
      if (account.status === 'closed') continue;
      const stop = await noteAccountStop(tx, account, byPerson[by] ?? cause, now);
      noted ||= stop.noted;
      since.set(account.id, stop.at);
    }
  }

  const cancelled: string[] = [];
  const scopes = input.level === 'tenant' ? [{}] : accounts.map(({ id }) => ({ accountId: id }));
  for (const scope of scopes) {
    cancelled.push(...(await cancelOpen(tx, { ...scope, exceptSafety: true, by })));
  }

  // A start that has left, or is half done, can no longer be cancelled: its campaign still reads as paused here
  // and may be active at the platform. Its pause must not wait for an answer that may never come.
  const active = await tx.query<{ id: string; accountId: string }>(
    `with starts as materialized (
       select account_id, plan_id, action->>'objectId' as object_id, action->>'planKey' as plan_key
         from tenant.ads_changes
        where tenant_id = $1::uuid and account_id = any($2::uuid[])
          and (state in ('sending', 'unknown') or partial)
          and action->>'kind' = 'set_status' and action->>'status' = 'active')
     select id, account_id as "accountId" from tenant.ads_objects
      where tenant_id = $1::uuid and account_id = any($2::uuid[]) and kind = 'campaign' and ours
        and (status = 'active' or unconfirmed_since is not null
             or id::text = any(array(select object_id from starts where object_id is not null))
             or concat_ws(' ', account_id, plan_id, plan_key) = any(array(
                  select concat_ws(' ', account_id, plan_id, plan_key) from starts
                   where plan_id is not null and plan_key is not null)))
      order by id`,
    [tx.tenantId, [...since.keys()]],
  );
  const platforms = new Map(accounts.map(({ id, platform }) => [id, platform]));
  const campaigns = active.map(({ id, accountId }): Campaign => {
    const [platform, at] = [platforms.get(accountId), since.get(accountId)];
    return { id, accountId, platform: platform as Campaign['platform'], at: at as string };
  });
  const pauses = await pauseAll(tx, campaigns, { cause: kernelCause(cause), reason, now });
  // `writeChanges` queued it when it wrote one. Else the job still has to see that nothing runs any more.
  if (pauses.every(({ outcome }) => outcome === 'there')) {
    await enqueueJob(tx, 'advertising.pause', {});
  }
  return { noted, cancelled, pauses };
}

/**
 * Ends the stop of an account that a part of the system made, by its own code. `other_stop`, and nothing
 * is written, when another cause stands, a person's or `changed_outside`; `not_stopped` when none does. It
 * starts nothing: what was paused goes on only when it is asked for and judged anew. Of two stops the
 * stronger is kept alone, so the caller stops again what it still wants stopped after a person ended theirs.
 */
export async function endSystemStop(
  tx: TenantWriteTx,
  input: { accountId: string; cause: SystemCause; by: 'system' | 'staff'; now: string },
): Promise<'ended' | 'other_stop' | 'not_stopped'> {
  const { accountId, cause, now } = input;
  if (!isSystem(cause)) throw new ValidationError([{ path: 'cause', code: 'invalid' }]);
  await lockSettings(tx);
  const { stoppedAt, stopCause } = await lockAccount(tx, accountId);
  if (stoppedAt === null) return 'not_stopped';
  if (stopCause !== cause) return 'other_stop';
  await tx.query(
    `update tenant.ads_accounts set stopped_at = null, stop_cause = null, updated_at = $3::timestamptz
      where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, accountId, now],
  );
  return 'ended';
}

/**
 * Pauses one campaign of ours, in the caller's transaction: `not_found` for an id that is not this
 * tenant's campaign, `not_ours` for a person's. **It cancels nothing**, whatever its cause: no other change
 * of the campaign is touched, and a start written before it is refused by the claim (TADSS15c). A pause of
 * it that is open or under way is answered and not written twice; nothing else holds it back.
 */
export async function pauseCampaign(
  tx: TenantWriteTx,
  input: { objectId: string; cause: StopCause; reason: Change['reason']; now: string },
): Promise<WrittenChange> {
  const { objectId, cause, now } = input;
  checkCause(cause);
  await lockSettings(tx);
  const campaign = await ourCampaign(tx, objectId);
  // The code of the part of the system that asked: the kernel's cause does not say it.
  const { code, figures } = input.reason;
  const reason = { code, figures: isSystem(cause) ? { ...figures, system: cause } : figures };
  const [pause] = await pauseAll(tx, [{ ...campaign, at: now }], {
    cause: kernelCause(cause),
    reason,
    now,
  });
  return pause as WrittenChange;
}

/**
 * Removes one campaign of ours for good, on the path on which its account is left; `removalId` is the id
 * of that removal. The only way to a removal by the runner. A removal that is open, or that was applied for
 * this `removalId`, is answered and not written twice; after one that failed, was refused or was cancelled
 * by a stop there may be another, at most 4 on a day of the account: null when the day has none left. Null
 * too when the campaign is removed already.
 */
export async function removeLeaving(
  tx: TenantWriteTx,
  input: { objectId: string; removalId: string; now: string },
): Promise<WrittenChange | null> {
  const { objectId, removalId, now } = input;
  if (!isId(removalId)) {
    throw new ValidationError([{ path: 'removalId', code: 'invalid' }]);
  }
  await lockSettings(tx);
  const { accountId, platform, timeZone } = await ourCampaign(tx, objectId);
  const [standing] = await tx.query<Omit<WrittenChange, 'outcome'>>(
    `select id, change_key as key, state from tenant.ads_changes
      where tenant_id = $1::uuid and account_id = $2::uuid and action->>'kind' = 'set_status'
        and action->>'objectId' = $3::text and action->>'status' = 'removed'
        and basis->>'kind' = 'runner'
        and (state in ('proposed', 'ready', 'waiting', 'sending', 'unknown')
             or state = 'applied' and reason->'figures'->>'cause' = $4::text)
      order by id desc limit 1`,
    [tx.tenantId, accountId, objectId, removalId],
  );
  if (standing !== undefined) return { ...standing, outcome: 'there' };
  const [gone] = await tx.query(
    `select 1 from tenant.ads_objects where tenant_id = $1::uuid and id = $2::uuid
        and status = 'removed' and unconfirmed_since is null`,
    [tx.tenantId, objectId],
  );
  if (gone !== undefined) return null;

  const action = { kind: 'set_status', objectId, planKey: null, status: 'removed' } as const;
  const day = localDayOf(now, timeZone);
  const basis = await runnerBasis(tx, { accountId, action, day, cause: removalId, now });
  if (basis === null) return null;
  const change: Change = {
    key: changeKey(accountId, basis, action),
    accountId,
    platform,
    action,
    basis,
    reason: { code: 'account_left', figures: { cause: removalId } },
  };
  const [written] = await writeChanges(tx, {
    changes: [change],
    state: 'ready',
    by: 'runner',
    now,
  });
  return written as WrittenChange;
}
