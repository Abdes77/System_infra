// Helpers of the shell's tests: `me.shell` of a member, the real request context behind it, and
// entries a test makes.
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { createRoleCache } from '@erp/permissions/server';
import { expect } from 'vitest';
import { type TenantContext, tenantContext } from '../../src/middleware/context.ts';
import { impl, procedures } from '../../src/procedures/index.ts';
import { buildMe } from '../../src/procedures/me.ts';
import type { ShellEntry } from '../../src/shell/registry.ts';
import { testApp } from '../../src/testing.ts';

const DAY = 86_400_000;

export interface Answered {
  key: string;
  labelKey: string;
  to: string;
  icon?: string;
  group?: string;
  locked?: string;
  pageId?: string;
}
export interface Shell {
  user: Answered[];
  settings: Answered[];
  menu: Answered[];
  numbers: { key: string; pageId?: string; count: number; textKey: string }[];
  ask: boolean;
}
export interface Me {
  locked: boolean;
  inbox?: { unread: number };
  approvals?: { open: number };
  shell?: Shell;
}

/** An app that reads the features, the billing state and the roles as they are now. */
export const freshApp = (router?: typeof procedures) =>
  testApp({
    roles: createRoleCache({ ttlMs: 0 }),
    now: () => 0,
    ...(router ? { router } : {}),
  });

type Session = { cookie: string };

export async function meOf(session: Session, host: string, app = freshApp()): Promise<Me> {
  const res = await app.as(session, host).call('me.get');
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data as Me;
}

/** `me.shell` of a member; the test fails when it is absent. */
export async function shellAnswer(
  session: Session,
  host: string,
  app = freshApp(),
): Promise<Shell> {
  const { shell } = await meOf(session, host, app);
  if (!shell) throw new Error('me.get answered no shell');
  return shell;
}

/** The context the request path gives `me.get` for this session. */
export async function contextOf(session: Session, host: string): Promise<TenantContext> {
  let seen: TenantContext | undefined;
  const get = impl.me.get.handler(({ context }) => {
    seen = tenantContext(context);
    return buildMe(seen);
  });
  await meOf(session, host, freshApp({ ...procedures, me: { ...procedures.me, get } }));
  if (!seen) throw new Error('the handler was not called');
  return seen;
}

/** An entry of the menu that every member has, changed by `over`. */
export const entry = (key: string, over: Partial<ShellEntry> = {}): ShellEntry => ({
  key,
  place: 'menu',
  labelKey: `test:${key}`,
  opens: { route: `/${key}` },
  feature: 'core',
  order: 10,
  ...over,
});

export const keysOf = (list: readonly { key: string }[]): string =>
  list.map((e) => e.key).join(' ');

/** What `shell.module` answers: a locked module, or an error with its code. */
export async function moduleOf(
  session: Session,
  host: string,
  key: string,
  app = freshApp(),
): Promise<{ status: number; data: unknown }> {
  const { status, data } = await app.as(session, host).call('shell.module', { key });
  return { status, data };
}

/** The state of a workspace the locks depend on; a test names what differs from "nothing special". */
export interface TenantState {
  planKey: string;
  billingUserId?: string | null;
  /** Days since the payment is overdue: 2 is `past_due`, 15 `restricted`, 31 `shut`. */
  overdueDays?: number | null;
  /** On a free trial that leaves these features out; null: no trial. */
  trialOff?: readonly string[] | null;
  /** The offer of `trialOff` has no end: the workspace is `active` on it. */
  noEnd?: boolean;
}

/** Puts a workspace into a state, as staff and the billing jobs would. */
export async function putInState(tenantId: string, state: TenantState): Promise<void> {
  const {
    planKey,
    billingUserId = null,
    overdueDays = null,
    trialOff = null,
    noEnd = false,
  } = state;
  await withConn('migrator', 'platform', async (c) => {
    await c.query('update platform.tenants set plan_key = $2 where id = $1::uuid', [
      tenantId,
      planKey,
    ]);
    const offerId = trialOff ? newId() : null;
    if (offerId) {
      await c.query(
        `insert into platform.trial_offers
           (id, scope, code, plan_key, days, card_required, created_by, features_off)
         values ($1::uuid, 'campaign', $2, $3, $6::int, false, $4::uuid, $5::text[])`,
        [offerId, `trial-${offerId.slice(-12)}`, planKey, newId(), trialOff, noEnd ? null : 14],
      );
    }
    const past = overdueDays === null ? null : new Date(Date.now() - overdueDays * DAY);
    await c.query(
      `insert into platform.tenant_billing
         (tenant_id, billing_user_id, past_due_since, trial_ends_at, trial_offer_id, updated_at)
       values ($1::uuid, $2::uuid, $3, $4, $5::uuid, now())
       on conflict (tenant_id) do update
         set billing_user_id = excluded.billing_user_id, past_due_since = excluded.past_due_since,
             trial_ends_at = excluded.trial_ends_at, trial_offer_id = excluded.trial_offer_id,
             updated_at = now()`,
      [
        tenantId,
        billingUserId,
        past,
        offerId && !noEnd ? new Date(Date.now() + 7 * DAY) : null,
        offerId,
      ],
    );
  });
}

/** Sets `shell.modules.locked` for a plan as staff do, in the plan's preset; null removes it. */
export async function presetLocked(planKey: string, value: 'show' | 'hide' | null): Promise<void> {
  await withConn('migrator', 'platform', async (c) => {
    await c.query(
      `delete from platform.module_setting_presets
        where preset = $1 and module = 'shell' and key = 'modules.locked'`,
      [`plan:${planKey}`],
    );
    if (value === null) return;
    await c.query(
      `insert into platform.module_setting_presets (preset, module, key, value)
       values ($1, 'shell', 'modules.locked', $2::jsonb)`,
      [`plan:${planKey}`, JSON.stringify(value)],
    );
  });
}
