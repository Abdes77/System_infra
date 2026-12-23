// Leaving and restoring (track TIMPL1; docs/design/part-40-changes.md L9 and "One line each" of
// section 7, case 25): deleting a workspace deletes its offers and leaves the profiles, and
// restoring a workspace changes neither, so a restore never brings a withdrawn text back. Offers are
// made as a workspace's server makes them (`platform_api.intake_profile_offer` as `erp_client`),
// profiles through `staff.intakeProfiles.publish`. The profiles this file makes are removed by id.
import { newId } from '@erp/db/id';
import { createTestTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { deleteTenant } from '../../src/procedures/delete.ts';
import {
  advanceRun,
  loadRestoreRun,
  type RestoreRun,
  requestRun,
} from '../../src/restore/engine.ts';
import { RESTORE_OUTSIDE } from '../../src/restore/outside.ts';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';
import {
  type RestoreStaff,
  type RestoreTestTenant,
  restoreKit,
  restoreStaffOwner,
  seedRestoreTenant,
} from '../restore/support.ts';
import { onTenant } from '../restore/swap-support.ts';
import {
  asClient,
  asMigrator,
  bodyWith,
  letters,
  newSignature,
  OFFERS,
  offerRow,
  PROFILES,
  plantedWord,
  profilesWith,
  publishTestTemplate,
  rowsHolding,
  rowText,
  withdraw,
} from './support.ts';

const NAME = `Known system ${letters()}`;
const staff = staffApp();
const kit = restoreKit('admin-intake-leaving');
/** A case that runs whole restores (snapshot copies), under the load of `pnpm verify`. */
const RUN_CASE_MS = 120_000;
const HOOK_MS = 120_000;

let owner: StaffTestSession;
let restorer: RestoreStaff;
let template: string;
const tenantIds: string[] = [];
const profileIds: string[] = [];

/** The restore point of the `restoring:` cases: everything of the shelf is made after it. */
let before: Date;
let ra: RestoreTestTenant;
let rb: RestoreTestTenant;

beforeAll(async () => {
  await kit.cleanUp();
  [owner, restorer, template] = await Promise.all([
    signInStaff('owner'),
    restoreStaffOwner(),
    publishTestTemplate(),
  ]);
  [ra, rb] = await Promise.all([seedRestoreTenant('ia'), seedRestoreTenant('ib')]);
  tenantIds.push(ra.tenantId, rb.tenantId);
  const takenAt = new Date(Date.now() - 300_000);
  before = new Date(takenAt.getTime() + 30_000);
  await kit.capture(takenAt);
}, HOOK_MS);

afterAll(async () => {
  await asMigrator(`delete from ${OFFERS} where tenant_id = any($1::uuid[])`, [tenantIds]);
  await asMigrator(`delete from ${PROFILES} where id = any($1::uuid[])`, [profileIds]);
  await kit.cleanUp();
  expect(await kit.leftovers()).toEqual([]);
}, HOOK_MS);

// ---------- offering, publishing ----------

/** An offer with a word and a signature of its own, sent as the workspace's server sends it. */
async function offer(tenantId: string, signature = newSignature()) {
  const word = plantedWord();
  const body = bodyWith(word, signature, template);
  const id = newId();
  await asClient(
    `select platform_api.intake_profile_offer(
       $1::uuid, $2::uuid, $3::uuid, $4::text[], $5::jsonb, $6::text[])`,
    [tenantId, id, newId(), [signature], JSON.stringify(body), [word]],
  );
  return { id, word, signature, body };
}
type Offer = Awaited<ReturnType<typeof offer>>;

async function staffCall<T>(procedure: string, input: unknown): Promise<T> {
  const res = await staff.call(`staff.intakeProfiles.${procedure}`, input, owner.cookie);
  expect(res.status, `${procedure}: ${JSON.stringify(res.data)}`).toBe(200);
  return res.data as T;
}

/** Publishes an offer, or puts it behind `profileId`; gives the profile's id. */
async function publish(sent: Offer, profileId?: string): Promise<string> {
  const answer = await staffCall<{ profileId: string }>('publish', {
    offerId: sent.id,
    name: NAME,
    confirmHeaders: [sent.word],
    ...(profileId ? { profileId } : {}),
  });
  profileIds.push(answer.profileId);
  return answer.profileId;
}

const answeredBy = async (signature: string): Promise<string[]> =>
  (
    await asClient('select * from platform_api.intake_profiles_by_signature($1::text[])', [
      [signature],
    ])
  ).map((row) => String(row.id));

/** Every row of the offers of the tenants and of the profiles with the signatures, as text. */
async function shelfRows(tenants: string[], signatures: string[]): Promise<string[]> {
  const rows = await asMigrator(
    `select 'offer:' || x::text as r from ${OFFERS} x where x.tenant_id = any($1::uuid[])
     union all
     select 'profile:' || x::text from ${PROFILES} x where x.signatures && $2::text[]
     order by 1`,
    [tenants, signatures],
  );
  return rows.map((row) => String(row.r));
}

const offersOfTenant = async (tenantId: string): Promise<number> =>
  Number(
    (
      await asMigrator(`select count(*)::int as n from ${OFFERS} where tenant_id = $1::uuid`, [
        tenantId,
      ])
    )[0]?.n,
  );
const tenantGone = async (tenantId: string): Promise<boolean> =>
  (await asMigrator('select 1 from platform.tenants where id = $1::uuid', [tenantId])).length === 0;

async function workspace(): Promise<string> {
  const { tenantId } = await createTestTenant();
  tenantIds.push(tenantId);
  return tenantId;
}

/**
 * A with an open, a published, a rejected and a withdrawn offer; B with an open one and one behind
 * the profile of A's published offer, with a text of its own.
 */
async function shelf() {
  const [a, b] = await Promise.all([workspace(), workspace()]);
  const signature = newSignature();
  const open = await offer(a);
  const published = await offer(a, signature);
  const rejected = await offer(a);
  const withdrawn = await offer(a);
  const profileId = await publish(published);
  await staffCall('reject', { offerId: rejected.id, reason: 'duplicate' });
  await withdraw(a, withdrawn.id);
  const bOpen = await offer(b);
  const bBehind = await offer(b, signature);
  expect(await publish(bBehind, profileId)).toBe(profileId);
  expect(await offersOfTenant(a)).toBe(4);
  return { a, b, open, published, rejected, withdrawn, bOpen, bBehind, profileId, signature };
}

describe('leaving', () => {
  it('deleting: a workspace takes its offers with it and leaves those of another', async () => {
    const s = await shelf();
    expect(await rowsHolding(s.open.word)).toEqual([OFFERS]);
    expect(await rowsHolding(s.published.word)).toEqual([OFFERS, PROFILES]);
    const bRows = [await rowText(OFFERS, s.bOpen.id), await rowText(OFFERS, s.bBehind.id)];
    const profile = await rowText(PROFILES, s.profileId);
    expect(bRows).not.toContain(null);
    expect(profile).not.toBeNull();

    await deleteTenant(s.a);

    expect(await tenantGone(s.a)).toBe(true);
    expect(await offersOfTenant(s.a)).toBe(0);
    for (const gone of [s.open, s.rejected, s.withdrawn]) {
      expect(await rowsHolding(gone.word)).toEqual([]);
    }
    expect([await rowText(OFFERS, s.bOpen.id), await rowText(OFFERS, s.bBehind.id)]).toEqual(bRows);
    // The profile made from A's offer stays, with A's text, and is still answered.
    expect(await rowText(PROFILES, s.profileId)).toBe(profile);
    expect(await profilesWith([s.signature])).toMatchObject([
      { id: s.profileId, state: 'published', body: s.published.body },
    ]);
    expect(await rowsHolding(s.published.word)).toEqual([PROFILES]);
    expect(await answeredBy(s.signature)).toEqual([s.profileId]);
  });

  it('deleting: after it, the other workspace can still take the profile back', async () => {
    const s = await shelf();
    await deleteTenant(s.a);
    expect(await answeredBy(s.signature)).toEqual([s.profileId]);

    await withdraw(s.b, s.bBehind.id);

    expect(await offerRow(s.bBehind.id)).toMatchObject({ state: 'withdrawn', body: null });
    expect(await profilesWith([s.signature])).toMatchObject([
      { id: s.profileId, state: 'withdrawn', body: null },
    ]);
    expect(await answeredBy(s.signature)).toEqual([]);
    expect(await rowsHolding(s.published.word)).toEqual([]);
    expect(await rowsHolding(s.bBehind.word)).toEqual([]);
    // B's other offer stands.
    expect(await offerRow(s.bOpen.id)).toMatchObject({ state: 'offered', body: s.bOpen.body });
  });

  it('deleting: a workspace with no offer goes as before', async () => {
    const [none, other] = await Promise.all([workspace(), workspace()]);
    const theirs = await offer(other);
    const row = await rowText(OFFERS, theirs.id);
    expect(row).not.toBeNull();

    await expect(deleteTenant(none)).resolves.toMatchObject({ stripeSubscriptionIds: [] });

    expect(await tenantGone(none)).toBe(true);
    expect(await tenantGone(other)).toBe(false);
    expect(await rowText(OFFERS, theirs.id)).toBe(row);
  });
});

// ---------- restoring ----------

async function runToEnd(runId: string): Promise<RestoreRun> {
  const leaseOwner = newId();
  for (let i = 0; i < 20; i++) {
    const step = await advanceRun(runId, { leaseOwner, source: kit.source });
    if (step.done) return (await loadRestoreRun(runId)) as RestoreRun;
  }
  throw new Error('the restore run did not end');
}

/** A dry run of the tenant to the moment, run to its end. */
async function dryRun(tenant: RestoreTestTenant, at: Date): Promise<RestoreRun> {
  const { runId } = await requestRun(
    { tenantId: tenant.tenantId, at: at.toISOString(), reason: 'intake profiles restore' },
    restorer.actor(),
    { source: kit.source },
  );
  const run = await runToEnd(runId);
  expect([run.state, run.errorCode, run.dryRun]).toEqual(['done', null, true]);
  return run;
}

/**
 * A real restore of the tenant to the moment. A record written just before it shows that the
 * tenant was in fact put back: it is gone after the run.
 */
async function restore(tenant: RestoreTestTenant, at: Date): Promise<void> {
  const recordId = newId();
  await onTenant(tenant.tenantId, (q) =>
    q(
      `insert into tenant.records (tenant_id, id, type_id, data)
       values ($1::uuid, $2::uuid, $3::uuid, '{}'::jsonb)`,
      [tenant.tenantId, recordId, newId()],
    ),
  );
  const preview = await dryRun(tenant, at);
  const { runId } = await requestRun(
    {
      previewRunId: preview.id,
      confirmSubdomain: tenant.subdomain,
      confirmAccessChanges: true,
    },
    restorer.actor(),
    { source: kit.source },
  );
  const run = await runToEnd(runId);
  expect([run.state, run.errorCode, run.dryRun]).toEqual(['done', null, false]);
  expect(run.swappedAt).not.toBeNull();
  const left = await onTenant(tenant.tenantId, (q) =>
    q('select 1 from tenant.records where tenant_id = $1::uuid and id = $2::uuid', [
      tenant.tenantId,
      recordId,
    ]),
  );
  expect(left).toEqual([]);
}

/** The restore's declared treatment of the offers; the engine leaves a `keep` table as it is. */
const expectOffersKept = () =>
  expect(RESTORE_OUTSIDE['platform.intake_profile_offers']?.treatment).toBe('keep');

/** An open and a published offer of A, and of B, all made after the restore point `before`. */
async function offersAfterThePoint() {
  const open = await offer(ra.tenantId);
  const published = await offer(ra.tenantId);
  await publish(published);
  const bOpen = await offer(rb.tenantId);
  const bPublished = await offer(rb.tenantId);
  await publish(bPublished);
  const all = [open, published, bOpen, bPublished];
  const rows = () =>
    shelfRows(
      [ra.tenantId, rb.tenantId],
      all.map((o) => o.signature),
    );
  const then = await rows();
  for (const one of all) expect(then.join('\n')).toContain(one.word);
  return { rows, then };
}

describe('restoring a workspace leaves the shelf as it is', () => {
  it(
    'restoring: to a point before the offers were made changes no offer and no profile',
    async () => {
      expectOffersKept();
      const { rows, then } = await offersAfterThePoint();
      await restore(ra, before);
      expect(await rows()).toEqual(then);
    },
    RUN_CASE_MS,
  );

  it(
    'restoring: a dry run changes no offer and no profile',
    async () => {
      expectOffersKept();
      const { rows, then } = await offersAfterThePoint();
      await dryRun(ra, before);
      expect(await rows()).toEqual(then);
    },
    RUN_CASE_MS,
  );

  it(
    'case 25: a restore to a point where the offer stood does not bring the withdrawn text back',
    async () => {
      expectOffersKept();
      const made = await offer(ra.tenantId);
      const profileId = await publish(made);
      expect(await rowsHolding(made.word)).toEqual([OFFERS, PROFILES]);
      // The restore point: the offer is published when it is taken.
      const takenAt = new Date(Date.now() - 150_000);
      await kit.capture(takenAt);
      await withdraw(ra.tenantId, made.id);
      expect(await rowsHolding(made.word)).toEqual([]);

      await restore(ra, new Date(takenAt.getTime() + 30_000));

      expect(await offerRow(made.id)).toMatchObject({
        state: 'withdrawn',
        body: null,
        unfamiliar: [],
      });
      expect(await profilesWith([made.signature])).toMatchObject([
        { id: profileId, state: 'withdrawn', body: null },
      ]);
      expect(await rowsHolding(made.word)).toEqual([]);
      expect(await answeredBy(made.signature)).toEqual([]);
    },
    RUN_CASE_MS,
  );
});
