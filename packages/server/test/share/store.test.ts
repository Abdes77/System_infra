// The store of shared screens (step TAS5S04) against the database: creating, a command sent
// again, the limit of a day, reading, taking back, "opened", and that nothing the sender wrote
// stands outside the row. What a call answers is always compared with what the tables hold.
import { ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { addressHash } from '../../src/email/hash.ts';
import {
  createShare,
  endShare,
  expireShares,
  listShares,
  type NewShare,
  noteOpen,
  openableShare,
  readShare,
  revokeShare,
  SCREENS_SHARE_SEND_JOB,
  SHARE_LIMITS,
  type ShareRow,
} from '../../src/share/store.ts';
import { inTenant } from '../print/support.ts';
import {
  auditBy,
  auditOf,
  commandsOf,
  endMembership,
  eventsOf,
  forgetCommand,
  newCopy,
  newShare,
  opensOf,
  personActor,
  screenOf,
  setRecipientStates,
  sharesOf,
  shareTenant,
  watched,
} from './support.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  vi.restoreAllMocks();
});

const DAY = 24 * 60 * 60 * 1000;
const SEND_TOPIC = `job.${SCREENS_SHARE_SEND_JOB}`;
const NO_IDS = ['', 'x', "' or 1=1", '0190f300-0000-7000-8000-00000000000', 'null'];

// Everything the code under test prints, for `what is written down`.
const printed: string[] = [];
const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) =>
  vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
    printed.push(
      args
        .map((a) => (a instanceof Error ? `${a.stack} ${JSON.stringify(a)}` : JSON.stringify(a)))
        .join(' '),
    );
  }),
);

let ws: Awaited<ReturnType<typeof shareTenant>>;
let other: Awaited<ReturnType<typeof shareTenant>>;
beforeAll(async () => {
  ws = await shareTenant(3);
  other = await shareTenant(1);
});
afterAll(() => {
  for (const spy of spies) spy.mockRestore();
});

const create = (actor: ReturnType<typeof personActor>, share: NewShare, now?: Date) =>
  createShare(ws.db, actor, share, now ? { now } : {});
const sharesBy = (userId: string) => sharesOf(ws.tenantId, userId);

/** The issues a call is refused with; any other outcome fails the test. */
async function issuesOf(call: Promise<unknown>): Promise<unknown> {
  const error = await call.then(
    () => new Error('the call was not refused'),
    (e: unknown) => e,
  );
  if (!(error instanceof ValidationError)) throw error;
  return error.issues;
}
const REUSED = [{ path: 'commandId', code: 'key_reused' }];
const DAY_FULL = [{ path: 'screen', code: 'share_day' }];

/** `n` shares of a person at `at`, written directly. */
const seedShares = (ownerId: string, n: number, at: Date) =>
  inTenant(
    ws.tenantId,
    `insert into tenant.shared_screens
       (tenant_id, id, owner_id, kind, screen, lang, state, command_id, created_at, expires_at)
     select $1::uuid, gen_random_uuid(), $2::uuid, 'link', '{}'::jsonb, 'en', 'ready',
            gen_random_uuid(), $4::timestamptz, $4::timestamptz + interval '90 days'
       from generate_series(1, $3::int)`,
    [ws.tenantId, ownerId, n, at.toISOString()],
  );

