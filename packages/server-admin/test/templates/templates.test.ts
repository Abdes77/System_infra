// `templates.*` of the staff API (step S072): the library, a template's draft, publishing a new
// immutable version and the versions list with its author and the tenants that pin each version.
// `support` reads; only `owner` writes. Every write is audited; publishing changes no tenant.
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import { seedTemplate, templatesDir } from '../../../../tools/seed/templates.mjs';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';

const app = staffApp();
const unique = (prefix: string): string =>
  `${prefix}${crypto.randomUUID().replaceAll('-', '').slice(0, 10)}`;

interface Summary {
  id: string;
  key: string;
  name: string;
  latestVersion: number | null;
  draftOpen: boolean;
}
interface Draft {
  templateId: string;
  version: number;
  baseVersion: number | null;
  open: boolean;
  doc: { objects: { id: string; kind: string; key: string }[] };
  issues: { path: string; code: string }[];
}
interface Versions {
  versions: {
    version: number;
    publishedAt: string | null;
    publishedBy: string | null;
    author: string | null;
    pinnedBy: number;
  }[];
}

const typeOp = (id: string, key: string) => ({
  op: 'add',
  object: {
    id,
    kind: 'record_type',
    key,
    body: { name: { en: 'Thing' }, pluralName: { en: 'Things' }, storage: 'json' },
  },
});
const fieldOp = (id: string, type: string, key: string) => ({
  op: 'add',
  object: {
    id,
    kind: 'field',
    key,
    body: { typeId: type, name: { en: 'Name' }, type: 'text', order: 10 },
  },
});

