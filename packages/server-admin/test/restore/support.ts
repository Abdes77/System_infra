// Shared helpers of the tenant restore tests (docs/design/part-38.md; TRST1S05a, used by TRST1S05b
// to TRST1S11a). Each test file passes its own caller tag, so its captures and run copies never
// mix with those of a file running beside it:
// - `seedRestoreTenant`: a tenant made with `seedTenant` (organization and an owner user, so the
//   `no_owner_after` guard of TRST1S07 passes for it), its `platform.tenants.created_at` set back
//   by 10 minutes as the migrator, so a restore point a few minutes ago is not before it;
// - `restoreStaffOwner`: a staff user of the role `owner` and the actor of its requests;
// - `restoreKit(tag, env?)`: one fake capture (`captureFakeSnapshot`, taken at a moment before the
//   restore point the test uses), the fake source of the tag for the engine, and the clean-up of
//   the tag's captures and copies (`cleanUp`, and `leftovers` to check it); all of them over the
//   databases of `env` (a scratch layout's, TS10AS13), the process environment's when absent;
// - `dropRunCopies(tag)` (also `kit.dropRunCopies()`): drops the tag's run copies only, never its
//   captures, for an `afterEach` that must leave the next case no copy of a failed or timed-out
//   one (TRST1S10b).
import { closeSnapshot } from '@erp/db';
import { newId } from '@erp/db/id';
import { dropFakeDatabases, listFakeCaptures, listFakeRunCopies } from '@erp/db/snapshot-fake';
import { withConn } from '@erp/db/testing';
import { type SeededTenant, seedTenant } from '@erp/server/testing';
import { captureFakeSnapshot } from '../../../../tools/tenant-restore/capture.ts';
import type { RestoreActor } from '../../src/restore/engine.ts';
import { fakeSource as fakeSourceOf } from '../../src/restore/fake.ts';
import type { RestoreSource } from '../../src/restore/source.ts';
import { createStaffUser } from '../../src/testing.ts';

/** The plan of the restore tests' tenants. */
export const RESTORE_TEST_PLAN = 'restore-test';
/** How far `seedRestoreTenant` sets a tenant's `created_at` back. */
export const BACKDATE_MS = 10 * 60_000;
/** A moment far enough ahead that every capture and copy of a tag is older. */
const FAR_AHEAD = () => new Date(Date.now() + 86_400_000);

export interface RestoreTestTenant extends SeededTenant {
  /** The owner's email address and user id. */
  ownerEmail: string;
  ownerId: string;
}

/** Sets the tenant's `created_at` back by `ms` (as the migrator: no role of the app may). */
export async function backdateTenant(tenantId: string, ms = BACKDATE_MS): Promise<void> {
  await withConn('migrator', 'platform', (conn) =>
    conn.query(
      `update platform.tenants set created_at = now() - make_interval(secs => $2::float8 / 1000)
        where id = $1::uuid`,
      [tenantId, ms],
    ),
  );
}

/**
 * A tenant with its organization and an owner, created 10 minutes ago as far as a restore sees. With
 * `placement: 'shared'` no type of it has moved, whatever the run (`pnpm test:moved`).
 */
export async function seedRestoreTenant(
  label = 't',
  placement?: 'shared',
): Promise<RestoreTestTenant> {
  const subdomain = `rst${label}${newId().replaceAll('-', '').slice(-10)}`;
  const ownerEmail = `owner.${subdomain}@restore.test`;
  const tenant = await seedTenant({
    ...{ subdomain, plan: RESTORE_TEST_PLAN, users: [ownerEmail] },
    ...(placement ? { placement } : {}),
  });
  await backdateTenant(tenant.tenantId);
  return { ...tenant, ownerEmail, ownerId: tenant.users[ownerEmail] as string };
}

export interface RestoreStaff {
  staffId: string;
  email: string;
  /** The actor of one request (a new request id each call). */
  actor(via?: RestoreActor['via']): RestoreActor;
}

/** A staff user of the role `owner` (no sign-in needed: the engine takes the actor). */
export async function restoreStaffOwner(): Promise<RestoreStaff> {
  const user = await createStaffUser('owner', { enrolled: false });
  return {
    staffId: user.staffId,
    email: user.email,
    actor: (via = 'api') => ({ staffId: user.staffId, requestId: newId(), via }),
  };
}

/** The environment whose databases a kit captures; the process environment when absent. */
export type RestoreKitEnv = Record<string, string | undefined>;

/** The fake source of a tag, for the engine (`opts.source`). */
export function fakeSource(opts: { tag: string; env?: RestoreKitEnv }): RestoreSource {
  return fakeSourceOf({ tag: opts.tag, env: opts.env });
}

/**
 * Drops every run copy of `tag` (its pools closed first), never a capture and never a database of
 * another tag; answers how many were dropped.
 */
export async function dropRunCopies(tag: string, env?: RestoreKitEnv): Promise<number> {
  const names = (await listFakeRunCopies({ tag, env })).map((c) => c.name);
  for (const database of names) await closeSnapshot({ database });
  return dropFakeDatabases(names, { tag, env });
}

export interface RestoreKit {
  tag: string;
  source: RestoreSource;
  /**
   * Captures every database of the environment, named for `takenAt`; answers the captures.
   * `keepSchemas`: per-test schemas of this file the capture must hold (others are left out).
   */
  capture(takenAt: Date, keepSchemas?: readonly string[]): Promise<string[]>;
  /** Drops every capture and run copy of the tag. */
  cleanUp(): Promise<void>;
  /** The names of the tag's captures and run copies that are left. */
  leftovers(): Promise<string[]>;
  /** Drops the tag's run copies only (`dropRunCopies`); its captures stay. */
  dropRunCopies(): Promise<number>;
}

/**
 * The helpers of one test file's tag, over the databases of `env` (the process environment when
 * absent).
 */
export function restoreKit(tag: string, env?: RestoreKitEnv): RestoreKit {
  const source = fakeSource({ tag, env });
  return {
    tag,
    source,
    capture: async (takenAt, keepSchemas) => {
      // `pg_dump` fails when a table it listed is dropped before it locks it, and test files
      // running beside this one drop their scratch tables at any time. A failed capture drops
      // what it made, so it is simply taken again (at most three times).
      for (let attempt = 1; ; attempt++) {
        try {
          return await captureFakeSnapshot({ tag, takenAt, env, keepSchemas });
        } catch (error) {
          if (attempt >= 3) throw error;
          await new Promise((resolve) => setTimeout(resolve, 250 * attempt));
        }
      }
    },
    cleanUp: async () => {
      await source.sweep(FAR_AHEAD());
    },
    leftovers: async () => [
      ...(await listFakeCaptures({ tag, env })).map((c) => c.name),
      ...(await listFakeRunCopies({ tag, env })).map((c) => c.name),
    ],
    dropRunCopies: () => dropRunCopies(tag, env),
  };
}