describe('creating a share', () => {
  it('keeps a link without mail as ready, for 90 days', async () => {
    const actor = personActor();
    const now = new Date('2026-12-01T10:00:00.000Z');
    const screen = screenOf('Totals');
    const share = newShare({ screen, note: 'See this', lang: 'de', timeZone: 'Europe/Berlin' });
    const made = await create(actor, share, now);
    expect(made).toEqual({ id: expect.any(String), kind: 'link', state: 'ready' });
    const rows = await sharesBy(actor.userId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: made.id,
      owner_id: actor.userId,
      kind: 'link',
      title: 'Quarter',
      note: 'See this',
      screen,
      permissions_version: null,
      lang: 'de',
      time_zone: 'Europe/Berlin',
      state: 'ready',
      code: null,
      recipients: [],
      command_id: share.commandId,
      created_at: now,
      sent_at: null,
      expires_at: new Date(now.getTime() + 90 * DAY),
      revoked_at: null,
    });
  });

  it('keeps a copy as queued for 30 days, with the version of the rights', async () => {
    const actor = personActor();
    const now = new Date('2026-12-01T10:00:00.000Z');
    const made = await create(actor, newCopy(), now);
    expect(made).toEqual({ id: expect.any(String), kind: 'copy', state: 'queued' });
    const [row] = await sharesBy(actor.userId);
    expect(row).toMatchObject({ kind: 'copy', state: 'queued', permissions_version: 7 });
    expect(row?.expires_at).toEqual(new Date(now.getTime() + 30 * DAY));
  });

  it('numbers the recipients from 1, each queued, equal addresses once', async () => {
    const actor = personActor();
    await create(actor, newShare({ addresses: ['A@mail.test', 'b@mail.test', 'a@MAIL.test'] }));
    const [row] = await sharesBy(actor.userId);
    expect(row?.state).toBe('queued');
    expect(row?.recipients).toEqual([
      { n: 1, address: 'A@mail.test', state: 'queued' },
      { n: 2, address: 'b@mail.test', state: 'queued' },
    ]);
  });

  it('starts the job only when somebody is mailed, and the events carry the id alone', async () => {
    const link = await create(personActor(), newShare());
    const mailed = await create(personActor(), newShare({ addresses: ['a@mail.test'] }));
    const payload = { shareId: link.id };
    expect(await eventsOf(ws.tenantId, link.id)).toEqual([{ topic: 'screen.share', payload }]);
    expect(await eventsOf(ws.tenantId, mailed.id)).toEqual([
      { topic: SEND_TOPIC, payload: { shareId: mailed.id } },
      { topic: 'screen.share', payload: { shareId: mailed.id } },
    ]);
  });

  it('writes one audit row of ids, counts, domains and fingerprints', async () => {
    const actor = personActor();
    const typeIds = [newId(), newId()];
    const addresses = ['Ann@Zeta.test', 'bob@alpha.test', 'cy@zeta.test'];
    const { id } = await create(actor, newCopy({ typeIds, addresses }));
    expect(await auditOf(ws.tenantId, id)).toEqual([
      {
        action: 'screen.share',
        object_kind: 'shared_screen',
        object_id: id,
        actor: actor.userId,
        detail: {
          shareId: id,
          kind: 'copy',
          typeIds,
          addresses: 3,
          domains: ['alpha.test', 'zeta.test'],
          hashes: addresses.map((a) => addressHash(ws.tenantId, a)),
        },
      },
    ]);
  });

  it('refuses addresses that are none, too many, or missing for a copy', async () => {
    const actor = personActor();
    const six = Array.from({ length: 6 }, (_, i) => `p${i}@mail.test`);
    expect(
      await issuesOf(create(actor, newShare({ addresses: ['a@b.test\r\nBcc: c@d.test'] }))),
    ).toEqual([{ path: 'emails.0', code: 'invalid' }]);
    expect(await issuesOf(create(actor, newShare({ addresses: six })))).toEqual([
      { path: 'emails', code: 'too_many' },
    ]);
    expect(await issuesOf(create(actor, newCopy({ addresses: [] })))).toEqual([
      { path: 'emails', code: 'required' },
    ]);
    expect(await sharesBy(actor.userId)).toEqual([]);
  });

  it('takes a title and a note at their limit, counted in characters, and refuses one more', async () => {
    const actor = personActor();
    const title = '\u{1F600}'.repeat(SHARE_LIMITS.title);
    const note = 'n'.repeat(SHARE_LIMITS.note);
    await create(actor, newShare({ title, note }));
    expect(
      await issuesOf(create(actor, newShare({ title: `${title}x`, note: `${note}x` }))),
    ).toEqual([
      { path: 'title', code: 'too_long' },
      { path: 'note', code: 'too_long' },
    ]);
    const rows = await sharesBy(actor.userId);
    expect(rows.map((r) => [r.title, r.note])).toEqual([[title, note]]);
  });

  it('refuses a screen above the size of the column', async () => {
    const actor = personActor();
    expect(
      await issuesOf(create(actor, newShare({ screen: screenOf('s'.repeat(66_000)) }))),
    ).toEqual([{ path: 'screen', code: 'too_large' }]);
    expect(await sharesBy(actor.userId)).toEqual([]);
  });

  it('needs a person as the owner', async () => {
    const actor = { userId: null, staffId: null, requestId: 'share-test' };
    await expect(createShare(ws.db, actor, newShare())).rejects.toThrow(TypeError);
  });
});

