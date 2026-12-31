// The live check of the source `pipedrive` (Q40.211): the account, the list of objects, the fields
// and one page of each object, one page of each further list (archived deals and leads), the
// pipelines, the users and one page of files, read from a real account through the real gate and the
// real runner. It only reads, and prints counts and our own codes: never a value, a name or a column.
//
// IT MUST NOT BE RUN BEFORE PIPEDRIVE'S TERMS ARE ANSWERED (docs/HUMAN_TODO.md): the notes of part
// 40 report that a direct competitor may not use the service, so no token is created or asked for
// until the owner has the answer (docs/design/part-40-sources.md section 7.1).
//
// Run with `INTAKE_PIPEDRIVE_TOKEN=... pnpm test:live intake-pipedrive`, the personal token of a
// test account with sample data; skipped without it. It needs the local database (`pnpm db:setup`):
// the token is sealed there in a connection of a tenant made for the run, removed at the end.
import { writeSync } from 'node:fs';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { egressFromEnv } from '@erp/egress';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { createConnection, removeConnection } from '../../src/connectors/index.ts';
import {
  askSource,
  getIntakeSource,
  joinFields,
  type OpenSource,
  openSource,
  type Paged,
  type ReadPage,
  readPage,
  type SourceField,
} from '../../src/intake/sources/index.ts';
import { seedTenant } from '../../src/testing.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const token = process.env.INTAKE_PIPEDRIVE_TOKEN;
if (!token) {
  writeSync(2, 'live intake-pipedrive: skipped, INTAKE_PIPEDRIVE_TOKEN is not set\n');
}

/** The lists that are not the first one of their object, as the source's cursor names them. */
const FURTHER_LISTS = [
  ['deals', 'archived_deals'],
  ['leads', 'archived_leads'],
  ['deal_products', 'archived_deals'],
] as const;
/** Lines of deals come only after a page of deals, which has no rows. */
const PAGES_TO_A_ROW = 3;
/** A bound for what is read page by page; more is reported, never cut without a word. */
const MOST_PAGES = 100;

