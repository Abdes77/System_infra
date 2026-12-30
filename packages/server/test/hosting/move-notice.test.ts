// The mail that announces a move (docs/design/part-30.md 2.22): the outbox handler
// `hosting.move_scheduled` mails each admin of the tenant the window in UTC and its expected
// length, once per move, window and person.
import { newId } from '@erp/db/id';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFakeInboxSince } from '../../src/adapters/email.ts';
import { createAuth } from '../../src/auth/index.ts';
import { instanceOf } from '../../src/auth/instance.ts';
import { outboxHandlers } from '../../src/cron.ts';
import { hostingMoveScheduled } from '../../src/hosting/move-notice.ts';
import { crmWorkspace, ROLE_IDS, type Workspace } from '../procedures/support.ts';

const actor = { userId: null, staffId: null, requestId: 'hosting-move-notice-test' };
const HOUR = 60 * 60 * 1000;

let ws: Workspace;
let workspaceName: string;
/** The two admins of the workspace. */
let admins: { userId: string; email: string }[];
const started = Date.now();

beforeAll(async () => {
  ws = await crmWorkspace();
  await setUserRoles(ws.db, actor, ws.mover.userId, [ROLE_IDS.viewer, ROLE_IDS.admin]);
  admins = [ws.members.admin, ws.mover];
  const { adapter } = await instanceOf(createAuth()).$context;
  const found = await adapter.findOne<{ name: string }>({
    model: 'organization',
    where: [{ field: 'id', value: ws.tenantId }],
  });
  workspaceName = found?.name ?? '';
}, 120_000);

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
afterAll(async () => {
  await setUserRoles(ws.db, actor, ws.mover.userId, [ROLE_IDS.viewer]);
});

/** A window of its own for each case, so no case meets another's idempotency keys. */
const windowIn = (hours: number) => new Date(Date.now() + hours * HOUR).toISOString();

const deliver = (payload: unknown, id: string = newId()) =>
  hostingMoveScheduled({
    id,
    tenantId: ws.tenantId,
    topic: 'hosting.move_scheduled',
    payload: payload as never,
    attempts: 0,
  });

/** The mails of an address about the window starting at `windowAt`. */
const mailsAbout = async (address: string, windowAt: string) => {
  const at = `${windowAt.slice(0, 16).replace('T', ' ')} UTC`;
  return (await readFakeInboxSince(address, started)).filter((m) => m.subject.includes(at));
};

const counts = (windowAt: string) =>
  Promise.all(admins.map(async (a) => (await mailsAbout(a.email, windowAt)).length));

