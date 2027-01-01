// The job `domain-notes` (docs/THREAT_MODEL.md, row PD-10): every connected name gets its note, also
// one of a closed workspace, which no other job visits. The hosting is asked nothing.
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  DOMAIN_NOTES_EVERY_MS,
  DOMAIN_NOTES_REST_MS,
  type DomainNotesOptions,
  domainNotesJob,
} from '../../src/domain-notes.ts';
import { hostnameHash } from '../../src/domain-proof.ts';

const rows = <T extends Record<string, unknown>>(text: string, params: unknown[]) =>
  withConn('migrator', 'platform', (c) => c.query<T>(text, params));
const budget = { remainingMs: () => 10_000, expired: () => false };
const cursorName = `domain-notes-test:${newId()}`;

afterAll(() => rows('delete from platform.job_cursors where name = $1', [cursorName]));

/** A workspace with a connected and an asked name of each kind, as they were before notes were kept. */
async function named(status: 'active' | 'closed') {
  const { tenantId } = await createTestTenant();
  const name = () => `${newId()}.example.test`;
  const names = { workspace: name(), portal: name(), asked: name(), portalAsked: name() };
  await rows(
    `insert into platform.tenant_domains (hostname, tenant_id, kind, status)
     values ($1, $3::uuid, 'custom', 'active'), ($2, $3::uuid, 'custom', 'pending')`,
    [names.workspace, names.asked, tenantId],
  );
  await rows(
    `insert into platform.portal_domains (hostname, tenant_id, status) values ($1, $2::uuid, 'active')`,
    [names.portal, tenantId],
  );
  await rows('update platform.tenants set status = $2 where id = $1::uuid', [tenantId, status]);
  return { tenantId, ...names };
}
const held = async (hostname: string) =>
  (
    await rows<{ tenant_id: string | null }>(
      'select tenant_id::text as tenant_id from platform.hostname_holds where name_hash = $1',
      [hostnameHash(hostname)],
    )
  ).map((r) => r.tenant_id);

/** Runs until the walk over this database's workspaces has ended. */
async function walk(options: DomainNotesOptions = {}): Promise<void> {
  for (let i = 0; i < 500; i += 1) {
    await domainNotesJob({ memory: { quietUntil: null }, cursorName, ...options }).run('', budget);
    const cursor = await platformApi().job_cursor_get(cursorName);
    if (cursor?.includes('T')) return;
  }
  throw new Error('the walk did not end');
}

describe('the job domain-notes', () => {
  let all: Awaited<ReturnType<typeof named>>[];
  beforeAll(async () => {
    all = [await named('closed'), await named('active')];
  });

  it('notes each connected name once after the release, those of closed workspaces included', async () => {
    for (const w of all) expect(await held(w.workspace)).toEqual([]);
    await walk();
    for (const w of all) {
      expect(await held(w.workspace)).toEqual([w.tenantId]);
      expect(await held(w.portal)).toEqual([w.tenantId]);
      expect(await held(w.asked)).toEqual([]);
    }
    // Another workspace that asks for it is asked for the proof.
    const { tenantId: other } = await createTestTenant();
    const closed = all[0] as (typeof all)[number];
    expect(await platformApi().hostname_held_by_other(other, hostnameHash(closed.workspace))).toBe(
      true,
    );
  });

  it('goes on page by page where it stopped, and rests for an hour after the last', async () => {
    const seen: string[] = [];
    const pages = [
      [{ tenantId: newId(), hostname: 'a.example.test' }],
      [
        { tenantId: newId(), hostname: 'b.example.test' },
        { tenantId: newId(), hostname: 'c.example.test' },
      ],
      [],
    ];
    const asked: (string | null)[] = [];
    let cursor: string | null = null;
    let now = Date.parse('2027-01-01T10:00:00Z');
    const memory = { quietUntil: null };
    const job = domainNotesJob({
      now: () => new Date(now),
      memory,
      hold: async (_, hostname) => void seen.push(hostname),
      platform: {
        hostnames_connected: async (_, after) => {
          asked.push(after);
          return pages[(asked.length - 1) % 3] ?? [];
        },
        job_cursor_get: async () => cursor,
        job_cursor_set: async (_, to) => {
          cursor = to;
        },
      },
    });
    // The time of the call is over after the first page.
    await job.run('', { remainingMs: () => 0, expired: () => true });
    expect(seen).toEqual(['a.example.test']);
    // The same minute's other calls do nothing.
    await job.run('', budget);
    expect(asked).toEqual([null]);
    now += DOMAIN_NOTES_EVERY_MS;
    await job.run('', budget);
    expect(asked).toEqual([null, pages[0]?.[0]?.tenantId, pages[1]?.[1]?.tenantId]);
    expect(seen).toEqual(['a.example.test', 'b.example.test', 'c.example.test']);
    now += DOMAIN_NOTES_REST_MS - 1;
    await job.run('', budget);
    expect(asked).toHaveLength(3);
    now += DOMAIN_NOTES_EVERY_MS;
    await job.run('', budget);
    expect(asked.slice(3)).toEqual([null, pages[0]?.[0]?.tenantId, pages[1]?.[1]?.tenantId]);
  });

  it('a page whose note fails is done again', async () => {
    const set = vi.fn(async () => {});
    const job = domainNotesJob({
      memory: { quietUntil: null },
      hold: async () => {
        throw new Error('no answer');
      },
      platform: {
        hostnames_connected: async () => [{ tenantId: newId(), hostname: 'a.example.test' }],
        job_cursor_get: async () => null,
        job_cursor_set: set,
      },
    });
    await expect(job.run('', budget)).rejects.toThrow('no answer');
    expect(set).not.toHaveBeenCalled();
  });

  it('reads workspaces in order, each with all its names, and refuses a wrong limit', async () => {
    const ids = all.map((w) => w.tenantId).sort();
    const before = `${String(ids[0]).slice(0, -12)}000000000000`;
    const found = (await platformApi().hostnames_connected('eu', before, 1000)).filter((n) =>
      ids.includes(n.tenantId),
    );
    expect([...new Set(found.map((n) => n.tenantId))]).toEqual(ids);
    expect(found).toHaveLength(4);
    await expect(platformApi().hostnames_connected('eu', null, 0)).rejects.toMatchObject({
      code: 'INVALID_LIMIT',
    });
    await expect(platformApi('admin').hostnames_connected('eu', null, 5)).rejects.toThrow();
  });
});