describe('a repeated command', () => {
  it('sent twice in a row answers the first share and writes nothing', async () => {
    const actor = personActor();
    const share = newCopy();
    const first = await create(actor, share);
    expect(await create(actor, share)).toEqual(first);
    // Whatever the rest of the request says.
    expect(await create(actor, { ...share, title: 'Another', addresses: ['x@mail.test'] })).toEqual(
      first,
    );
    expect(await sharesBy(actor.userId)).toHaveLength(1);
    expect(await auditBy(ws.tenantId, actor.userId)).toHaveLength(1);
    expect(await eventsOf(ws.tenantId, first.id)).toHaveLength(2);
    expect(await commandsOf(ws.tenantId, share.commandId)).toEqual([
      {
        action: 'screen.share',
        object_kind: 'shared_screen',
        object_id: 'copy:email',
        result: { typeId: first.id, id: first.id, version: 1 },
      },
    ]);
  });

  it('sent ten times at once makes one share, one job and one audit row', async () => {
    const actor = personActor();
    const share = newCopy();
    const answers = await Promise.all(Array.from({ length: 10 }, () => create(actor, share)));
    const [row, ...more] = await sharesBy(actor.userId);
    expect(more).toEqual([]);
    expect(answers).toEqual(Array(10).fill({ id: row?.id, kind: 'copy', state: 'queued' }));
    const topics = (await eventsOf(ws.tenantId, row?.id as string)).map((e) => e.topic);
    expect(topics).toEqual([SEND_TOPIC, 'screen.share']);
    expect(await auditBy(ws.tenantId, actor.userId)).toHaveLength(1);
  });

  it("refuses another person's command, also at the same moment", async () => {
    const [ann, bob] = [personActor(), personActor()];
    const share = newShare();
    await create(ann, share);
    expect(await issuesOf(create(bob, share))).toEqual(REUSED);
    expect(await sharesBy(bob.userId)).toEqual([]);

    const both = newShare();
    const results = await Promise.allSettled([create(ann, both), create(bob, both)]);
    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    const refused = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    expect((refused.reason as ValidationError).issues).toEqual(REUSED);
    const made = [...(await sharesBy(ann.userId)), ...(await sharesBy(bob.userId))];
    expect(made.filter((r) => r.command_id === both.commandId)).toHaveLength(1);
  });

  it('refuses the command for another kind, and for a link that is mailed', async () => {
    const actor = personActor();
    const share = newShare({ permissionsVersion: 7 });
    await create(actor, share);
    const addresses = ['a@mail.test'];
    expect(await issuesOf(create(actor, { ...share, kind: 'copy', addresses }))).toEqual(REUSED);
    expect(await issuesOf(create(actor, { ...share, addresses }))).toEqual(REUSED);
    expect((await sharesBy(actor.userId)).map((r) => [r.kind, r.state])).toEqual([
      ['link', 'ready'],
    ]);
  });

  it('is free again after a first attempt that failed', async () => {
    const actor = personActor();
    const share = newShare({ screen: screenOf('s'.repeat(66_000)) });
    await issuesOf(create(actor, share));
    expect(await commandsOf(ws.tenantId, share.commandId)).toEqual([]);
    const made = await create(actor, { ...share, screen: screenOf() });
    expect((await sharesBy(actor.userId)).map((r) => r.id)).toEqual([made.id]);
  });

  it('is still answered when the log has forgotten it, with the state the share has now', async () => {
    const actor = personActor();
    const link = newShare();
    const copy = newCopy();
    const [first, mailed] = [await create(actor, link), await create(actor, copy)];
    await forgetCommand(ws.tenantId, link.commandId);
    await forgetCommand(ws.tenantId, copy.commandId);
    await inTenant(
      ws.tenantId,
      `update tenant.shared_screens set state = 'done', recipients = '[]'::jsonb
        where tenant_id = $1::uuid and id = $2::uuid`,
      [ws.tenantId, mailed.id],
    );
    expect(await create(actor, link)).toEqual(first);
    expect(await create(actor, copy)).toEqual({ ...mailed, state: 'done' });
    expect(await sharesBy(actor.userId)).toHaveLength(2);
    expect(await auditBy(ws.tenantId, actor.userId)).toHaveLength(2);
    expect(await commandsOf(ws.tenantId, link.commandId)).toEqual([]);
  });

  it('is refused for another person, kind or way when the log has forgotten it', async () => {
    const [ann, bob] = [personActor(), personActor()];
    const share = newShare({ permissionsVersion: 7 });
    await create(ann, share);
    await forgetCommand(ws.tenantId, share.commandId);
    const addresses = ['a@mail.test'];
    expect(await issuesOf(create(bob, share))).toEqual(REUSED);
    expect(await issuesOf(create(ann, { ...share, kind: 'copy', addresses }))).toEqual(REUSED);
    expect(await issuesOf(create(ann, { ...share, addresses }))).toEqual(REUSED);
    expect(await sharesBy(ann.userId)).toHaveLength(1);
    expect(await sharesBy(bob.userId)).toEqual([]);
  });

  it('tells a mailed link from a copy, with the log and without it', async () => {
    const actor = personActor();
    const link = newShare({ permissionsVersion: 7, addresses: ['a@mail.test'] });
    const copy = newCopy();
    const [mailed, sent] = [await create(actor, link), await create(actor, copy)];
    const others: NewShare[] = [
      { ...link, kind: 'copy' },
      { ...copy, kind: 'link' },
    ];
    for (const other of others) expect(await issuesOf(create(actor, other))).toEqual(REUSED);
    await forgetCommand(ws.tenantId, link.commandId);
    await forgetCommand(ws.tenantId, copy.commandId);
    // Both were mailed, so only the kind of the row tells them apart.
    for (const other of others) expect(await issuesOf(create(actor, other))).toEqual(REUSED);
    expect([await create(actor, link), await create(actor, copy)]).toEqual([mailed, sent]);
    expect(await sharesBy(actor.userId)).toHaveLength(2);
  });

  it('answers all of ten at once when the log has forgotten it', async () => {
    const actor = personActor();
    const share = newShare();
    const first = await create(actor, share);
    await forgetCommand(ws.tenantId, share.commandId);
    const answers = await Promise.all(Array.from({ length: 10 }, () => create(actor, share)));
    expect(answers).toEqual(Array(10).fill(first));
    expect(await sharesBy(actor.userId)).toHaveLength(1);
  });

  it('is refused, not made a second time, when its share is gone and the log still knows it', async () => {
    const actor = personActor();
    const share = newShare();
    const { id } = await create(actor, share);
    await inTenant(
      ws.tenantId,
      'delete from tenant.shared_screens where tenant_id = $1::uuid and id = $2::uuid',
      [ws.tenantId, id],
    );
    expect(await issuesOf(create(actor, share))).toEqual(REUSED);
    expect(await sharesBy(actor.userId)).toEqual([]);
  });
});

