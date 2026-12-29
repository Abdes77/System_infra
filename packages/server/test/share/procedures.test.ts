// `screens.sharedList` and `screens.sharedRevoke` (step TAS5S05) through the API, as signed-in
// members of a CRM workspace: whose shares a member sees, what they are told of each and of each
// address, and taking one back. The mails themselves are a later step's: the states a sending job
// leaves are written into the rows here.
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createSupportSession } from '../../src/auth/index.ts';
import { PREVIEW_HEADER } from '../../src/context.ts';
import { LOCK_EXEMPT_FEATURES } from '../../src/middleware/allowance.ts';
import { createShare, type NewShare, type RecipientState } from '../../src/share/store.ts';
import { testApp } from '../../src/testing.ts';
import { redeemedSupportHandoff } from '../notifications/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { inTenant } from '../print/support.ts';
import { crmWorkspace, type Member, type Workspace } from '../procedures/support.ts';
import {
  auditOf,
  eventsOf,
  newCopy,
  newShare,
  personActor,
  setRecipientStates,
  sharesOf,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

interface Item {
  id: string;
  kind: string;
  title: string;
  path: string | null;
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
  state: string;
  recipients: { address: string; state: string }[];
}
interface Page {
  items: Item[];
  nextCursor: string | null;
}

let ws: Workspace;
let other: Workspace;
/** A workspace without `assistant.share`. */
let off: Workspace;
/** A workspace whose payment two tests make overdue. */
let unpaid: Workspace;
let app: ReturnType<typeof testApp>;
beforeAll(async () => {
  [ws, other, off, unpaid] = [
    await crmWorkspace(),
    await crmWorkspace(),
    await crmWorkspace(),
    await crmWorkspace(),
  ];
  for (const w of [ws, other]) await overrideFeatures(w.tenantId, { 'assistant.share': true });
  const sharing = { 'assistant.share': true, 'assistant.screens': true };
  await overrideFeatures(unpaid.tenantId, sharing);
  app = testApp();
}, 180_000);

interface Session {
  session: { cookie: string };
}
const call = async (
  w: Workspace,
  as: Session,
  path: string,
  input?: unknown,
  headers: Record<string, string> = {},
): Promise<{ status: number; data: unknown }> => {
  const res = await app.fetch(
    new Request(`https://${w.host}/api/rpc/${path.replace('.', '/')}`, {
      method: 'POST',
      headers: {
        origin: `https://${w.host}`,
        cookie: as.session.cookie,
        'content-type': 'application/json',
        ...headers,
      },
      body: JSON.stringify({ json: input }),
    }),
  );
  return { status: res.status, data: ((await res.json()) as { json: unknown }).json };
};
const list = async (m: Member, input?: unknown, w = ws): Promise<Page> => {
  const res = await call(w, m, 'screens.sharedList', input);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data as Page;
};
const revoke = (m: Member, id: string, w = ws) => call(w, m, 'screens.sharedRevoke', { id });
const share = async (m: Member, over: Partial<NewShare> = {}, now?: Date, w = ws) =>
  (await createShare(w.db, personActor(m.userId), newShare(over), now ? { now } : {})).id;
const itemOf = async (m: Member, id: string): Promise<Item> => {
  const found = (await list(m, { limit: 50 })).items.find((i) => i.id === id);
  if (!found) throw new Error('the share is not in the list');
  return found;
};
/** Sets columns of a share, as a later job would. */
const setShare = (id: string, set: string) =>
  inTenant(
    ws.tenantId,
    `update tenant.shared_screens set ${set} where tenant_id = $1::uuid and id = $2::uuid`,
    [ws.tenantId, id],
  );
const revokedAtOf = async (m: Member, id: string, w = ws) =>
  (await sharesOf(w.tenantId, m.userId)).find((r) => r.id === id)?.revoked_at;
const removeSharesOf = (m: Member) =>
  inTenant(
    ws.tenantId,
    'delete from tenant.shared_screens where tenant_id = $1::uuid and owner_id = $2::uuid',
    [ws.tenantId, m.userId],
  );
const supportOf = async (m: Member): Promise<Session> => {
  const handoff = await redeemedSupportHandoff(m.userId, ws.tenantId);
  const support = await createSupportSession(m.userId, ws.tenantId, handoff.id, handoff.staffId);
  return { session: { cookie: support.setCookie.split(';')[0] as string } };
};
const refused = (res: { status: number; data: unknown }, status: number, code: string) => {
  expect(res.status, JSON.stringify(res.data)).toBe(status);
  expect(res.data).toMatchObject({ code });
};
const mails = (n: number) => Array.from({ length: n }, (_, i) => `person-${i + 1}@mail.test`);

describe('screens.sharedList', () => {
  it('gives the own shares only, newest first', async () => {
    const { sales, viewer } = ws.members;
    const older = await share(sales, { title: 'Older' }, new Date(Date.now() - 60_000));
    const newer = await share(sales, { title: 'Newer' });
    const theirs = await share(viewer, { title: 'A colleague' });
    const elsewhere = await share(other.members.sales, { title: 'Elsewhere' }, undefined, other);
    expect((await list(sales)).items.map((i) => i.id)).toEqual([newer, older]);
    expect((await list(viewer)).items.map((i) => i.id)).toEqual([theirs]);
    expect((await list(ws.members.limited)).items).toEqual([]);
    expect((await list(other.members.sales, undefined, other)).items.map((i) => i.id)).toEqual([
      elsewhere,
    ]);
  });

  it('answers a link with its path and a copy without one, and no key beyond these', async () => {
    const m = ws.members.sales;
    const now = new Date();
    const link = await share(m, { title: 'A link', note: 'The secret note' }, now);
    const copy = await share(m, newCopy({ title: 'A copy' }), now);
    await inTenant(
      ws.tenantId,
      `update tenant.shared_screens
          set code = 'some_code', state = 'done', sent_at = now(),
              recipients = jsonb_build_array(recipients->0 || $3::jsonb)
        where tenant_id = $1::uuid and id = $2::uuid`,
      [
        ws.tenantId,
        copy,
        JSON.stringify({ state: 'suppressed', audience: 'external', messageId: newId(), tries: 2 }),
      ],
    );
    const day = 24 * 60 * 60 * 1000;
    // `toEqual` on the whole answer: a further key of an item or a recipient fails here.
    expect(await itemOf(m, link)).toEqual({
      id: link,
      kind: 'link',
      title: 'A link',
      path: `/shared/${link}`,
      createdAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + 90 * day).toISOString(),
      revokedAt: null,
      state: 'open',
      recipients: [],
    });
    expect(await itemOf(m, copy)).toEqual({
      id: copy,
      kind: 'copy',
      title: 'A copy',
      path: null,
      createdAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + 30 * day).toISOString(),
      revokedAt: null,
      state: 'not_sent',
      recipients: [{ address: 'one@mail.test', state: 'not_sent' }],
    });
    const page = await call(ws, m, 'screens.sharedList');
    expect(Object.keys(page.data as Page).sort()).toEqual(['items', 'nextCursor']);
    for (const hidden of ['secret note', 'some_code', 'suppressed', 'external', 'messageId']) {
      expect(JSON.stringify(page.data)).not.toContain(hidden);
    }
  });

  it('pages 5 shares of one moment by 2, each once', async () => {
    const m = ws.members.limited;
    const now = new Date();
    const ids = [];
    for (let i = 0; i < 5; i += 1) ids.push(await share(m, {}, now));
    const seen: string[][] = [];
    let cursor: string | undefined;
    do {
      const page = await list(m, { limit: 2, ...(cursor ? { cursor } : {}) });
      seen.push(page.items.map((i) => i.id));
      cursor = page.nextCursor ?? undefined;
    } while (cursor && seen.length < 10);
    expect(seen.map((p) => p.length)).toEqual([2, 2, 1]);
    expect(seen.flat()).toEqual([...ids].sort());
  });

  it('gives 20 without a limit and takes 1 to 50', async () => {
    const m = ws.mover;
    for (let i = 0; i < 21; i += 1) await share(m);
    const first = await list(m);
    expect(first.items).toHaveLength(20);
    const rest = await list(m, { cursor: first.nextCursor });
    expect(rest.items).toHaveLength(1);
    expect(rest.nextCursor).toBeNull();
    expect((await list(m, { limit: 50 })).items).toHaveLength(21);
    for (const limit of [0, 51, 1.5]) {
      expect((await call(ws, m, 'screens.sharedList', { limit })).status, String(limit)).toBe(400);
    }
    await removeSharesOf(m);
  });

  it('refuses a cursor from anywhere else', async () => {
    for (const cursor of ['x', 'null', '!', Buffer.from('["2026",1]').toString('base64url')]) {
      const res = await call(ws, ws.members.sales, 'screens.sharedList', { cursor });
      expect(res.data, cursor).toMatchObject({
        code: 'VALIDATION',
        data: { issues: [{ path: 'cursor', code: 'invalid_cursor' }] },
      });
    }
  });

  it('gives the eleven states of a recipient as four words and no reason', async () => {
    const m = ws.members.sales;
    const words: Record<RecipientState, string> = {
      queued: 'waiting',
      sending: 'waiting',
      sent: 'sent',
      held: 'not_sent',
      limited: 'not_sent',
      suppressed: 'not_sent',
      paused: 'not_sent',
      invalid: 'not_sent',
      failed: 'not_sent',
      cancelled: 'not_sent',
      unconfirmed: 'unconfirmed',
    };
    const states = Object.keys(words) as RecipientState[];
    expect(states).toHaveLength(11);
    for (let from = 0; from < states.length; from += 5) {
      const some = states.slice(from, from + 5);
      const id = await share(m, { addresses: mails(some.length) });
      await setRecipientStates(ws.tenantId, id, some);
      expect((await itemOf(m, id)).recipients).toEqual(
        some.map((state, i) => ({ address: `person-${i + 1}@mail.test`, state: words[state] })),
      );
    }
  });

  it('names each state of a share', async () => {
    const m = ws.members.sales;
    const stateWith = async (states: RecipientState[], set: string) => {
      const id = await share(m, { addresses: mails(states.length) });
      await setRecipientStates(ws.tenantId, id, states);
      await setShare(id, set);
      return (await itemOf(m, id)).state;
    };
    const past = `expires_at = now() - interval '1 second'`;
    expect((await itemOf(m, await share(m))).state).toBe('open');
    expect(await stateWith(['sent', 'queued'], `state = 'queued'`)).toBe('sending');
    expect(await stateWith(['sent', 'sent'], `state = 'done'`)).toBe('sent');
    expect(await stateWith(['sent', 'held'], `state = 'done'`)).toBe('partly_sent');
    expect(await stateWith(['sent', 'unconfirmed'], `state = 'done'`)).toBe('partly_sent');
    expect(await stateWith(['held', 'failed'], `state = 'done'`)).toBe('not_sent');
    expect(await stateWith(['unconfirmed'], `state = 'done'`)).toBe('not_sent');
    expect(await stateWith(['cancelled'], `state = 'failed', code = 'no_host'`)).toBe('not_sent');
    expect(await stateWith(['sent', 'cancelled'], `state = 'failed'`)).toBe('partly_sent');
    expect(await stateWith(['cancelled'], `state = 'rights_changed'`)).toBe('rights_changed');
    expect(await stateWith(['sent'], `state = 'done', ${past}`)).toBe('expired');
    // Taken back goes before expired.
    expect(await stateWith(['sent'], `state = 'done', revoked_at = now(), ${past}`)).toBe(
      'taken_back',
    );
  });

  it('claims nothing about mails once the addresses are gone: the link is open', async () => {
    const m = ws.members.sales;
    const id = await share(m, { addresses: mails(2) });
    await setShare(id, `state = 'done', sent_at = now(), recipients = '[]'::jsonb`);
    expect(await itemOf(m, id)).toMatchObject({ state: 'open', recipients: [] });
  });

  it('gives the catalog title for a share without a typed one', async () => {
    const m = ws.members.sales;
    const ids = [await share(m, { title: null }), await share(m, { title: ' ', lang: 'ar-XB' })];
    for (const id of ids) expect((await itemOf(m, id)).title).toBe('Shared screen');
  });

  it('is NOT_FOUND without the feature and FORBIDDEN to a support session', async () => {
    refused(await call(off, off.members.admin, 'screens.sharedList'), 404, 'NOT_FOUND');
    const support = await supportOf(ws.members.sales);
    refused(await call(ws, support, 'screens.sharedList'), 403, 'FORBIDDEN');
  });
});