describe('hosting.move_scheduled', () => {
  it('is the registered handler', () => {
    expect(outboxHandlers['hosting.move_scheduled']).toBe(hostingMoveScheduled);
  });

  it('mails each admin once with the time in UTC and the minutes, and nobody else', async () => {
    const moveId = newId();
    const windowAt = windowIn(48);
    await deliver({ moveId, windowAt, expectedMinutes: 12, reason: 'staff-reason-sentinel' });
    expect(await counts(windowAt)).toEqual([1, 1]);
    const [mail] = await mailsAbout(ws.members.admin.email, windowAt);
    const text = mail?.text ?? '';
    const flat = text.replace(/\s+/g, ' ');
    expect(flat).toContain(workspaceName);
    expect(flat).toContain(`${windowAt.slice(0, 16).replace('T', ' ')} UTC`);
    expect(flat).toContain('read-only for about 12 minutes');
    expect(flat).toContain('saving is paused');
    const all = `${mail?.subject}\n${mail?.html}\n${text}`;
    expect(all).not.toContain('staff-reason-sentinel');
    expect(all).not.toContain(moveId);
    expect(all).not.toContain(ws.tenantId);
    expect(mail?.html).not.toContain('<a ');
    expect(await mailsAbout(ws.members.viewer.email, windowAt)).toEqual([]);
  });

  it('says "a few minutes" without an expected length, and "1 minute" for one', async () => {
    const unknown = windowIn(50);
    await deliver({ moveId: newId(), windowAt: unknown, expectedMinutes: null });
    const [mail] = await mailsAbout(ws.members.admin.email, unknown);
    expect(mail?.text.replace(/\s+/g, ' ')).toContain('read-only for a few minutes');
    const one = windowIn(51);
    await deliver({ moveId: newId(), windowAt: one, expectedMinutes: 1 });
    const [single] = await mailsAbout(ws.members.admin.email, one);
    expect(single?.text.replace(/\s+/g, ' ')).toContain('read-only for about 1 minute.');
  });

  it('a repeat and a second event for the same window send nothing new; another window does', async () => {
    const moveId = newId();
    const windowAt = windowIn(52);
    const event = newId();
    const payload = { moveId, windowAt, expectedMinutes: 5 };
    await deliver(payload, event);
    await deliver(payload, event);
    await deliver(payload);
    expect(await counts(windowAt)).toEqual([1, 1]);
    const later = windowIn(76);
    await deliver({ ...payload, windowAt: later });
    expect(await counts(later)).toEqual([1, 1]);
    expect(await counts(windowAt)).toEqual([1, 1]);
  });

  it('sends nothing for a window that has passed', async () => {
    const windowAt = windowIn(-1);
    await deliver({ moveId: newId(), windowAt, expectedMinutes: 5 });
    expect(await counts(windowAt)).toEqual([0, 0]);
  });

  it('throws for a malformed payload, naming the topic and event only', async () => {
    const good = { moveId: newId(), windowAt: windowIn(54), expectedMinutes: 5 };
    const sentinel = 'content-sentinel';
    const bad: unknown[] = [
      null,
      { ...good, moveId: sentinel },
      { ...good, moveId: undefined },
      { ...good, windowAt: sentinel },
      { ...good, windowAt: '2099-02-30T10:00:00Z' },
      { ...good, windowAt: '2099-02-01T10:00:00+01:00' },
      { ...good, windowAt: undefined },
      { ...good, expectedMinutes: 0 },
      { ...good, expectedMinutes: 1.5 },
      { ...good, expectedMinutes: sentinel },
      { ...good, expectedMinutes: undefined },
    ];
    for (const payload of bad) {
      const id = newId();
      await expect(deliver(payload, id)).rejects.toThrow(
        new Error(`hosting.move_scheduled ${id}: the payload is not valid`),
      );
    }
    expect(await counts(good.windowAt)).toEqual([0, 0]);
  });

  it('one failing address does not keep the other from the mail; the event then fails', async () => {
    const [first, second] = admins as [(typeof admins)[0], (typeof admins)[0]];
    const sent: { to: string; key: string }[] = [];
    let refused: string | null = first.email;
    vi.stubEnv('RESEND_API_KEY', 're_test_only');
    vi.stubGlobal('fetch', async (_url: unknown, init: RequestInit) => {
      const to = (JSON.parse(String(init.body)) as { to: string[] }).to[0] as string;
      sent.push({ to, key: new Headers(init.headers).get('idempotency-key') ?? '' });
      return to === refused
        ? new Response('{}', { status: 500 })
        : Response.json({ id: `re_${sent.length}` });
    });
    const moveId = newId();
    const windowAt = windowIn(56);
    const payload = { moveId, windowAt, expectedMinutes: 5 };
    const id = newId();
    await expect(deliver(payload, id)).rejects.toThrow(
      `hosting.move_scheduled ${id}: 1 of 2 emails failed`,
    );
    expect(sent.map((s) => s.to).sort()).toEqual([first.email, second.email].sort());
    for (const admin of admins) {
      expect(sent.find((s) => s.to === admin.email)?.key).toBe(
        `hosting-move:${moveId}:${windowAt}:${admin.userId}`,
      );
    }
    refused = null;
    await deliver(payload, id);
  });

  it('a second event for the window with another text is taken as already sent', async () => {
    // Resend: a repeated key with the same message is answered as the first time, with another
    // message 409.
    const held = new Map<string, string>();
    const accepted: string[] = [];
    let refused = 0;
    vi.stubEnv('RESEND_API_KEY', 're_test_only');
    vi.stubGlobal('fetch', async (_url: unknown, init: RequestInit) => {
      const key = new Headers(init.headers).get('idempotency-key') ?? '';
      const body = String(init.body);
      const first = held.get(key);
      if (first !== undefined && first !== body) {
        refused += 1;
        return new Response('{}', { status: 409 });
      }
      if (first === undefined) {
        held.set(key, body);
        accepted.push((JSON.parse(body) as { to: string[] }).to[0] as string);
      }
      return Response.json({ id: 're_1' });
    });
    const payload = { moveId: newId(), windowAt: windowIn(58), expectedMinutes: 5 };
    await deliver(payload);
    await deliver({ ...payload, expectedMinutes: 9 });
    expect(refused).toBe(2);
    expect(accepted.sort()).toEqual(admins.map((a) => a.email).sort());
  });

  it('any other refusal of the provider still fails the event', async () => {
    vi.stubEnv('RESEND_API_KEY', 're_test_only');
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 422 }));
    const id = newId();
    await expect(
      deliver({ moveId: newId(), windowAt: windowIn(60), expectedMinutes: 5 }, id),
    ).rejects.toThrow(`hosting.move_scheduled ${id}: 2 of 2 emails failed`);
  });
});