describe('a repeated command of a share that is over', () => {
  it('F-TAS5-15: is refused once the share was taken back, with the log and without it', async () => {
    const actor = personActor();
    for (const share of [newShare(), newCopy()]) {
      const { id } = await create(actor, share);
      await revokeShare(ws.db, actor, actor.userId, id);
      const events = await eventsOf(ws.tenantId, id);
      expect(await issuesOf(create(actor, share))).toEqual(REUSED);
      await forgetCommand(ws.tenantId, share.commandId);
      expect(await issuesOf(create(actor, share))).toEqual(REUSED);
      expect(await eventsOf(ws.tenantId, id)).toEqual(events);
      // A new command is a new share.
      expect((await create(actor, { ...share, commandId: newId() })).id).not.toBe(id);
    }
    expect(await sharesBy(actor.userId)).toHaveLength(4);
  });

  it('F-TAS5-15: is refused once the share has expired, and answered until then', async () => {
    const actor = personActor();
    const share = newShare();
    const made = new Date('2026-12-10T12:00:00.000Z');
    const first = await create(actor, share, made);
    const after = (ms: number) =>
      new Date(made.getTime() + SHARE_LIMITS.linkDays * 86_400_000 + ms);
    expect(await create(actor, share, after(-1))).toEqual(first);
    expect(await issuesOf(create(actor, share, after(0)))).toEqual(REUSED);
    expect(await sharesBy(actor.userId)).toHaveLength(1);
  });
});

