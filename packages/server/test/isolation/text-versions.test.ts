// The words of the platform's own mails (TAB6S02, autobuild/SPEC.md Q43.603): what a tenant's
// process, the client role, may do with them. It reads the words in use through
// `platform_api.texts_in_use()` and reaches nothing else; temporary objects of its own change no
// answer (as TAB1 attack 10 of experiments.test.ts). No row is committed: every wording lies in a
// transaction that is rolled back.
import { newId } from '@erp/db/id';
import { withConn, withTempObjects } from '@erp/db/testing';
import { describe, expect, it } from 'vitest';

const DENIED = '42501';
const RUN = `k1${newId().replaceAll('-', '').slice(-12)}`;
const ASK = 'select * from platform_api.texts_in_use()';
/** The SQLSTATE a statement as `role` is refused with, or `answered`. */
const refusal = (role: 'client' | 'dispatch', target: 'platform' | 'tenant', text: string) =>
  withConn(role, target, (c) => c.query(text)).then(
    () => 'answered',
    (e: { code?: string }) => String(e.code ?? e),
  );

/** A wording of the caller's own, in temporary tables with the names of the true ones. */
const FORGED = [
  `create temporary table text_versions (id uuid, group_key text, texts jsonb)`,
  `create temporary table texts_in_use (group_key text, version_id uuid)`,
  `insert into pg_temp.text_versions values ('${newId()}', '${RUN}.forged', '{"k": {"en": "forged"}}')`,
  `insert into pg_temp.texts_in_use select group_key, id from pg_temp.text_versions`,
];
/** Types and functions that would break or change the answer when the function looked them up. */
const PLANTED = [
  `create type pg_temp.jsonb as enum ('forged')`,
  `create type pg_temp.uuid as enum ('forged')`,
  `create type pg_temp.text as enum ('forged')`,
  `create function pg_temp.texts_in_use()
     returns table (group_key pg_catalog.text, version_id pg_catalog.uuid, texts pg_catalog.jsonb)
     language plpgsql as $$ begin raise exception 'the caller''s texts_in_use()'; end $$`,
  `create function pg_temp.text_versions() returns pg_catalog.int4 language plpgsql
     as $$ begin raise exception 'the caller''s text_versions()'; end $$`,
  `create function pg_temp.jsonb(pg_catalog.text) returns pg_catalog.jsonb language plpgsql
     as $$ begin raise exception 'the caller''s jsonb()'; end $$`,
  `set local search_path = pg_temp, platform_api, pg_catalog`,
];

describe('the words of the platform’s mails, beside the client role', () => {
  it('temporary tables, types and functions of the caller’s own are not used by the function', async () => {
    await withTempObjects('client', 'platform', async (c) => {
      for (const text of [...FORGED, ...PLANTED]) await c.query(text);
      const answer = await c.attempt(ASK);
      if (!answer.ok) throw new Error(answer.message);
      // Of this run: another one may commit a wording in use at any moment.
      expect(answer.rows.filter((row) => String(row.group_key).startsWith(RUN))).toEqual([]);
      expect(JSON.stringify(answer)).not.toContain('forged');
      // The decoys are there: the caller gets them (PostgreSQL finds a function of the temporary
      // schema only when the schema is named).
      expect(await c.query('select group_key from texts_in_use')).toEqual([
        { group_key: `${RUN}.forged` },
      ]);
      const own = await c.attempt('select * from pg_temp.texts_in_use()');
      expect(own).toMatchObject({ ok: false, message: "the caller's texts_in_use()" });
    });
  }, 60_000);

  it('a wording in use is answered as stored, also beside the caller’s own objects', async () => {
    const id = newId();
    const texts = { [`${RUN}.subject`]: { en: 'The true words' } };
    await withTempObjects('admin', 'platform', async (c) => {
      await c.query(
        `insert into platform.text_versions (id, group_key, texts, sha256, origin, at)
         values ($1::uuid, $2, $3::text::jsonb, $4, 'staff', now())`,
        [id, `${RUN}.true`, JSON.stringify(texts), 'a'.repeat(64)],
      );
      await c.query(
        `insert into platform.texts_in_use (group_key, version_id, updated_at)
         values ($1, $2::uuid, now())`,
        [`${RUN}.true`, id],
      );
      for (const text of [...FORGED, ...PLANTED]) await c.query(text);
      const answer = await c.attempt(ASK);
      if (!answer.ok) throw new Error(answer.message);
      expect(answer.rows).toContainEqual({ group_key: `${RUN}.true`, version_id: id, texts });
      expect(JSON.stringify(answer.rows)).not.toContain('forged');
    });
  }, 60_000);

  it('no role but the two and the owner may call it, and nobody through PUBLIC', async () => {
    const rows = await withConn('migrator', 'platform', (c) =>
      c.query(
        `select p.oid::regprocedure::text as name,
                array(select r.rolname::text from pg_roles r
                       where not r.rolsuper and r.rolname not like 'pg\\_%'
                         and has_function_privilege(r.oid, p.oid, 'execute')
                       order by 1) as callers,
                exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x
                         where x.grantee = 0) as everybody
           from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'platform_api' and p.proname = 'texts_in_use'`,
      ),
    );
    expect(rows).toEqual([
      {
        name: 'platform_api.texts_in_use()',
        callers: ['erp_admin', 'erp_client', 'erp_migrator'],
        everybody: false,
      },
    ]);
    // And tried: the dispatcher, on the database that holds the platform's schemas in this run.
    // 3F000: with the databases apart there is no such schema.
    expect([DENIED, '3F000']).toContain(await refusal('dispatch', 'tenant', ASK));
  });

  it('the client role reads and writes neither table directly', async () => {
    for (const text of [
      'select 1 from platform.text_versions',
      'select texts from platform.text_versions',
      'select 1 from platform.texts_in_use',
      `insert into platform.text_versions (id, group_key, texts, sha256, origin, at)
       values ('${newId()}', '${RUN}', '{"k": {"en": "x"}}', '${'a'.repeat(64)}', 'staff', now())`,
      `insert into platform.texts_in_use (group_key, updated_at) values ('${RUN}', now())`,
      `update platform.text_versions set texts = '{"k": {"en": "x"}}'`,
      'update platform.texts_in_use set version_id = null',
      'delete from platform.text_versions',
      'delete from platform.texts_in_use',
      'truncate platform.texts_in_use, platform.text_versions',
    ]) {
      expect(await refusal('client', 'platform', text), text).toBe(DENIED);
    }
    expect(await refusal('client', 'platform', ASK)).toBe('answered');
    // All of these are refused at the schema already; so the rights on the tables from the catalog,
    // which also count what PUBLIC holds.
    const rows = await withConn('migrator', 'platform', (c) =>
      c.query(
        `select t, p from unnest(array['text_versions', 'texts_in_use']) t,
                unnest(array['select', 'insert', 'update', 'delete', 'truncate', 'references',
                             'trigger']) p
          where has_table_privilege('erp_client', 'platform.' || t, p)
             or case when p in ('select', 'insert', 'update', 'references')
                     then has_any_column_privilege('erp_client', 'platform.' || t, p) end`,
      ),
    );
    expect(rows).toEqual([]);
  });
});
