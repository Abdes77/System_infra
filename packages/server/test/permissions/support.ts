// Helpers of the builder permission tests: the CRM workspace of the procedure tests with one
// published tenant role per grant set (none, and each of the seven keys alone), and the `mover`
// member, whose role a test sets to one of them.
import type { Pin } from '@erp/config';
import { getDraft } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { GRANT_KEYS, type GrantKey } from '@erp/permissions';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { testApp } from '../../src/testing.ts';
import { answer, crmWorkspace, type Member, type Workspace } from '../procedures/support.ts';

/** `none`: a role without any grant; else the one key the role holds. */
export type GrantSet = 'none' | GrantKey;
export const GRANT_SETS: readonly GrantSet[] = ['none', ...GRANT_KEYS];

export interface View {
  open: boolean;
  baseVersion: number;
  rev: number;
  doc: { objects: { id: string; kind: string; key: string; removed?: true; body?: unknown }[] };
}

export interface GrantWorkspace {
  ws: Workspace;
  /**
   * The client app; role assignments are read again on every request (no role cache). The
   * tenant's state (features, limits) is read once and kept for the app's life: its cache clock
   * stands still, so a test reads the same state however slowly it runs (an override made later
   * needs a new app).
   */
  app: ReturnType<typeof testApp>;
  /** The published tenant role of each grant set. */
  roleOf: Record<GrantSet, string>;
  /** Calls a procedure as a member, with extra request headers. */
  call: (
    m: Member,
    procedure: string,
    input?: unknown,
    headers?: Record<string, string>,
  ) => Promise<{ status: number; data: unknown }>;
  /** The draft as the store holds it (the `draft` of `builder.draftGet`, without `limits`). */
  draft: () => Promise<View>;
  /** Discards the open draft as the admin, if one is open. */
  discard: () => Promise<void>;
  /** Gives the `mover` member exactly the role of a grant set. */
  hold: (set: GrantSet) => Promise<void>;
}

const actor = { userId: null, staffId: null, requestId: 'server-permissions-seed' };

/** The draft operation that adds a page with one text block: what shows that a preview is drawn. */
export const pageOp = (id: string, key: string) => ({
  op: 'add',
  object: {
    id,
    kind: 'page',
    key,
    body: {
      title: { en: key },
      params: [],
      vars: [],
      root: { id: newId(), type: 'text', v: 1, settings: { text: { en: key } } },
    },
  },
});

/** The ids of the pages `config.resolved` gives a member with these headers. */
export async function pageIdsOf(
  g: Pick<GrantWorkspace, 'call'>,
  m: Member,
  headers: Record<string, string> = {},
): Promise<string[]> {
  const res = await g.call(m, 'config.resolved', undefined, headers);
  if (res.status !== 200) throw new Error(`config.resolved answered ${res.status}`);
  return (res.data as { config: { pages: { id: string }[] } }).config.pages.map((x) => x.id);
}

/** Sets features of a tenant by override; an app made afterwards reads them. */
export async function overrideFeatures(
  tenantId: string,
  features: Record<string, boolean>,
): Promise<void> {
  const patch = JSON.stringify(features);
  await withConn('migrator', 'platform', async (c) => {
    for (const key of Object.keys(features)) {
      await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
        key,
      ]);
    }
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1, $2::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || $2::jsonb`,
      [tenantId, patch],
    );
  });
}

/**
 * The CRM workspace with the roles of `GRANT_SETS` published (by the admin, through the API).
 * `features`: overrides set before the app is made (a feature added later starts off). `on`: the
 * template it starts on, when not the CRM's.
 */
export async function grantWorkspace(
  options: { features?: Record<string, boolean>; on?: Pin } = {},
): Promise<GrantWorkspace> {
  const ws = await crmWorkspace(undefined, undefined, options.on);
  if (options.features) await overrideFeatures(ws.tenantId, options.features);
  // The tenant-state cache's clock stands still: without it the state is read again 30 s after
  // the first request, and what a test changed meanwhile (a limit override) would reach the
  // later cases of a slow run only.
  const app = testApp({ roles: createRoleCache({ ttlMs: 0 }), now: () => 0 });
  const call: GrantWorkspace['call'] = async (m, procedure, input, headers = {}) => {
    const res = await app.fetch(
      new Request(`https://${ws.host}/api/rpc/${procedure.split('.').join('/')}`, {
        method: 'POST',
        headers: {
          origin: `https://${ws.host}`,
          cookie: m.session.cookie,
          'content-type': 'application/json',
          ...headers,
        },
        body: JSON.stringify({ json: input }),
      }),
    );
    const text = await res.text();
    return { status: res.status, data: text ? (JSON.parse(text) as { json?: unknown }).json : {} };
  };
  const admin = ws.members.admin;
  // Read from the store: what `builder.draftGet` answers as `draft` without its `limits`. The
  // procedure loads and parses every template layer for its `layers` as well, which the helper
  // does not use and which cost most of a builder test's time.
  const draft = async () => {
    const view = await getDraft(ws.db);
    if (!view) throw new Error('the workspace has no configuration');
    return view as unknown as View;
  };
  const discard = async () => {
    const d = await draft();
    if (!d.open) return;
    const res = await call(admin, 'builder.draftDiscard', { expectedRev: d.rev });
    if (res.status !== 200) throw new Error(`discard answered ${res.status}`);
  };

  const roleOf = Object.fromEntries(GRANT_SETS.map((s) => [s, newId()])) as Record<
    GrantSet,
    string
  >;
  const ops = GRANT_SETS.map((set, i) => ({
    op: 'add',
    object: {
      id: roleOf[set],
      kind: 'role',
      key: `x_grant_${i}`,
      body: {
        name: { en: `Grant ${set}` },
        grants: set === 'none' ? {} : { [set]: true },
        rules: {},
      },
    },
  }));
  const before = await draft();
  const applied = await answer<View>(
    call(admin, 'builder.draftApply', { expectedRev: before.rev, ops }),
  );
  if (applied.status !== 200) throw new Error(`adding the roles answered ${applied.status}`);
  const published = await call(admin, 'builder.publish', {
    baseVersion: applied.data.baseVersion,
    expectedRev: applied.data.rev,
  });
  if (published.status !== 200)
    throw new Error(`publishing the roles answered ${published.status}`);

  const hold = async (set: GrantSet) => {
    await setUserRoles(ws.db, actor, ws.mover.userId, [roleOf[set]]);
  };
  return { ws, app, roleOf, call, draft, discard, hold };
}