describe('the daily limit', () => {
  const NOON = new Date('2026-12-10T12:00:00.000Z');

  it('refuses the 51st share of a day', async () => {
    const actor = personActor();
    await seedShares(actor.userId, 49, new Date('2026-12-10T00:00:00.000Z'));
    await create(actor, newShare(), NOON);
    const refused = newShare();
    expect(await issuesOf(create(actor, refused, NOON))).toEqual(DAY_FULL);
    expect(await sharesBy(actor.userId)).toHaveLength(50);
    expect(await commandsOf(ws.tenantId, refused.commandId)).toEqual([]);
  });

  it('leaves exactly 50 when 60 are sent at once from 45', async () => {
    const actor = personActor();
    await seedShares(actor.userId, 45, NOON);
    const results = await Promise.allSettled(
      Array.from({ length: 60 }, () => create(actor, newShare(), NOON)),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(5);
    for (const r of results) {
      if (r.status === 'rejected') expect((r.reason as ValidationError).issues).toEqual(DAY_FULL);
    }
    expect(await sharesBy(actor.userId)).toHaveLength(50);
    expect(await auditBy(ws.tenantId, actor.userId)).toHaveLength(5);
  });

  it('answers the 50th again', async () => {
    const actor = personActor();
    await seedShares(actor.userId, 49, NOON);
    const share = newShare();
    const last = await create(actor, share, NOON);
    expect(await create(actor, share, NOON)).toEqual(last);
    await forgetCommand(ws.tenantId, share.commandId);
    expect(await create(actor, share, NOON)).toEqual(last);
    expect(await sharesBy(actor.userId)).toHaveLength(50);
  });

  it('starts anew with the UTC day', async () => {
    const actor = personActor();
    await seedShares(actor.userId, 50, new Date('2026-12-10T23:59:59.999Z'));
    const before = new Date('2026-12-10T23:59:59.999Z');
    expect(await issuesOf(create(actor, newShare(), before))).toEqual(DAY_FULL);
    await create(actor, newShare(), new Date('2026-12-11T00:00:00.000Z'));
    expect(await sharesBy(actor.userId)).toHaveLength(51);
  });

  it('counts each person alone', async () => {
    const [full, free] = [personActor(), personActor()];
    await seedShares(full.userId, 50, NOON);
    await create(free, newShare(), NOON);
    expect(await sharesBy(free.userId)).toHaveLength(1);
    expect(await issuesOf(create(full, newShare(), NOON))).toEqual(DAY_FULL);
  });
});

describe('reading a share', () => {
  it('gives the row with its times as UTC texts', async () => {
    const actor = personActor();
    const now = new Date('2026-12-01T10:00:00.123Z');
    const share = newCopy({ note: 'See' });
    const { id } = await create(actor, share, now);
    expect(await readShare(ws.db, id)).toEqual({
      id,
      ownerId: actor.userId,
      kind: 'copy',
      title: 'Quarter',
      note: 'See',
      screen: share.screen,
      permissionsVersion: 7,
      lang: 'en',
      timeZone: 'UTC',
      state: 'queued',
      code: null,
      recipients: [{ n: 1, address: 'one@mail.test', state: 'queued' }],
      createdAt: '2026-12-01T10:00:00.123Z',
      sentAt: null,
      expiresAt: '2026-12-31T10:00:00.123Z',
      revokedAt: null,
    });
  });

  it('answers null for an unknown id, for what is no UUID and in another tenant', async () => {
    const { id } = await create(personActor(ws.members[0]), newShare());
    expect(await readShare(ws.db, id)).not.toBeNull();
    expect(await readShare(other.db, id)).toBeNull();
    expect(await openableShare(other.db, id)).toBeNull();
    for (const no of [newId(), ...NO_IDS]) {
      expect(await readShare(ws.db, no)).toBeNull();
      expect(await openableShare(ws.db, no)).toBeNull();
    }
  });

  it('opens a link of a member until the moment it expires', async () => {
    const now = new Date('2026-12-01T10:00:00.000Z');
    const { id } = await create(personActor(ws.members[0]), newShare(), now);
    const end = now.getTime() + 90 * DAY;
    expect((await openableShare(ws.db, id, { now: new Date(end - 1) }))?.id).toBe(id);
    expect(await openableShare(ws.db, id, { now: new Date(end) })).toBeNull();
  });

  it('opens no copy', async () => {
    const { id } = await create(personActor(ws.members[0]), newCopy());
    expect(await readShare(ws.db, id)).not.toBeNull();
    expect(await openableShare(ws.db, id)).toBeNull();
  });

  it('opens nothing that was taken back', async () => {
    const actor = personActor(ws.members[0]);
    const { id } = await create(actor, newShare());
    expect(await openableShare(ws.db, id)).not.toBeNull();
    await revokeShare(ws.db, actor, actor.userId, id);
    expect(await openableShare(ws.db, id)).toBeNull();
  });

  it('opens nothing once the owner is no member, from the next call on', async () => {
    const actor = personActor(ws.members[1]);
    const { id } = await create(actor, newShare());
    expect(await openableShare(ws.db, id)).not.toBeNull();
    await endMembership(ws.tenantId, actor.userId);
    expect(await openableShare(ws.db, id)).toBeNull();
    const stranger = await create(personActor(), newShare());
    expect(await openableShare(ws.db, stranger.id)).toBeNull();
  });

  it("lists a person's own shares, newest first, ended ones too", async () => {
    const actor = personActor();
    const at = (day: number) => new Date(Date.UTC(2026, 10, day));
    const old = await create(actor, newShare(), at(1));
    const mid = await create(actor, newCopy(), at(2));
    const last = await create(actor, newShare(), at(3));
    await create(personActor(), newShare(), at(2));
    await revokeShare(ws.db, actor, actor.userId, old.id);
    const { items, nextCursor } = await listShares(ws.db, actor.userId, {});
    expect(items.map((s) => s.id)).toEqual([last.id, mid.id, old.id]);
    // Without the screen, which a list does not read (TAS5S23).
    const { screen, ...facts } = (await readShare(ws.db, mid.id)) as ShareRow;
    expect(screen).toEqual(expect.objectContaining({ format: 1 }));
    expect(items[1]).toStrictEqual(facts);
    expect(nextCursor).toBeNull();
    expect((await listShares(other.db, actor.userId, {})).items).toEqual([]);
    expect(await listShares(ws.db, 'nobody', {})).toEqual({ items: [], nextCursor: null });
  });

  it('reads the stored screen to open a share, never for a list, a lock or a close', async () => {
    const t = await shareTenant();
    const owner = personActor(t.members[0]);
    const { sent, db, commit } = watched(t.db);
    /** What `work` sent, in order; `[]` afterwards. */
    const during = async (work: () => Promise<unknown>) => {
      await work();
      return sent.splice(0).map(({ text }) => text);
    };
    const mailed = async (at: Date) => (await createShare(t.db, owner, newCopy(), { now: at })).id;
    const now = new Date();
    const id = await mailed(now);
    const stuck = await mailed(new Date(now.getTime() - 2 * DAY));
    const job = { userId: null, staffId: null, requestId: 'share-store-test' };

    // The control: the statement of `readShare` names it.
    expect(await during(() => readShare(db, id))).toEqual([expect.stringMatching(/\bscreen\b/)]);
    const list = await during(() => listShares(db, owner.userId, {}));
    // `endShare` begins with `lockShare`, as every change of a recipient does.
    const lock = await during(() => endShare(commit, job, id, { state: 'failed', code: 'x' }));
    const close = await during(() =>
      expireShares({ tenantId: t.tenantId, db, actor: job, commit }, now),
    );
    for (const ended of [id, stuck]) {
      expect(await readShare(t.db, ended)).toMatchObject({ state: 'failed' });
    }
    const reads = [...list, ...lock, ...close].filter((text) => text.includes('recipients,'));
    expect(reads).toHaveLength(3);
    expect(reads.filter((text) => /for update/.test(text))).toHaveLength(2);
    for (const text of [...list, ...lock, ...close]) {
      expect(text).not.toMatch(/\bscreen\b|select \*/);
    }
  });

  it('pages without a gap or a repeat over equal times and microseconds', async () => {
    const actor = personActor();
    await seedShares(actor.userId, 5, new Date('2026-12-05T00:00:00.000Z'));
    await seedShares(actor.userId, 2, new Date('2026-12-04T00:00:00.000Z'));
    // Two rows one microsecond apart, which a JavaScript date holds as equal.
    await inTenant(
      ws.tenantId,
      `update tenant.shared_screens s set created_at = created_at + r.n * interval '1 microsecond'
         from (select id, row_number() over (order by id) as n from tenant.shared_screens
                where tenant_id = $1::uuid and owner_id = $2::uuid
                  and created_at < '2026-12-05T00:00:00Z') r
        where s.tenant_id = $1::uuid and s.id = r.id`,
      [ws.tenantId, actor.userId],
    );
    const seen: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await listShares(ws.db, actor.userId, { cursor, limit: 2 });
      expect(page.items.length).toBeLessThanOrEqual(2);
      seen.push(...page.items.map((s) => s.id));
      cursor = page.nextCursor ?? undefined;
    } while (cursor !== undefined && seen.length < 20);
    const expected = await inTenant<{ id: string }>(
      ws.tenantId,
      `select id from tenant.shared_screens where tenant_id = $1::uuid and owner_id = $2::uuid
        order by created_at desc, id`,
      [ws.tenantId, actor.userId],
    );
    expect(seen).toHaveLength(7);
    expect(seen).toEqual(expected.map((r) => r.id));
  });

  it('refuses a cursor it did not write, also one of a moment that does not exist', async () => {
    const raw = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const cursors = [
      'x',
      '%',
      raw(['2026-12-01', newId()]),
      raw(['2026-02-31T00:00:00.000000Z', newId()]),
      raw(['2026-99-99T99:99:99.000000Z', newId()]),
      raw(['0000-01-01T00:00:00.000000Z', newId()]),
    ];
    for (const cursor of cursors) {
      expect(await issuesOf(listShares(ws.db, newId(), { cursor }))).toEqual([
        { path: 'cursor', code: 'invalid_cursor' },
      ]);
    }
  });
});