const say = (line: string) => writeSync(2, `live intake-pipedrive: ${line}\n`);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe.skipIf(!token)('live intake-pipedrive', () => {
  let remove: (() => Promise<void>) | undefined;

  afterAll(async () => {
    try {
      await remove?.();
    } finally {
      setEgressForTests(null);
    }
  });

  it('reads lists, a page of each object, pipelines and users', async () => {
    const source = getIntakeSource('pipedrive');
    if (source === undefined) throw new Error('the source pipedrive is not registered');

    // The test environment writes connector calls into a folder; here they must leave.
    setEgressForTests(egressFromEnv(process.env));
    const tag = newId().replaceAll('-', '').slice(-10);
    const owner = `owner${tag}@example.test`;
    const tenant = await seedTenant({
      subdomain: `live${tag}`,
      plan: `plan${tag}`,
      users: [owner],
    });
    const db = getTenantDb(tenant.tenantId);
    const actor = { userId: tenant.users[owner] ?? null, staffId: null, requestId: `req-${tag}` };
    const features = ['connectors.core', source.feature];
    const connectionId = newId();
    await createConnection(
      db,
      actor,
      {
        id: connectionId,
        key: `k_${tag}`,
        name: 'Live check',
        connector: 'pipedrive',
        settings: {},
        secrets: { token: token as string },
      },
      { features },
    );
    remove = () => removeConnection(db, actor, connectionId);

    const opened = await openSource(db, actor, { connectionId, source, features });
    if (!opened.ok) throw new Error(`openSource: ${opened.code}`);
    const open: OpenSource = opened.value;

    const failures: string[] = [];
    const failed = (what: string, code: string) => {
      failures.push(`${what}: ${code}`);
      say(`${what}: failed, ${code}`);
    };

    const account = await askSource(open, 'account', {});
    // Without an account the token is no good, and nothing else is tried.
    if (!account.ok) throw new Error(`account: ${account.code}`);
    say(`account: id ${Number(account.value.id !== null)}`);

    /** Every page of a list the runner asks for page by page; the items of them all. */
    async function all<T>(
      what: string,
      ask: (
        cursor: string | null,
      ) => Promise<{ ok: true; value: Paged<T> } | { ok: false; code: string }>,
    ): Promise<Paged<T>[]> {
      const pages: Paged<T>[] = [];
      let cursor: string | null = null;
      do {
        await sleep(source?.pace.minIntervalMs ?? 0);
        const got = await ask(cursor);
        if (!got.ok) {
          failed(what, got.code);
          return pages;
        }
        pages.push(got.value);
        for (const { code, count } of got.value.notices ?? []) say(`${what}: ${code} ${count}`);
        cursor = got.value.cursor;
      } while (cursor !== null && pages.length < MOST_PAGES);
      if (cursor !== null) failed(what, `more than ${MOST_PAGES} pages`);
      return pages;
    }
    const items = <T>(pages: Paged<T>[]) => pages.reduce((n, page) => n + page.items.length, 0);

    const objects = await all('objects', (cursor) =>
      askSource(open, 'objects', { cursor, params: {} }),
    );
    say(`objects: ${items(objects)}`);

    const fieldsOf = new Map<string, SourceField[]>();
    for (const { key } of objects.flatMap((page) => page.items)) {
      const pages = await all(`fields of ${key}`, (cursor) =>
        askSource(open, 'fields', { object: key, cursor, params: {} }),
      );
      const { fields, notices } = joinFields(pages);
      fieldsOf.set(key, fields);
      const custom = fields.filter((field) => field.custom).length;
      say(`fields of ${key}: ${fields.length}, custom ${custom}`);
      for (const { code, count } of notices) say(`fields of ${key}: ${code} ${count}`);
    }

    /** The first page of a list that has rows, from the start of the object or of one list. */
    async function onePage(what: string, object: string, start: string | null): Promise<void> {
      const fields = fieldsOf.get(object) ?? [];
      let cursor = start;
      let got: ReadPage | undefined;
      for (let pages = 0; pages < PAGES_TO_A_ROW; pages += 1) {
        await sleep(Math.max(source?.pace.minIntervalMs ?? 0, got?.page.waitMs ?? 0));
        const answer = await readPage(open, {
          object,
          fields,
          cursor,
          params: {},
          size: source?.pace.pageSize ?? 1,
          since: null,
        });
        if (!answer.ok) return failed(what, answer.code);
        got = answer.value;
        cursor = got.page.cursor;
        if (got.page.ids.length > 0 || cursor === null) break;
      }
      if (got === undefined) return;
      const { table, ids, deleted = [], notices = [] } = got.page;
      const filled = table.columns.filter((_, i) =>
        table.rows.some((row) => (row[i] ?? '') !== ''),
      ).length;
      say(
        `${what}: rows ${ids.length}, columns ${table.columns.length}, filled ${filled}, ` +
          `deleted ${deleted.length}, cut cells ${got.cutCells}, more ${Number(cursor !== null)}`,
      );
      for (const { code, count } of notices) say(`${what}: ${code} ${count}`);
    }

    for (const key of fieldsOf.keys()) await onePage(`page of ${key}`, key, null);
    for (const [object, part] of FURTHER_LISTS) {
      await onePage(`page of ${object} from ${part}`, object, JSON.stringify({ part }));
    }

    const pipelines = await all('pipelines', (cursor) =>
      askSource(open, 'pipelines', { cursor, params: {} }),
    );
    const stages = pipelines
      .flatMap((page) => page.items)
      .reduce((n, pipeline) => n + pipeline.stages.length, 0);
    say(`pipelines: ${items(pipelines)}, stages ${stages}`);

    const users = await all('users', (cursor) => askSource(open, 'users', { cursor, params: {} }));
    say(`users: ${items(users)}`);

    await sleep(source.pace.minIntervalMs);
    const files = await askSource(open, 'files', { cursor: null, params: {} });
    if (files.ok) say(`files, first page: ${files.value.items.length}`);
    else failed('files', files.code);

    expect(failures).toEqual([]);
  }, 600_000);
});
