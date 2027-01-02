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
import { holdName, hostnameHash } from '../../src/domain-proof.ts';

const rows = <T extends Record<string, unknown>>(text: string, params: unknown[]) =>
  withConn('migrator', 'platform', (c) => c.query<T>(text, params));
const budget = { remainingMs: () => 10_000, expired: () => false };
const cursorName = `domain-notes-test:${newId()}`;

afterAll(() => rows('delete from platform.job_cursors where name = $1', [cursorName]));

/** A workspace with a connected and an asked name of each kind, as they were before notes were kept. */
async function named(status: 'active' | 'closed') {
  const { tenantId } = await createTestTenant();
  const name = () => `${newId()}.example.test`;
  const names = {
    workspace: name(),
    portal: name(),
    site: name(),
    asked: name(),
    portalAsked: name(),
    siteAsked: name(),
    siteFree: name(),
  };
  await rows(
    `insert into platform.tenant_domains (hostname, tenant_id, kind, status)
     values ($1, $3::uuid, 'custom', 'active'), ($2, $3::uuid, 'custom', 'pending')`,
    [names.workspace, names.asked, tenantId],
  );
  await rows(
    `insert into platform.portal_domains (hostname, tenant_id, status) values ($1, $2::uuid, 'active')`,
    [names.portal, tenantId],
  );
  await rows(
    `insert into platform.site_domains (hostname, tenant_id, site_id, kind, status)
     values ($1, $4::uuid, $5::uuid, 'custom', 'active'), ($2, $4::uuid, $5::uuid, 'custom', 'pending'),
            ($3, $4::uuid, $5::uuid, 'subdomain', 'active')`,
    [names.site, names.siteAsked, names.siteFree, tenantId, newId()],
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

/**
 * Runs until the walk over this database's workspaces has ended, and notes the names of `own` alone:
 * the files that run beside this one have workspaces there too, and compare what is written for them.
 */
async function walk(own: readonly string[]): Promise<void> {
  const hold: DomainNotesOptions['hold'] = async (tenantId, hostname, seen) => {
    if (own.includes(tenantId)) await holdName(tenantId, hostname, seen);
  };
  for (let i = 0; i < 500; i += 1) {
    await domainNotesJob({ memory: { quietUntil: null }, cursorName, hold }).run('', budget);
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
    await walk(all.map((w) => w.tenantId));
    for (const w of all) {
      expect(await held(w.workspace)).toEqual([w.tenantId]);
      expect(await held(w.portal)).toEqual([w.tenantId]);
      expect(await held(w.site)).toEqual([w.tenantId]);
      expect(await held(w.asked)).toEqual([]);
      expect(await held(w.portalAsked)).toEqual([]);
      expect(await held(w.siteAsked)).toEqual([]);
      // The free address too: who asks for it later gets another.
      expect(await held(w.siteFree)).toEqual([w.tenantId]);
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

  it('a name that changes hands while the walk is under way keeps the note of its new holder', async () => {
    const from = await named('active');
    const to = await createTestTenant();
    const api = platformApi();
    let calls = 0;
    await domainNotesJob({
      memory: { quietUntil: null },
      platform: {
        hostnames_connected: async () => {
          calls += 1;
          if (calls > 1) return [];
          // Read as the first workspace's; the other one has it before the note is written.
          await api.hostname_hold(to.tenantId, hostnameHash(from.portal));
          await api.hostname_hold(to.tenantId, hostnameHash(from.site));
          return [from.workspace, from.portal, from.site].map((hostname) => ({
            tenantId: from.tenantId,
            hostname,
          }));
        },
        job_cursor_get: async () => null,
        job_cursor_set: async () => {},
      },
    }).run('', budget);
    expect(await held(from.workspace)).toEqual([from.tenantId]);
    expect(await held(from.portal)).toEqual([to.tenantId]);
    expect(await held(from.site)).toEqual([to.tenantId]);
  });

  it('walks again when the last walk ended in the future of a clock that was set back', async () => {
    const list = vi.fn(async () => []);
    await domainNotesJob({
      memory: { quietUntil: null },
      platform: {
        hostnames_connected: list,
        job_cursor_get: async () => new Date(Date.now() + 2 * DOMAIN_NOTES_REST_MS).toISOString(),
        job_cursor_set: async () => {},
      },
    }).run('', budget);
    expect(list).toHaveBeenCalledTimes(1);
  });

  it('a name whose note fails fails the run and keeps no other from its turn', async () => {
    const set = vi.fn(async () => {});
    const tenantId = newId();
    const noted: string[] = [];
    const job = domainNotesJob({
      memory: { quietUntil: null },
      hold: async (_, hostname) => {
        if (hostname === 'a.example.test') throw new Error('no answer');
        noted.push(hostname);
      },
      platform: {
        hostnames_connected: async (_, after) =>
          after
            ? []
            : ['a.example.test', 'b.example.test'].map((hostname) => ({ tenantId, hostname })),
        job_cursor_get: async () => null,
        job_cursor_set: set,
      },
    });
    await expect(job.run('', budget)).rejects.toThrow('1 connected name(s)');
    expect(noted).toEqual(['b.example.test']);
    expect(set).toHaveBeenCalledWith(expect.any(String), tenantId);
  });

  it('reads workspaces in order, each with all its names, and refuses a wrong limit', async () => {
    const ids = all.map((w) => w.tenantId).sort();
    const before = `${String(ids[0]).slice(0, -12)}000000000000`;
    const found = (await platformApi().hostnames_connected('eu', before, 1000)).filter((n) =>
      ids.includes(n.tenantId),
    );
    expect([...new Set(found.map((n) => n.tenantId))]).toEqual(ids);
    // Of each the workspace's, the portal's and the website's two.
    expect(found).toHaveLength(8);
    // The limit counts workspaces: the cursor goes on after the last one.
    const first = await platformApi().hostnames_connected('eu', before, 1);
    expect(first.map((n) => n.tenantId)).toEqual(Array(4).fill(ids[0]));
    await expect(platformApi().hostnames_connected('eu', null, 0)).rejects.toMatchObject({
      code: 'INVALID_LIMIT',
    });
    await expect(platformApi('admin').hostnames_connected('eu', null, 5)).rejects.toThrow();
  });
});