describe('taking back', () => {
  it('sets the time and cancels who was not mailed yet, and leaves the others', async () => {
    const actor = personActor();
    const addresses = ['a@m.test', 'b@m.test', 'c@m.test', 'd@m.test', 'e@m.test'];
    const { id } = await create(actor, newCopy({ addresses }));
    await setRecipientStates(ws.tenantId, id, ['sent', 'sending', 'queued', 'held', 'queued']);
    const now = new Date('2026-12-20T08:00:00.000Z');
    expect(await revokeShare(ws.db, actor, actor.userId, id, { now })).toEqual({
      id,
      revokedAt: now.toISOString(),
      alreadySent: 2,
    });
    const [row] = await sharesBy(actor.userId);
    expect(row?.revoked_at).toEqual(now);
    expect(row?.recipients).toEqual([
      { n: 1, address: 'a@m.test', state: 'sent' },
      { n: 2, address: 'b@m.test', state: 'sending' },
      { n: 3, address: 'c@m.test', state: 'cancelled', at: now.toISOString() },
      { n: 4, address: 'd@m.test', state: 'held' },
      { n: 5, address: 'e@m.test', state: 'cancelled', at: now.toISOString() },
    ]);
  });

  it('writes one audit row and one event, ids and a count only', async () => {
    const actor = personActor();
    const { id } = await create(actor, newShare());
    await revokeShare(ws.db, actor, actor.userId, id);
    expect((await auditOf(ws.tenantId, id))[1]).toEqual({
      action: 'screen.share_revoke',
      object_kind: 'shared_screen',
      object_id: id,
      actor: actor.userId,
      detail: { shareId: id, alreadySent: 0 },
    });
    expect(await eventsOf(ws.tenantId, id)).toContainEqual({
      topic: 'screen.share_revoke',
      payload: { shareId: id },
    });
  });

  it('answers the first time when it is repeated, and writes nothing', async () => {
    const actor = personActor();
    const { id } = await create(actor, newCopy());
    const now = new Date('2026-12-20T08:00:00.000Z');
    const first = await revokeShare(ws.db, actor, actor.userId, id, { now });
    const before = await sharesBy(actor.userId);
    const later = { now: new Date('2026-12-21T08:00:00.000Z') };
    expect(await revokeShare(ws.db, actor, actor.userId, id, later)).toEqual(first);
    expect(await sharesBy(actor.userId)).toEqual(before);
    expect(await auditOf(ws.tenantId, id)).toHaveLength(2);
    expect(await eventsOf(ws.tenantId, id)).toHaveLength(3);
  });

  it('called ten times at once has one time and one audit row', async () => {
    const actor = personActor();
    const { id } = await create(actor, newShare());
    const answers = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        revokeShare(ws.db, actor, actor.userId, id, { now: new Date(Date.now() + i * 1000) }),
      ),
    );
    const [row] = await sharesBy(actor.userId);
    const revokedAt = row?.revoked_at?.toISOString();
    expect(answers).toEqual(Array(10).fill({ id, revokedAt, alreadySent: 0 }));
    expect(await auditOf(ws.tenantId, id)).toHaveLength(2);
  });

  it("is null for a colleague's, another tenant's and an unknown share, which all stay", async () => {
    const [owner, colleague] = [personActor(), personActor()];
    const { id } = await create(owner, newCopy());
    expect(await revokeShare(ws.db, colleague, colleague.userId, id)).toBeNull();
    expect(await revokeShare(other.db, owner, owner.userId, id)).toBeNull();
    for (const no of [newId(), ...NO_IDS]) {
      expect(await revokeShare(ws.db, owner, owner.userId, no)).toBeNull();
      expect(await revokeShare(ws.db, owner, no, id)).toBeNull();
    }
    const [row] = await sharesBy(owner.userId);
    expect(row?.revoked_at).toBeNull();
    expect(row?.recipients.map((r) => r.state)).toEqual(['queued']);
    expect(await auditOf(ws.tenantId, id)).toHaveLength(1);
  });
});