describe('templates', () => {
  let owner: StaffTestSession;
  let support: StaffTestSession;

  beforeAll(async () => {
    owner = await signInStaff('owner');
    support = await signInStaff('support');
  });

  const call = (session: StaffTestSession, name: string, input?: unknown) =>
    app.call(`templates.${name}`, input, session.cookie);
  const make = async (): Promise<Summary> => {
    const key = unique('t_').slice(0, 20);
    const res = await call(owner, 'create', { key, name: `Template ${key}` });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    return res.data as Summary;
  };
  const audit = (target: string) =>
    withConn('migrator', 'platform', (c) =>
      c.query(
        'select action, staff_id::text as staff from platform.staff_audit where target = $1',
        [target],
      ),
    );

  it('creates a template, lists it without versions and refuses a duplicate or bad key', async () => {
    const made = await make();
    const listed = (await call(owner, 'list')).data as { templates: Summary[] };
    expect(listed.templates.find((t) => t.id === made.id)).toMatchObject({
      key: made.key,
      latestVersion: null,
      draftOpen: false,
    });
    expect((await call(owner, 'get', { templateId: made.id })).data).toMatchObject({ id: made.id });

    const again = await call(owner, 'create', { key: made.key, name: 'Again' });
    expect(again.status).toBe(422);
    expect(JSON.stringify(again.data)).toContain('duplicate_key');
    const bad = await call(owner, 'create', { key: 'Not A Key', name: 'Bad' });
    expect(bad.status).toBe(422);
    expect(JSON.stringify(bad.data)).toContain('invalid_key');

    // The store's row and the request's row, both from the owner, both in the same transaction.
    const actions = (await audit(`template:${made.id}`)).map((r) => r.action).sort();
    expect(actions).toEqual(['template.create', 'templates.create']);
  });

  it('answers 422 for an id that is none and 404 for a template that does not exist', async () => {
    for (const name of ['get', 'draftGet', 'versions', 'publish']) {
      const res = await call(owner, name, { templateId: 'x' });
      expect(res.status, name).toBe(422);
      expect(JSON.stringify(res.data)).toContain('invalid_id');
    }
    const templateId = newId();
    for (const name of ['get', 'draftGet', 'versions', 'publish']) {
      const res = await call(owner, name, { templateId });
      expect(res.status, name).toBe(404);
    }
    const apply = await call(owner, 'draftApply', {
      templateId,
      draftRev: 0,
      ops: [typeOp(newId(), 'thing')],
    });
    expect(apply.status).toBe(404);
  });

  // Red at the time limit on a loaded machine: most likely F-KEEPER83-1 (autobuild/FINDINGS.md), `versions`
  // reads every active company of the shared database.
  it('edits the draft, then publishes it as version 1, then version 2 on top', async () => {
    const made = await make();
    const start = (await call(owner, 'draftGet', { templateId: made.id })).data as Draft;
    expect(start).toMatchObject({ open: false, version: 1, baseVersion: null });

    const type = newId();
    const applied = await call(owner, 'draftApply', {
      templateId: made.id,
      draftRev: 0,
      ops: [typeOp(type, 'thing'), fieldOp(newId(), type, 'name')],
    });
    expect(applied.status, JSON.stringify(applied.data)).toBe(200);
    expect(applied.data).toMatchObject({ open: true, version: 1 });
    const read = (await call(owner, 'draftGet', { templateId: made.id })).data as Draft;
    expect(read.open).toBe(true);
    expect(read.doc.objects.map((o) => o.key).sort()).toEqual(['name', 'thing']);
    expect(((await call(owner, 'get', { templateId: made.id })).data as Summary).draftOpen).toBe(
      true,
    );

    const first = await call(owner, 'publish', { templateId: made.id });
    expect(first.status, JSON.stringify(first.data)).toBe(200);
    expect(first.data).toEqual({ templateId: made.id, version: 1 });
    const after = (await call(owner, 'get', { templateId: made.id })).data as Summary;
    expect(after).toMatchObject({ latestVersion: 1, draftOpen: false });

    // The next draft starts as a copy of version 1 and is version 2.
    const second = (await call(owner, 'draftGet', { templateId: made.id })).data as Draft;
    expect(second).toMatchObject({ open: false, version: 2, baseVersion: 1 });
    expect(second.doc.objects).toHaveLength(2);
    await call(owner, 'draftApply', {
      templateId: made.id,
      draftRev: 1,
      ops: [fieldOp(newId(), type, 'phone')],
    });
    expect((await call(owner, 'publish', { templateId: made.id })).data).toEqual({
      templateId: made.id,
      version: 2,
    });

    const versions = (await call(owner, 'versions', { templateId: made.id })).data as Versions;
    expect(versions.versions.map((v) => v.version)).toEqual([2, 1]);
    for (const v of versions.versions) {
      expect(v.publishedAt).toMatch(/Z$/);
      expect(v.publishedBy).toBe(owner.staffId);
      expect(v.author).toBe(owner.roleKey);
      expect(v.pinnedBy).toBe(0);
    }
    // Version 1 is untouched by the publish of version 2.
    const rows = await withConn('migrator', 'platform', (c) =>
      c.query(
        `select version, jsonb_array_length(doc->'objects')::int as n from platform.template_versions
          where template_id = $1 order by version`,
        [made.id],
      ),
    );
    expect(rows).toEqual([
      { version: 1, n: 2 },
      { version: 2, n: 3 },
    ]);

    const actions = (await audit(`template:${made.id}`)).map((r) => r.action);
    expect(actions.filter((a) => a === 'templates.publish')).toHaveLength(2);
    expect(actions.filter((a) => a === 'template.publish')).toHaveLength(2);
    expect(actions.filter((a) => a === 'templates.draftApply')).toHaveLength(2);
  });

  it('refuses what the store refuses: a short key of a tenant, a missing draft, a draft with issues', async () => {
    const made = await make();
    const none = await call(owner, 'publish', { templateId: made.id });
    expect(none.status).toBe(409);
    expect(JSON.stringify(none.data)).toContain('no_draft');

    const reserved = await call(owner, 'draftApply', {
      templateId: made.id,
      draftRev: 0,
      ops: [typeOp(newId(), 'x_thing')],
    });
    expect(reserved.status).toBe(422);
    expect(JSON.stringify(reserved.data)).toContain('reserved_key');
    expect(((await call(owner, 'draftGet', { templateId: made.id })).data as Draft).open).toBe(
      false,
    );

    // A field of a type that does not exist is an issue of the draft, and blocks the publish.
    const orphan = await call(owner, 'draftApply', {
      templateId: made.id,
      draftRev: 0,
      ops: [fieldOp(newId(), newId(), 'lost')],
    });
    expect(orphan.status).toBe(200);
    expect((orphan.data as Draft).issues.length).toBeGreaterThan(0);
    const blocked = await call(owner, 'publish', { templateId: made.id });
    expect(blocked.status).toBe(422);
    const rows = await audit(`template:${made.id}`);
    expect(rows.map((r) => r.action)).not.toContain('templates.publish');
  });

  it('lets support read but not write, and writes nothing for it', async () => {
    const made = await make();
    expect((await call(support, 'list')).status).toBe(200);
    expect((await call(support, 'get', { templateId: made.id })).status).toBe(200);
    expect((await call(support, 'draftGet', { templateId: made.id })).status).toBe(200);
    expect((await call(support, 'versions', { templateId: made.id })).status).toBe(200);
    const before = (await audit(`template:${made.id}`)).length;
    expect((await call(support, 'create', { key: unique('t_'), name: 'No' })).status).toBe(403);
    const ops = { templateId: made.id, draftRev: 0, ops: [typeOp(newId(), 'thing')] };
    expect((await call(support, 'draftApply', ops)).status).toBe(403);
    expect((await call(support, 'publish', { templateId: made.id })).status).toBe(403);
    expect((await audit(`template:${made.id}`)).length).toBe(before);
  });

  it('counts the tenants that pin each version, and publishing changes none of them', async () => {
    // A plan of its own: another file may seed the features of a shared one between the two reads.
    const planKey = unique('plan_').slice(0, 20);
    await withConn('migrator', 'platform', (c) =>
      c.query('insert into platform.plans (key, name) values ($1, $1)', [planKey]),
    );
    const actor = { userId: null, staffId: null, requestId: 'templates-tests' };
    await withConn('admin', 'platform', (conn) =>
      seedTemplate(conn, actor, join(templatesDir, 'crm')),
    );

    const subdomain = unique('t');
    const tenant = await app.call(
      'tenants.create',
      {
        name: `Company ${subdomain}`,
        subdomain,
        ownerEmail: `${unique('owner')}@example.test`,
        planKey,
      },
      owner.cookie,
    );
    expect(tenant.status, JSON.stringify(tenant.data)).toBe(200);
    const tenantId = (tenant.data as { id: string }).id;
    const detail = async () =>
      (await app.call('tenants.get', { tenantId }, owner.cookie)).data as {
        config: { version: number; pins: { templateId: string; version: number }[] };
      };
    const before = await detail();
    const pin = before.config.pins[0] as { templateId: string; version: number };

    const crm = (await call(owner, 'versions', { templateId: pin.templateId })).data as Versions;
    expect(crm.versions.find((v) => v.version === pin.version)?.pinnedBy).toBeGreaterThanOrEqual(1);

    // Another template gets a new version: the tenant's published configuration is the same.
    const made = await make();
    await call(owner, 'draftApply', {
      templateId: made.id,
      draftRev: 0,
      ops: [typeOp(newId(), 'thing')],
    });
    expect((await call(owner, 'publish', { templateId: made.id })).status).toBe(200);
    expect(await detail()).toEqual(before);
  });

  it('seeds one new template from several connections at once: one publishes, the others find it', async () => {
    // A copy of the CRM folder under a new id and key, so the template is new to the database,
    // as the CRM template is on a fresh CI database while several test files seed it.
    const folder = mkdtempSync(join(tmpdir(), 'seed-race-'));
    try {
      cpSync(join(templatesDir, 'crm'), folder, { recursive: true });
      const key = unique('seed_').slice(0, 20);
      writeFileSync(join(folder, 'template.json'), JSON.stringify({ id: newId(), key, name: key }));
      const actor = { userId: null, staffId: null, requestId: 'templates-tests' };
      const seeds = await Promise.allSettled(
        Array.from({ length: 6 }, () =>
          withConn('admin', 'platform', (conn) => seedTemplate(conn, actor, folder)),
        ),
      );
      expect(seeds.filter((r) => r.status === 'rejected')).toEqual([]);
      const results = seeds.map((r) => (r as PromiseFulfilledResult<unknown>).value);
      expect(results.filter((r) => (r as { published: boolean }).published)).toEqual([
        { key, published: true, version: 1 },
      ]);
      const versions = await withConn('migrator', 'platform', (c) =>
        c.query(
          `select v.version, v.status from platform.template_versions v
             join platform.templates t on t.id = v.template_id where t.key = $1`,
          [key],
        ),
      );
      expect(versions).toEqual([{ version: 1, status: 'published' }]);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