describe('screens.sharedRevoke', () => {
  it('takes an own share back; the list says so', async () => {
    const m = ws.members.sales;
    const id = await share(m);
    const res = await revoke(m, id);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toEqual({ id, revokedAt: expect.any(String), alreadySent: 0 });
    const { revokedAt } = res.data as { revokedAt: string };
    expect((await revokedAtOf(m, id))?.toISOString()).toBe(revokedAt);
    expect(await itemOf(m, id)).toMatchObject({ state: 'taken_back', revokedAt });
    const audit = (await auditOf(ws.tenantId, id)).filter(
      (a) => a.action === 'screen.share_revoke',
    );
    expect(audit).toMatchObject([{ actor: m.userId, detail: { shareId: id, alreadySent: 0 } }]);
  });

  it('answers the first time when asked twice, and writes once', async () => {
    const m = ws.members.sales;
    const id = await share(m);
    const first = await revoke(m, id);
    const again = await revoke(m, id);
    expect(again.status).toBe(200);
    expect(again.data).toEqual(first.data);
    const topics = (await eventsOf(ws.tenantId, id)).map((e) => e.topic);
    expect(topics.filter((t) => t === 'screen.share_revoke')).toHaveLength(1);
  });

  it('counts the mails that went out and stops the rest', async () => {
    const m = ws.members.sales;
    const id = await share(m, { addresses: mails(4) });
    await setRecipientStates(ws.tenantId, id, ['sent', 'sending', 'queued', 'held']);
    const res = await revoke(m, id);
    expect(res.data).toEqual({ id, revokedAt: expect.any(String), alreadySent: 2 });
    const [row] = (await sharesOf(ws.tenantId, m.userId)).filter((r) => r.id === id);
    expect(row?.recipients.map((r) => r.state)).toEqual(['sent', 'sending', 'cancelled', 'held']);
    expect((await itemOf(m, id)).recipients.map((r) => r.state)).toEqual([
      'sent',
      'waiting',
      'not_sent',
      'not_sent',
    ]);
  });

  it("answers NOT_FOUND for a colleague's, another tenant's and an unknown id alike", async () => {
    const theirs = await share(ws.members.viewer);
    const elsewhere = await share(other.members.admin, {}, undefined, other);
    const answers = [];
    // The admin of the workspace holds every grant and is still not the owner.
    for (const id of [theirs, elsewhere, newId(), 'no id', '']) {
      const res = await revoke(ws.members.admin, id);
      refused(res, 404, 'NOT_FOUND');
      answers.push(JSON.stringify(res.data));
    }
    expect(new Set(answers).size).toBe(1);
    expect(await revokedAtOf(ws.members.viewer, theirs)).toBeNull();
    expect(await revokedAtOf(other.members.admin, elsewhere, other)).toBeNull();
  });

  it('takes back an expired share', async () => {
    const m = ws.members.sales;
    const id = await share(m, {}, new Date(Date.now() - 91 * 24 * 60 * 60 * 1000));
    expect((await itemOf(m, id)).state).toBe('expired');
    expect((await revoke(m, id)).status).toBe(200);
    expect((await itemOf(m, id)).state).toBe('taken_back');
  });

  it("takes a share back without the feature too, and never a colleague's", async () => {
    const m = off.members.sales;
    const id = await share(m, {}, undefined, off);
    refused(await call(off, m, 'screens.sharedGet', { id }), 404, 'NOT_FOUND');
    refused(await revoke(off.members.admin, id, off), 404, 'NOT_FOUND');
    expect(await revokedAtOf(m, id, off)).toBeNull();
    const res = await revoke(m, id, off);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(await revokedAtOf(m, id, off)).not.toBeNull();
  });

  /** Makes the payment of `unpaid` overdue since so many days, which gives the stage. */
  const overdue = async (days: number, stage: string) => {
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.tenant_billing (tenant_id, past_due_since, updated_at)
         values ($1::uuid, now() - make_interval(days => $2::int), now())
         on conflict (tenant_id) do update set past_due_since = excluded.past_due_since`,
        [unpaid.tenantId, days],
      ),
    );
    expect((await platformApi().billing_stage(unpaid.tenantId)).stage).toBe(stage);
    // The state of the workspace is kept for 30 seconds: this app reads it anew.
    app = testApp();
  };

  it('takes a link back in the stage shut, where nothing else of a share answers', async () => {
    const { admin, sales } = unpaid.members;
    const id = await share(sales, {}, undefined, unpaid);
    await overdue(31, 'shut');
    refused(await call(unpaid, admin, 'screens.sharedGet', { id }), 402, 'TENANT_LOCKED');
    refused(await call(unpaid, sales, 'screens.sharedList'), 402, 'TENANT_LOCKED');
    refused(await revoke(admin, id, unpaid), 404, 'NOT_FOUND');
    expect(await revokedAtOf(sales, id, unpaid)).toBeNull();
    const res = await revoke(sales, id, unpaid);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(await revokedAtOf(sales, id, unpaid)).not.toBeNull();
  });

  it('takes a link back in the stage restricted, where links open and none is made', async () => {
    const { admin, sales } = unpaid.members;
    const block = { id: newId(), type: 'text', v: 1, settings: { text: {} } };
    const screen = { format: 1, title: '', root: block };
    const id = await share(sales, { screen }, undefined, unpaid);
    await overdue(15, 'restricted');
    const get = () => call(unpaid, admin, 'screens.sharedGet', { id });
    expect((await get()).status).toBe(200);
    refused(await revoke(admin, id, unpaid), 404, 'NOT_FOUND');
    expect(await revokedAtOf(sales, id, unpaid)).toBeNull();
    const res = await revoke(sales, id, unpaid);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    refused(await get(), 404, 'NOT_FOUND');
    const again = { screen, to: 'link', kind: 'link', commandId: newId() };
    refused(await call(unpaid, sales, 'screens.share', again), 402, 'TENANT_READ_ONLY');
  });

  it('frees nothing else: the feature of sharing is not one of the lock-exempt ones', () => {
    expect(LOCK_EXEMPT_FEATURES).toContain('core');
    expect(LOCK_EXEMPT_FEATURES).not.toContain('assistant.share');
  });

  it('is FORBIDDEN under an honoured preview; a header that is not honoured changes nothing', async () => {
    const { admin, sales } = ws.members;
    const id = await share(admin);
    for (const mode of ['1', 'live']) {
      const headers = { [PREVIEW_HEADER]: mode };
      refused(await call(ws, admin, 'screens.sharedRevoke', { id }, headers), 403, 'FORBIDDEN');
    }
    expect(await revokedAtOf(admin, id)).toBeNull();
    // `sales` holds no grant of the builder, so the header asks for nothing.
    const own = await share(sales);
    const res = await call(
      ws,
      sales,
      'screens.sharedRevoke',
      { id: own },
      { [PREVIEW_HEADER]: '1' },
    );
    expect(res.status, JSON.stringify(res.data)).toBe(200);
  });

  it('is FORBIDDEN to a support session, and the share stays', async () => {
    const m = ws.members.sales;
    const id = await share(m);
    const support = await supportOf(m);
    refused(await call(ws, support, 'screens.sharedRevoke', { id }), 403, 'FORBIDDEN');
    expect(await revokedAtOf(m, id)).toBeNull();
  });
});