describe('opens', () => {
  const MORNING = new Date('2026-12-15T06:00:00.000Z');
  const NIGHT = new Date('2026-12-15T23:59:59.999Z');

  it('notes the first opening of a day and none after it', async () => {
    const viewer = personActor();
    const { id } = await create(personActor(), newShare());
    const open = (now: Date) => noteOpen(ws.db, viewer, id, viewer.userId, { now });
    expect([await open(MORNING), await open(MORNING), await open(NIGHT)]).toEqual([
      true,
      false,
      false,
    ]);
    expect(await opensOf(ws.tenantId, id)).toEqual([{ user_id: viewer.userId, day: '2026-12-15' }]);
    expect(await auditBy(ws.tenantId, viewer.userId)).toEqual([
      {
        action: 'screen.share_open',
        object_kind: 'shared_screen',
        object_id: id,
        actor: viewer.userId,
        detail: { shareId: id },
      },
    ]);
    expect(await eventsOf(ws.tenantId, id)).toContainEqual({
      topic: 'screen.share_open',
      payload: { shareId: id },
    });
  });

  it('writes one row and one audit row for 20 at once', async () => {
    const viewer = personActor();
    const { id } = await create(personActor(), newShare());
    const answers = await Promise.all(
      Array.from({ length: 20 }, () =>
        noteOpen(ws.db, viewer, id, viewer.userId, { now: MORNING }),
      ),
    );
    expect(answers.filter(Boolean)).toHaveLength(1);
    expect(await opensOf(ws.tenantId, id)).toHaveLength(1);
    expect(await auditBy(ws.tenantId, viewer.userId)).toHaveLength(1);
  });

  it('notes the next UTC day and another person of their own', async () => {
    const [ann, bob] = [personActor(), personActor()];
    const { id } = await create(personActor(), newShare());
    const next = new Date('2026-12-16T00:00:00.000Z');
    expect(await noteOpen(ws.db, ann, id, ann.userId, { now: NIGHT })).toBe(true);
    expect(await noteOpen(ws.db, ann, id, ann.userId, { now: next })).toBe(true);
    expect(await noteOpen(ws.db, bob, id, bob.userId, { now: next })).toBe(true);
    const rows = await opensOf(ws.tenantId, id);
    expect(rows).toHaveLength(3);
    expect(rows).toEqual(
      expect.arrayContaining([
        { user_id: ann.userId, day: '2026-12-15' },
        { user_id: ann.userId, day: '2026-12-16' },
        { user_id: bob.userId, day: '2026-12-16' },
      ]),
    );
  });

  it('notes nothing for a share that is not there or an id that is none', async () => {
    const viewer = personActor();
    const { id } = await create(personActor(), newShare());
    const missing = newId();
    expect(await noteOpen(ws.db, viewer, missing, viewer.userId)).toBe(false);
    expect(await noteOpen(other.db, viewer, id, viewer.userId)).toBe(false);
    for (const no of NO_IDS) {
      expect(await noteOpen(ws.db, viewer, no, viewer.userId)).toBe(false);
      expect(await noteOpen(ws.db, viewer, id, no)).toBe(false);
    }
    expect(await opensOf(ws.tenantId, missing)).toEqual([]);
    expect(await opensOf(ws.tenantId, id)).toEqual([]);
    expect(await auditBy(ws.tenantId, viewer.userId)).toEqual([]);
  });
});

describe('what is written down', () => {
  const MARK = 'zqmarker';
  const marked = (over: Partial<NewShare> = {}) =>
    newCopy({
      title: `${MARK}-title`,
      note: `${MARK}-note`,
      screen: screenOf(`${MARK}-screen`),
      addresses: [`${MARK}-address@mail.test`],
      ...over,
    });
  /** Everything the tenant keeps beside the shares themselves, as one text. */
  const besideTheRow = async (shareId: string, commandId: string) => {
    const kept = [
      await auditOf(ws.tenantId, shareId),
      await eventsOf(ws.tenantId, shareId),
      await commandsOf(ws.tenantId, commandId),
    ];
    for (const rows of kept) expect(rows.length).toBeGreaterThan(0);
    return JSON.stringify(kept);
  };

  it('holds no word of the sender after creating, repeating, opening and taking back', async () => {
    const actor = personActor();
    const share = marked();
    const { id } = await create(actor, share);
    await create(actor, share);
    await noteOpen(ws.db, actor, id, actor.userId);
    await revokeShare(ws.db, actor, actor.userId, id);
    // The words are in the row, so their absence elsewhere says something.
    expect(JSON.stringify(await sharesBy(actor.userId)).split(MARK)).toHaveLength(5);
    expect((await auditOf(ws.tenantId, id)).map((a) => a.action).sort()).toEqual([
      'screen.share',
      'screen.share_open',
      'screen.share_revoke',
    ]);
    expect(await besideTheRow(id, share.commandId)).not.toContain(MARK);
  });

  it('says no word of the sender when it refuses', async () => {
    const actor = personActor();
    const share = marked();
    await create(actor, share);
    const calls = [
      create(personActor(), share),
      create(actor, marked({ title: `${MARK}${'x'.repeat(200)}` })),
      create(actor, marked({ addresses: [`${MARK} x@mail.test`] })),
      create(actor, marked({ screen: screenOf(MARK.repeat(9000)) })),
    ];
    for (const result of await Promise.allSettled(calls)) {
      const { reason } = result as PromiseRejectedResult;
      expect(reason).toBeInstanceOf(ValidationError);
      expect(`${reason.stack} ${JSON.stringify(reason)}`).not.toContain(MARK);
    }
    expect(await auditBy(ws.tenantId, actor.userId)).toHaveLength(1);
  });

  it('passes on no error of PostgreSQL, whose detail quotes the row', async () => {
    const actor = personActor();
    const calls = [
      // A copy without the version of the rights, and a character no text column takes.
      create(actor, marked({ permissionsVersion: null })),
      create(actor, marked({ title: `${MARK}\u0000` })),
      create(actor, marked({ screen: screenOf(`${MARK}\u0000`) })),
    ];
    const results = (await Promise.allSettled(calls)) as PromiseRejectedResult[];
    const texts = results.map(({ reason }) => {
      const own = Object.getOwnPropertyNames(reason).map((k) => String(reason[k]));
      return [reason.message, own.join(' '), String(reason.cause)].join(' ');
    });
    expect(results.map((r) => r.status)).toEqual(['rejected', 'rejected', 'rejected']);
    expect(texts[0]).toContain('23514 shared_screens_permissions_version_copy');
    for (const text of texts) {
      expect(text).toContain('createShare: the row was refused');
      expect(text).not.toContain(MARK);
    }
    expect(await sharesBy(actor.userId)).toEqual([]);
  });

  it('prints no word of the sender', () => {
    // The control: what is printed does reach the list.
    console.warn('share-store-control');
    expect(printed.join('\n')).toContain('share-store-control');
    expect(printed.join('\n')).not.toContain(MARK);
  });
});
