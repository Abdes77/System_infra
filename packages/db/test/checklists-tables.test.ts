// The tables of checklists (TPREP1S02, migrations 5000 to 5009; docs/design/part-50.md section 4),
// written by plain SQL as the two app roles inside a tenant context. The checks refuse a bad value;
// the triggers refuse every change of a published version and of a locked checklist with its answers,
// photos, earlier answers and reopenings, but for the removal, the two file ids that are set once and the
// version raise of a restore; a lock and a save at once never leave an answer written after the
// lock. A refusal of a trigger is its code; every other one is its SQLSTATE. The swap of a restore
// with the raise behind it is packages/server-admin/test/restore/checklists.test.ts.
import { describe, expect, it } from 'vitest';
import type { DbTarget, JsonObject, SqlRunner } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { newTenantId, pollUntil, purgeTenant, tenantDatabases, withConn } from '../src/testing.ts';
import { DENIED, insertSql, inTenant } from './contract/support.ts';
import { must, OK, outcome, put, setTenant } from './documents/support.ts';
import { tenantRows } from './tenant-rows.ts';

/** The first of `TABLES`: what belongs to a checklist, by its `checklist_id`. */
const PARTS = 6;
const CHECK = '23514';
const UNIQUE = '23505';
const NOT_NULL = '23502';
const FOREIGN = '23503';
const LOCKED = 'CHECKLIST_LOCKED';
const PUBLISHED = 'CHECKLIST_VERSION_PUBLISHED';
const AT = '2026-12-30T09:00:00Z';
const HASH = 'a1'.repeat(32);
/** Children before what they refer to: the order in which the app has to delete them. */
const TABLES = [
  'checklist_subjects',
  'checklist_answers',
  'checklist_answer_history',
  'checklist_photos',
  'checklist_reopenings',
  'checklist_reports',
  'checklists',
  'checklist_template_versions',
  'checklist_templates',
  'preparation_erasures',
];
const APP_ROLES = ['client', 'admin'] as const;
type AppRole = (typeof APP_ROLES)[number];

/** Runs `fn` with a new tenant set, in every tenant database; rolled back. */
async function everywhere(
  role: AppRole,
  fn: (c: SqlRunner, tenant: string) => Promise<void>,
): Promise<void> {
  for (const { target } of tenantDatabases()) {
    const tenant = newTenantId();
    await inTenant(role, target, tenant, (c) => fn(c, tenant));
  }
}

/** For cases that need committed rows: what `fn` commits for the tenant is purged afterwards. */
async function committed(fn: (tenant: string, target: DbTarget) => Promise<void>): Promise<void> {
  for (const { target } of tenantDatabases()) {
    const tenant = newTenantId();
    try {
      await fn(tenant, target);
    } finally {
      await purgeTenant(tenant);
    }
  }
}

/** The factory's row of `table` with `over` set on it, after the rows it depends on. */
async function withParents(
  c: SqlRunner,
  table: string,
  tenant: string,
  over: JsonObject = {},
): Promise<JsonObject> {
  const make = tenantRows[table];
  if (make === undefined) throw new Error(`no row factory for ${table}`);
  const { row, parents = [] } = make(tenant);
  for (const p of parents) await put(c, p.table, p.row);
  return { ...row, ...over };
}
const tryPut = (c: SqlRunner, table: string, row: JsonObject): Promise<string> => {
  const { text, params } = insertSql(table, row);
  return outcome(c, text, params);
};

interface Seeded {
  template: string;
  version: string;
  checklist: string;
  photo: string;
  earlier: string;
  reopening: string;
}
const LOCK = `update tenant.checklists
   set state = 'complete', completed_at = now(), locked_at = now(),
       locked_by_type = gen_random_uuid(), locked_by_id = gen_random_uuid(), version = version + 1
 where id = $1::uuid`;

const answerRow = (
  tenant: string,
  checklist: string,
  item: string,
  over: JsonObject = {},
): JsonObject => ({
  tenant_id: tenant,
  checklist_id: checklist,
  item_key: item,
  state: 'ok',
  answered_by: newId(),
  answered_at: AT,
  version: 2,
  ...over,
});
const photoRow = (tenant: string, checklist: string): JsonObject => ({
  tenant_id: tenant,
  id: newId(),
  checklist_id: checklist,
  item_key: 'front',
  file_id: newId(),
  position: 0,
  added_by: newId(),
});
const earlierRow = (tenant: string, checklist: string): JsonObject => ({
  tenant_id: tenant,
  id: newId(),
  checklist_id: checklist,
  item_key: 'tyres',
  answer_version: 2,
  value: 'three millimetres',
  answered_by: newId(),
  answered_at: AT,
  why: 'replaced',
});
const reopeningRow = (tenant: string, checklist: string): JsonObject => ({
  tenant_id: tenant,
  id: newId(),
  checklist_id: checklist,
  checklist_version: 3,
  reason: 'A tyre was left out',
  reopened_by: newId(),
});

/**
 * A published version and a checklist of it, version 4, with two answers, an earlier answer, a photo,
 * a reopening, a subject and a report. It is locked afterwards unless `open`.
 */
async function seed(c: SqlRunner, tenant: string, open = false): Promise<Seeded> {
  const template = newId();
  const version = newId();
  const checklist = newId();
  await put(c, 'checklist_templates', {
    tenant_id: tenant,
    id: template,
    name: { en: 'Arrival check' },
    live_version_id: version,
  });
  await put(c, 'checklist_template_versions', {
    tenant_id: tenant,
    id: version,
    template_id: template,
    number: 1,
    doc: { format: 1, sections: [] },
    sha256: HASH,
    published_at: AT,
    published_by: newId(),
  });
  await put(c, 'checklists', {
    tenant_id: tenant,
    id: checklist,
    template_version_id: version,
    title: 'Arrival check',
    version: 4,
  });
  await put(c, 'checklist_answers', answerRow(tenant, checklist, 'tyres', { version: 3 }));
  await put(
    c,
    'checklist_answers',
    answerRow(tenant, checklist, 'keys', {
      state: null,
      value: 'two',
      note: 'One is a spare',
      rival: { value: 'one' },
      version: 4,
    }),
  );
  const photo = photoRow(tenant, checklist);
  await put(c, 'checklist_photos', photo);
  const earlier = earlierRow(tenant, checklist);
  await put(c, 'checklist_answer_history', earlier);
  const reopening = reopeningRow(tenant, checklist);
  await put(c, 'checklist_reopenings', reopening);
  await put(c, 'checklist_subjects', {
    tenant_id: tenant,
    type_id: newId(),
    record_id: newId(),
    checklist_id: checklist,
  });
  await put(c, 'checklist_reports', {
    tenant_id: tenant,
    id: newId(),
    checklist_id: checklist,
    checklist_version: 4,
    user_id: newId(),
    perm_version: 1,
    lang: 'en',
    expires_at: '2030-01-01T00:00:00Z',
  });
  if (!open) await must(c, LOCK, [checklist]);
  return {
    ...{ template, version, checklist, photo: String(photo.id) },
    ...{ earlier: String(earlier.id), reopening: String(reopening.id) },
  };
}

/** The setting of a removal, for the rest of the transaction. */
const removal = (c: SqlRunner, value = 'on') =>
  c.query(`select set_config('erp.checklist_removal', $1, true)`, [value]);

/** The tenant's rows per table, as text without the order. */
async function contents(c: SqlRunner): Promise<Record<string, string[]>> {
  const out: Record<string, string[]> = {};
  for (const table of TABLES) {
    const rows = await c.query<{ row: string }>(
      `select to_jsonb(t)::text as row from tenant.${table} t order by 1`,
    );
    out[table] = rows.map((r) => r.row);
  }
  return out;
}

type Statement = [what: string, text: string, params: unknown[]];
const inserting = (what: string, table: string, row: JsonObject): Statement => {
  const { text, params } = insertSql(table, row);
  return [what, text, params];
};
/** What nobody may do to what belongs to a locked checklist, an update of the history aside. */
function partWrites(tenant: string, s: Seeded): Statement[] {
  const answers = 'tenant.checklist_answers';
  const again = insertSql('checklist_answers', answerRow(tenant, s.checklist, 'tyres'));
  return [
    inserting('a new answer', 'checklist_answers', answerRow(tenant, s.checklist, 'lights')),
    [
      'an answer by upsert',
      `${again.text} on conflict (tenant_id, checklist_id, item_key) do update set note = 'x'`,
      again.params,
    ],
    ['a note', `update ${answers} set note = 'x' where checklist_id = $1`, [s.checklist]],
    ['a value', `update ${answers} set value = '"x"' where checklist_id = $1`, [s.checklist]],
    ['no change', `update ${answers} set note = note where checklist_id = $1`, [s.checklist]],
    ['an answer gone', `delete from ${answers} where checklist_id = $1`, [s.checklist]],
    inserting('a new photo', 'checklist_photos', photoRow(tenant, s.checklist)),
    [
      'a photo set aside',
      `update tenant.checklist_photos set set_aside_at = now(), set_aside_reason = 'blurred'
        where id = $1`,
      [s.photo],
    ],
    [
      'another file',
      'update tenant.checklist_photos set file_id = gen_random_uuid() where id = $1',
      [s.photo],
    ],
    ['a photo gone', 'delete from tenant.checklist_photos where id = $1', [s.photo]],
    inserting(
      'an earlier answer added',
      'checklist_answer_history',
      earlierRow(tenant, s.checklist),
    ),
    [
      'an earlier answer gone',
      'delete from tenant.checklist_answer_history where id = $1',
      [s.earlier],
    ],
    inserting('a reopening added', 'checklist_reopenings', reopeningRow(tenant, s.checklist)),
    ['a reopening gone', 'delete from tenant.checklist_reopenings where id = $1', [s.reopening]],
  ];
}

describe('the rows of the checklist tables', () => {
  it.each(APP_ROLES)('take the row of each factory, as %s', async (role) => {
    await everywhere(role, async (c, tenant) => {
      for (const table of TABLES) {
        expect(await tryPut(c, table, await withParents(c, table, tenant)), table).toBe(OK);
      }
    });
  });

  const complete = { state: 'complete', completed_at: AT };
  const by = { locked_by_type: newId(), locked_by_id: newId() };
  const published = { number: 1, sha256: HASH, published_at: AT };
  // `{"a": "..."}` is 9 bytes around the text, `"..."` is 2.
  const sized = (bytes: number): JsonObject => ({ a: 'x'.repeat(bytes - 9) });
  const text = (bytes: number) => 'x'.repeat(bytes - 2);
  const bad: [table: string, constraint: string, over: JsonObject][] = [
    ['checklist_templates', 'name_object', { name: 'Arrival check' }],
    ['checklist_templates', 'name_size', { name: sized(65_537) }],
    ['checklist_templates', 'origin_key_len', { origin_key: '' }],
    ['checklist_templates', 'origin_key_len', { origin_key: 'k'.repeat(201) }],
    ['checklist_templates', 'origin_sha256_check', { origin_sha256: 'A'.repeat(64) }],
    ['checklist_templates', 'version_min', { version: 0 }],
    ['checklist_template_versions', 'number_min', { ...published, number: 0 }],
    ['checklist_template_versions', 'doc_object', { doc: [] }],
    ['checklist_template_versions', 'doc_size', { doc: sized(409_601) }],
    ['checklist_template_versions', 'sha256_check', { ...published, sha256: HASH.slice(1) }],
    ['checklist_template_versions', 'published_check', { number: 1 }],
    ['checklist_template_versions', 'published_check', { sha256: HASH }],
    ['checklist_template_versions', 'published_check', { published_at: AT }],
    ['checklist_template_versions', 'published_check', { published_by: newId() }],
    ['checklists', 'title_len', { title: '' }],
    ['checklists', 'title_len', { title: 't'.repeat(201) }],
    ['checklists', 'state_check', { state: 'open' }],
    ['checklists', 'completed_check', { state: 'complete' }],
    ['checklists', 'completed_check', { completed_at: AT }],
    ['checklists', 'completed_check', { completed_by: newId() }],
    ['checklists', 'locked_check', { ...complete, locked_at: AT }],
    ['checklists', 'locked_check', { ...complete, ...by }],
    ['checklists', 'locked_check', { ...by, locked_at: AT }],
    ['checklists', 'report_check', { report_file_id: newId() }],
    ['checklists', 'version_min', { version: 0 }],
    ['checklist_answers', 'item_key_check', { item_key: 'Tyres' }],
    ['checklist_answers', 'item_key_check', { item_key: 'k'.repeat(41) }],
    ['checklist_answers', 'state_check', { state: 'good' }],
    ['checklist_answers', 'value_size', { value: text(32_769) }],
    ['checklist_answers', 'note_len', { note: 'n'.repeat(2001) }],
    ['checklist_answers', 'by_check', { link_id: newId() }],
    ['checklist_answers', 'rival_object', { rival: 'ok' }],
    ['checklist_answers', 'rival_size', { rival: sized(65_537) }],
    ['checklist_answers', 'version_min', { version: 0 }],
    ['checklist_photos', 'item_key_check', { item_key: '' }],
    ['checklist_photos', 'position_min', { position: -1 }],
    ['checklist_photos', 'by_check', { link_id: newId() }],
    ['checklist_photos', 'set_aside_check', { set_aside_at: AT }],
    ['checklist_photos', 'set_aside_check', { set_aside_reason: 'blurred' }],
    ['checklist_photos', 'set_aside_check', { set_aside_by: newId() }],
    ['checklist_photos', 'set_aside_reason_len', { set_aside_at: AT, set_aside_reason: '' }],
    ['checklist_answer_history', 'item_key_check', { item_key: '1st' }],
    ['checklist_answer_history', 'answer_version_min', { answer_version: 0 }],
    ['checklist_answer_history', 'state_check', { state: 'good' }],
    ['checklist_answer_history', 'value_size', { value: text(32_769) }],
    ['checklist_answer_history', 'note_len', { note: 'n'.repeat(2001) }],
    ['checklist_answer_history', 'by_check', { link_id: newId() }],
    ['checklist_answer_history', 'why_check', { why: 'other' }],
    ['checklist_reopenings', 'checklist_version_min', { checklist_version: 0 }],
    ['checklist_reopenings', 'reason_len', { reason: '' }],
    ['checklist_reopenings', 'reason_len', { reason: 'r'.repeat(501) }],
    ['checklist_reports', 'checklist_version_min', { checklist_version: 0 }],
    ['checklist_reports', 'lang_len', { lang: '' }],
    ['checklist_reports', 'state_check', { state: 'queued' }],
    ['checklist_reports', 'error_len', { error: 'e'.repeat(61) }],
    ['checklist_reports', 'size_min', { size: -1 }],
    ['preparation_erasures', 'kind_check', { kind: 'unit' }],
    ['preparation_erasures', 'key_len', { key: '' }],
  ];
  it('refuse every bad value, each by its own check', async () => {
    await everywhere('client', async (c, tenant) => {
      for (const [table, constraint, over] of bad) {
        const row = await withParents(c, table, tenant, over);
        const { text: statement, params } = insertSql(table, row);
        await c.query('savepoint bad');
        const got = await c.query(statement, params).then(
          () => 'stored',
          (e: unknown) => {
            const { code, constraint_name } = e as { code?: string; constraint_name?: string };
            return { code, constraint_name };
          },
        );
        await c.query('rollback to savepoint bad');
        expect(got, `${table} ${constraint}`).toEqual({
          code: CHECK,
          constraint_name: `${table}_${constraint}`,
        });
      }
    });
  });

  it('take every state, kind and reason, and each size at its limit', async () => {
    const answers = ['ok', 'remark', 'fail', 'not_applicable', null];
    const erased = ['checklist', 'run', 'place', 'partner', 'address'];
    const good: [table: string, over: JsonObject][] = [
      ['checklist_templates', { name: sized(65_536), origin_key: 'k'.repeat(200) }],
      ['checklist_templates', { origin_key: 'neutral.arrival', origin_sha256: HASH }],
      ['checklist_template_versions', { ...published, doc: sized(409_600) }],
      ['checklists', { title: 't'.repeat(200) }],
      ['checklists', complete],
      ['checklists', { ...complete, completed_by: newId(), ...by, locked_at: AT }],
      ['checklists', { ...complete, ...by, locked_at: AT, report_file_id: newId() }],
      ...answers.map((state): [string, JsonObject] => ['checklist_answers', { state }]),
      ['checklist_answers', { item_key: 'k'.repeat(40), value: text(32_768) }],
      ['checklist_answers', { note: 'é'.repeat(2000), rival: sized(65_536) }],
      ['checklist_answers', { answered_by: null, link_id: newId() }],
      ['checklist_photos', { set_aside_at: AT, set_aside_reason: 'r'.repeat(2000) }],
      ['checklist_photos', { added_by: null, link_id: newId(), small_file_id: newId() }],
      ...['replaced', 'not_chosen', 'third'].map((why): [string, JsonObject] => [
        'checklist_answer_history',
        { why },
      ]),
      ['checklist_reopenings', { reason: 'é'.repeat(500) }],
      ...['making', 'done', 'failed'].map((state): [string, JsonObject] => [
        'checklist_reports',
        { state, error: 'e'.repeat(60), size: 0 },
      ]),
      ...erased.map((kind): [string, JsonObject] => ['preparation_erasures', { kind }]),
    ];
    await everywhere('client', async (c, tenant) => {
      for (const [table, over] of good) {
        const row = await withParents(c, table, tenant, over);
        expect(await tryPut(c, table, row), `${table} ${Object.keys(over)}`).toBe(OK);
      }
    });
  });

  it('take no JSON null as a value, and no answer without the number of its checklist', async () => {
    await everywhere('client', async (c, tenant) => {
      const s = await seed(c, tenant, true);
      const ids = [tenant, s.checklist];
      const answer = `insert into tenant.checklist_answers
          (tenant_id, checklist_id, item_key, value, answered_at, version)
        values ($1::uuid, $2::uuid, 'lights', 'null'::jsonb, now(), 2)`;
      expect(await outcome(c, answer, ids)).toBe(CHECK);
      const earlier = `insert into tenant.checklist_answer_history
          (tenant_id, id, checklist_id, item_key, answer_version, value, answered_at, why)
        values ($1::uuid, $3::uuid, $2::uuid, 'lights', 2, 'null'::jsonb, now(), 'replaced')`;
      expect(await outcome(c, earlier, [...ids, newId()])).toBe(CHECK);
      const { version: _, ...without } = answerRow(tenant, s.checklist, 'lights');
      expect(await tryPut(c, 'checklist_answers', without)).toBe(NOT_NULL);
    });
  });

  it('are unique: an origin, a number and a draft per template, a file per photo; in one tenant only', async () => {
    await everywhere('client', async (c, tenant) => {
      const s = await seed(c, tenant, true);
      const origin = { origin_key: 'neutral.arrival' };
      const template = () => withParents(c, 'checklist_templates', tenant, origin);
      expect(await tryPut(c, 'checklist_templates', await template())).toBe(OK);
      expect(await tryPut(c, 'checklist_templates', await template())).toBe(UNIQUE);
      const version = (over: JsonObject = {}): JsonObject => ({
        tenant_id: tenant,
        id: newId(),
        template_id: s.template,
        doc: { format: 1, sections: [] },
        ...over,
      });
      expect(await tryPut(c, 'checklist_template_versions', version(published))).toBe(UNIQUE);
      const second = version({ ...published, number: 2 });
      expect(await tryPut(c, 'checklist_template_versions', second)).toBe(OK);
      expect(await tryPut(c, 'checklist_template_versions', version())).toBe(OK);
      expect(await tryPut(c, 'checklist_template_versions', version())).toBe(UNIQUE);
      const photo = photoRow(tenant, s.checklist);
      expect(await tryPut(c, 'checklist_photos', photo)).toBe(OK);
      expect(await tryPut(c, 'checklist_photos', { ...photo, id: newId() })).toBe(UNIQUE);
      // Another tenant may have the same origin and the same file id.
      const other = newTenantId();
      await setTenant(c, other);
      const theirs = await seed(c, other, true);
      const same = await withParents(c, 'checklist_templates', other, origin);
      expect(await tryPut(c, 'checklist_templates', same)).toBe(OK);
      const theirPhoto = { ...photoRow(other, theirs.checklist), file_id: photo.file_id as string };
      expect(await tryPut(c, 'checklist_photos', theirPhoto)).toBe(OK);
    });
  });

  it('belong to a checklist that is there', async () => {
    await everywhere('client', async (c, tenant) => {
      for (const table of TABLES.slice(0, PARTS)) {
        const row = await withParents(c, table, tenant, { checklist_id: newId() });
        expect(await tryPut(c, table, row), table).toBe(FOREIGN);
      }
      const s = await seed(c, tenant, true);
      expect(await outcome(c, 'delete from tenant.checklists where id = $1', [s.checklist])).toBe(
        FOREIGN,
      );
    });
  });
});

describe('the catalog of the checklist tables', () => {
  it('no foreign key acts by itself: it would run as the owner, past the triggers', async () => {
    for (const { id, target } of tenantDatabases()) {
      const keys = await withConn('migrator', target, (c) =>
        c.query<{ name: string; on_delete: string; on_update: string }>(
          `select k.conname::text as name, k.confdeltype::text as on_delete,
                  k.confupdtype::text as on_update
             from pg_constraint k join pg_class c on c.oid = k.conrelid
            where k.contype = 'f' and c.relnamespace = 'tenant'::regnamespace
              and c.relname::text = any($1::text[])
            order by k.conname::text collate "C"`,
          [TABLES],
        ),
      );
      expect(keys, id).toEqual(
        [
          'checklist_answer_history_checklist_fkey',
          'checklist_answers_checklist_fkey',
          'checklist_photos_checklist_fkey',
          'checklist_reopenings_checklist_fkey',
          'checklist_reports_checklist_fkey',
          'checklist_subjects_checklist_fkey',
          'checklist_template_versions_template_fkey',
          'checklists_template_version_fkey',
        ].map((name) => ({ name, on_delete: 'a', on_update: 'a' })),
      );
    }
  });

  it('has the indexes the reads need', async () => {
    for (const { id, target } of tenantDatabases()) {
      const rows = await withConn('migrator', target, (c) =>
        c.query<{ name: string; def: string }>(
          `select indexname::text as name, indexdef::text as def from pg_indexes
            where schemaname = 'tenant' and tablename::text = any($1::text[])`,
          [TABLES],
        ),
      );
      const defs = Object.fromEntries(rows.map((r) => [r.name, r.def.replace(/^.* USING /, '')]));
      expect(defs, id).toEqual({
        checklist_templates_pkey: 'btree (tenant_id, id)',
        checklist_templates_origin_key:
          'btree (tenant_id, origin_key) WHERE (origin_key IS NOT NULL)',
        checklist_template_versions_pkey: 'btree (tenant_id, id)',
        checklist_template_versions_number_key: 'btree (tenant_id, template_id, number)',
        checklist_template_versions_draft_key:
          'btree (tenant_id, template_id) WHERE (published_at IS NULL)',
        checklists_pkey: 'btree (tenant_id, id)',
        checklists_template_version_idx: 'btree (tenant_id, template_version_id)',
        checklist_subjects_pkey: 'btree (tenant_id, type_id, record_id, checklist_id)',
        checklist_subjects_checklist_idx: 'btree (tenant_id, checklist_id)',
        checklist_answers_pkey: 'btree (tenant_id, checklist_id, item_key)',
        checklist_photos_pkey: 'btree (tenant_id, id)',
        checklist_photos_file_key: 'btree (tenant_id, file_id)',
        checklist_photos_checklist_idx: 'btree (tenant_id, checklist_id, "position", id)',
        checklist_answer_history_pkey: 'btree (tenant_id, id)',
        checklist_answer_history_item_idx: 'btree (tenant_id, checklist_id, item_key, at, id)',
        checklist_reopenings_pkey: 'btree (tenant_id, id)',
        checklist_reopenings_checklist_idx: 'btree (tenant_id, checklist_id, checklist_version)',
        checklist_reports_pkey: 'btree (tenant_id, id)',
        checklist_reports_checklist_idx: 'btree (tenant_id, checklist_id)',
        checklist_reports_expiry_idx: 'btree (tenant_id, expires_at)',
        preparation_erasures_pkey: 'btree (tenant_id, kind, key, at)',
      });
    }
  });
});

describe.each(APP_ROLES)('a published version, as %s', (role) => {
  it('is not changed, not taken back and not deleted, not even by a removal', async () => {
    await everywhere(role, async (c, tenant) => {
      const s = await seed(c, tenant);
      const where = `where id = '${s.version}'`;
      const table = 'tenant.checklist_template_versions';
      const before = await contents(c);
      for (const mark of ['off', 'on']) {
        await removal(c, mark);
        for (const statement of [
          `update ${table} set doc = '{"format": 1}' ${where}`,
          `update ${table} set number = 2 ${where}`,
          `update ${table} set doc = doc ${where}`,
          `update ${table} set published_at = null, published_by = null, number = null,
                  sha256 = null ${where}`,
          `delete from ${table} ${where}`,
        ]) {
          expect(await outcome(c, statement), `${mark}: ${statement}`).toBe(PUBLISHED);
        }
      }
      expect(await contents(c)).toEqual(before);
    });
  });

  it('comes from a draft, which is changed, published or deleted', async () => {
    await everywhere(role, async (c, tenant) => {
      const table = 'checklist_template_versions';
      const draft = await withParents(c, table, tenant);
      await put(c, table, draft);
      await must(c, `update tenant.${table} set doc = '{"format": 1}' where id = $1`, [draft.id]);
      const publish = `update tenant.${table} set number = 1, sha256 = $2, published_at = now()
                        where id = $1`;
      await must(c, publish, [draft.id, HASH]);
      expect(await outcome(c, publish, [draft.id, HASH])).toBe(PUBLISHED);
      const other = await withParents(c, table, tenant);
      await put(c, table, other);
      await must(c, `delete from tenant.${table} where id = $1`, [other.id]);
    });
  });
});

describe.each(APP_ROLES)('a locked checklist, as %s', (role) => {
  it('does not change and does not go', async () => {
    await everywhere(role, async (c, tenant) => {
      const s = await seed(c, tenant);
      const before = await contents(c);
      for (const set of [
        `title = 'x'`,
        'title = title',
        `state = 'draft', completed_at = null, locked_at = null, locked_by_type = null,
         locked_by_id = null`,
        `locked_at = now() + interval '1 day'`,
        'filler_id = gen_random_uuid()',
        'version = version - 1',
        `version = version + 1, title = 'x'`,
        `report_file_id = gen_random_uuid(), title = 'x'`,
        'report_file_id = gen_random_uuid(), version = version + 1',
      ]) {
        const text = `update tenant.checklists set ${set} where id = $1`;
        expect(await outcome(c, text, [s.checklist]), set).toBe(LOCKED);
      }
      const gone = 'delete from tenant.checklists where id = $1';
      expect(await outcome(c, gone, [s.checklist])).toBe(LOCKED);
      expect(await contents(c)).toEqual(before);
    });
  });

  it('keeps its answers, photos and earlier answers as they are', async () => {
    await everywhere(role, async (c, tenant) => {
      const s = await seed(c, tenant);
      const before = await contents(c);
      for (const [what, text, params] of partWrites(tenant, s)) {
        expect(await outcome(c, text, params), what).toBe(LOCKED);
      }
      expect(await contents(c)).toEqual(before);
    });
  });

  it('while it is open, all of that is done', async () => {
    await everywhere(role, async (c, tenant) => {
      const s = await seed(c, tenant, true);
      for (const [what, text, params] of partWrites(tenant, s)) {
        expect(await outcome(c, text, params), what).toBe(OK);
      }
      await must(c, `update tenant.checklists set title = 'x' where id = $1`, [s.checklist]);
    });
  });

  it('an answer or a photo moves neither to it nor from it', async () => {
    await everywhere(role, async (c, tenant) => {
      const locked = await seed(c, tenant);
      const open = await seed(c, tenant, true);
      for (const [from, to] of [
        [locked, open],
        [open, locked],
      ] as const) {
        for (const table of ['checklist_answers', 'checklist_photos']) {
          const text = `update tenant.${table} set checklist_id = $2 where checklist_id = $1`;
          expect(await outcome(c, text, [from.checklist, to.checklist]), table).toBe(LOCKED);
        }
      }
    });
  });

  it('a statement that changes the tenant while it runs gets past no trigger', async () => {
    await everywhere(role, async (c, tenant) => {
      const s = await seed(c, tenant);
      const other = newTenantId();
      const before = await contents(c);
      const switched = `set_config('app.tenant_id', $2, true)`;
      const answers = 'tenant.checklist_answers';
      const cases: [text: string, code: string][] = [
        [`update ${answers} set note = ${switched} where checklist_id = $1`, FOREIGN],
        [`delete from ${answers} where checklist_id = $1 and ${switched} is not null`, FOREIGN],
        [
          `update ${answers} set tenant_id = $3::uuid, note = ${switched} where checklist_id = $1`,
          DENIED,
        ],
        [
          `update tenant.checklists set tenant_id = $3::uuid, title = ${switched} where id = $1`,
          DENIED,
        ],
        [`delete from tenant.checklists where id = $1 and ${switched} is not null`, LOCKED],
        [
          `insert into ${answers} (tenant_id, checklist_id, item_key, note, answered_at, version)
           select tenant_id, id, 'lights', ${switched}, now(), 2 from tenant.checklists where id = $1`,
          DENIED,
        ],
      ];
      // Which condition runs first depends on the plan. By the index the row is found under its own
      // tenant and the trigger meets the change; read row by row the setting may change before row
      // security looks, and then the statement finds nothing. Neither changes a row.
      for (const [off, found] of [
        [['enable_seqscan', 'enable_bitmapscan'], true],
        [['enable_indexscan', 'enable_bitmapscan'], false],
      ] as const) {
        for (const plan of ['enable_seqscan', 'enable_indexscan', 'enable_bitmapscan']) {
          const value = (off as readonly string[]).includes(plan) ? 'off' : 'on';
          await c.query(`select set_config($1, $2, true)`, [plan, value]);
        }
        for (const [text, code] of cases) {
          const params = text.includes('$3') ? [s.checklist, other, other] : [s.checklist, other];
          const got = await outcome(c, text, params);
          if (found) expect(got, text).toBe(code);
          else expect([code, OK], text).toContain(got);
          await setTenant(c, tenant);
          expect(await contents(c), text).toEqual(before);
        }
      }
    });
  });

  it('gets its report and the small picture of a photo, each once and alone', async () => {
    await everywhere(role, async (c, tenant) => {
      const s = await seed(c, tenant);
      for (const [table, column, more, id] of [
        ['checklists', 'report_file_id', `title = 'x'`, s.checklist],
        ['checklist_photos', 'small_file_id', 'position = 9', s.photo],
      ] as const) {
        const set = (what: string) =>
          outcome(c, `update tenant.${table} set ${what} where id = $1`, [id]);
        expect(await set(`${column} = null`), column).toBe(LOCKED);
        expect(await set(`${column} = gen_random_uuid(), ${more}`), column).toBe(LOCKED);
        await must(c, `update tenant.${table} set ${column} = $2::uuid where id = $1`, [
          id,
          newId(),
        ]);
        expect(await set(`${column} = gen_random_uuid()`), column).toBe(LOCKED);
        expect(await set(`${column} = null`), column).toBe(LOCKED);
      }
    });
  });

  it('goes with all that belongs to it once the removal is marked, and changes under no mark', async () => {
    await everywhere(role, async (c, tenant) => {
      const s = await seed(c, tenant);
      const gone = 'delete from tenant.checklist_answers where checklist_id = $1';
      for (const value of ['', 'off', 'ON', 'true', '1']) {
        await removal(c, value);
        expect(await outcome(c, gone, [s.checklist]), value).toBe(LOCKED);
      }
      await removal(c);
      for (const [what, text, params] of partWrites(tenant, s)) {
        if (text.startsWith('delete')) continue;
        expect(await outcome(c, text, params), what).toBe(LOCKED);
      }
      const title = `update tenant.checklists set title = 'x' where id = $1`;
      expect(await outcome(c, title, [s.checklist])).toBe(LOCKED);
      for (const table of TABLES.slice(0, PARTS)) {
        await must(c, `delete from tenant.${table} where checklist_id = $1`, [s.checklist]);
      }
      await must(c, 'delete from tenant.checklists where id = $1', [s.checklist]);
    });
  });

  it('the mark of a removal ends with its transaction', async () => {
    await committed(async (tenant, target) => {
      const s = await inTenant(role, target, tenant, (c) => seed(c, tenant), true);
      const got = await withConn(role, target, async (c) => {
        await c.query('begin');
        await setTenant(c, tenant);
        await removal(c);
        await c.query('commit');
        await c.query('begin');
        await setTenant(c, tenant);
        const text = 'delete from tenant.checklist_answers where checklist_id = $1';
        const out = await outcome(c, text, [s.checklist]);
        await c.query('rollback');
        return out;
      });
      expect(got).toBe(LOCKED);
    });
  });
});

describe('the version raise of a restore on a locked checklist', () => {
  const RAISED = ['checklists', 'checklist_answers'];
  it('is done by the staff role, upwards and alone', async () => {
    await everywhere('admin', async (c, tenant) => {
      await seed(c, tenant);
      const set = (table: string, what: string) =>
        outcome(c, `update tenant.${table} set ${what} where tenant_id = $1`, [tenant]);
      const other = { checklists: `title = 'x'`, checklist_answers: `note = 'x'` };
      for (const table of RAISED) {
        const before = await contents(c);
        // The statement of `raiseVersions` (packages/server-admin/src/restore/versions.ts).
        expect(await set(table, 'version = 12'), table).toBe(OK);
        const raised = (before[table] ?? []).map((row) => ({ ...JSON.parse(row), version: 12 }));
        const after = await contents(c);
        const rows = (after[table] ?? []).map((row) => JSON.parse(row) as JsonObject);
        expect(rows, table).toHaveLength(raised.length);
        expect(rows, table).toEqual(expect.arrayContaining(raised));
        expect({ ...after, [table]: [] }).toEqual({ ...before, [table]: [] });
        expect(await set(table, 'version = 12'), table).toBe(LOCKED);
        expect(await set(table, 'version = 11'), table).toBe(LOCKED);
        const more = other[table as keyof typeof other];
        expect(await set(table, `version = 13, ${more}`), table).toBe(LOCKED);
      }
    });
  });

  it('is refused for the app', async () => {
    await everywhere('client', async (c, tenant) => {
      await seed(c, tenant);
      for (const table of RAISED) {
        const text = `update tenant.${table} set version = 12 where tenant_id = $1`;
        expect(await outcome(c, text, [tenant]), table).toBe(LOCKED);
      }
    });
  });
});

describe('a lock and a save at once', () => {
  /** Waits until each of the sessions waits for a lock. */
  const waiting = (target: DbTarget, pids: readonly number[], count: number) =>
    withConn('migrator', target, (c) =>
      pollUntil(async () => {
        if (pids.length < count) return undefined;
        const [row] = await c.query<{ blocked: boolean }>(
          `select bool_and(cardinality(pg_blocking_pids(p::int)) > 0) as blocked
             from unnest($1::text[]) p`,
          [pids.map(String)],
        );
        return row?.blocked;
      }),
    );
  const pidOf = async (c: SqlRunner): Promise<number> =>
    Number((await c.query('select pg_backend_pid() as pid'))[0]?.pid);

  /**
   * The checklist is being locked while the writes of `partWrites` come in, each in a session of its
   * own; the lock ends with `end`. Answers what each write got. The upsert stays out: it takes the
   * checklist before the answer and the plain updates here the other way round, so once a lock is
   * given up the two could wait for each other (the app locks the checklist first, always).
   */
  async function savesDuring(end: 'commit' | 'rollback', tenant: string, target: DbTarget) {
    const s = await inTenant('client', target, tenant, (c) => seed(c, tenant, true), true);
    const writes = partWrites(tenant, s).filter(([, text]) => !text.includes('on conflict'));
    const pids: number[] = [];
    return withConn('client', target, async (locker) => {
      await locker.query('begin');
      await setTenant(locker, tenant);
      await must(locker, LOCK, [s.checklist]);
      const saves = writes.map(([what, text, params]) =>
        withConn('client', target, async (c) => {
          await c.query('begin');
          await setTenant(c, tenant);
          pids.push(await pidOf(c));
          const got = await outcome(c, text, params);
          await c.query('rollback');
          return [what, got];
        }),
      );
      try {
        await waiting(target, pids, writes.length);
      } finally {
        await locker.query(end);
        await Promise.allSettled(saves);
      }
      return Promise.all(saves);
    });
  }

  it('the lock first: every save waits for it and is refused, no answer after the lock', async () => {
    await committed(async (tenant, target) => {
      const got = await savesDuring('commit', tenant, target);
      expect(got).toEqual(got.map(([what]) => [what, LOCKED]));
      expect(got.length).toBeGreaterThan(10);
    });
  });

  it('a lock that is given up lets the saves through', async () => {
    await committed(async (tenant, target) => {
      const got = await savesDuring('rollback', tenant, target);
      expect(got).toEqual(got.map(([what]) => [what, OK]));
    });
  });

  it('the save first: the lock waits for it and closes over its answer', async () => {
    await committed(async (tenant, target) => {
      const s = await inTenant('client', target, tenant, (c) => seed(c, tenant, true), true);
      const pids: number[] = [];
      const locked = await withConn('client', target, async (c) => {
        await c.query('begin');
        await setTenant(c, tenant);
        await put(c, 'checklist_answers', answerRow(tenant, s.checklist, 'lights'));
        const lock = inTenant(
          'client',
          target,
          tenant,
          async (locker) => {
            pids.push(await pidOf(locker));
            const [row] = await locker.query<{ answers: number }>(
              `with l as (${LOCK} returning id)
               select count(*)::int as answers from l`,
              [s.checklist],
            );
            const [seen] = await locker.query<{ n: number }>(
              `select count(*)::int as n from tenant.checklist_answers where checklist_id = $1`,
              [s.checklist],
            );
            return { locked: row?.answers, answers: seen?.n };
          },
          true,
        );
        try {
          await waiting(target, pids, 1);
        } finally {
          await c.query('commit');
          await Promise.allSettled([lock]);
        }
        return lock;
      });
      // The two of the seed and the one that was under way.
      expect(locked).toEqual({ locked: 1, answers: 3 });
      const late = await inTenant('client', target, tenant, (c) =>
        tryPut(c, 'checklist_answers', answerRow(tenant, s.checklist, 'radio')),
      );
      expect(late).toBe(LOCKED);
    });
  });

  it('two saves that write their answer before the number follow each other', async () => {
    await committed(async (tenant, target) => {
      const s = await inTenant('client', target, tenant, (c) => seed(c, tenant, true), true);
      const raise = 'update tenant.checklists set version = version + 1 where id = $1';
      const pids: number[] = [];
      const second = await withConn('client', target, async (c) => {
        await c.query('begin');
        await setTenant(c, tenant);
        await put(c, 'checklist_answers', answerRow(tenant, s.checklist, 'lights'));
        const other = inTenant(
          'client',
          target,
          tenant,
          async (d) => {
            pids.push(await pidOf(d));
            await put(d, 'checklist_answers', answerRow(tenant, s.checklist, 'radio'));
            return outcome(d, raise, [s.checklist]);
          },
          true,
        );
        try {
          await waiting(target, pids, 1);
          // With a shared lock on the checklist each would wait for the other here.
          await must(c, raise, [s.checklist]);
        } finally {
          await c.query('commit');
          await Promise.allSettled([other]);
        }
        return other;
      });
      expect(second).toBe(OK);
      const [row] = await inTenant('client', target, tenant, (c) =>
        c.query('select version from tenant.checklists where id = $1', [s.checklist]),
      );
      expect(row).toEqual({ version: 6 });
    });
  });
});

describe('what the app roles may do', () => {
  it.each(APP_ROLES)(
    'only add and read what was erased, earlier answers and reopenings, as %s',
    async (role) => {
      await everywhere(role, async (c, tenant) => {
        const s = await seed(c, tenant, true);
        const history = `update tenant.checklist_answer_history set note = 'x' where id = $1`;
        expect(await outcome(c, history, [s.earlier])).toBe(DENIED);
        const reopening = `update tenant.checklist_reopenings set reason = 'x' where id = $1`;
        expect(await outcome(c, reopening, [s.reopening])).toBe(DENIED);
        const table = 'preparation_erasures';
        const key = `k1:${HASH}`;
        const row = { tenant_id: tenant, kind: 'address', key, at: AT, by: newId() };
        expect(await tryPut(c, table, row)).toBe(OK);
        expect(await tryPut(c, table, row)).toBe(UNIQUE);
        // Erased, entered again and erased again: both times stay.
        expect(await tryPut(c, table, { ...row, at: '2026-12-31T09:00:00Z' })).toBe(OK);
        const [read] = await c.query(
          `select count(*)::int as n from tenant.${table} where key = $1`,
          [key],
        );
        expect(read).toEqual({ n: 2 });
        expect(await outcome(c, `update tenant.${table} set by = null`)).toBe(DENIED);
        await removal(c);
        expect(await outcome(c, `delete from tenant.${table}`)).toBe(DENIED);
      });
    },
  );

  it('a report is written, changed and deleted, also of a locked checklist', async () => {
    await everywhere('client', async (c, tenant) => {
      const s = await seed(c, tenant);
      await must(
        c,
        `update tenant.checklist_reports set state = 'done', finished_at = now(),
                file_id = gen_random_uuid(), size = 12 where checklist_id = $1`,
        [s.checklist],
      );
      await must(c, 'delete from tenant.checklist_reports where checklist_id = $1', [s.checklist]);
    });
  });
});

describe('the deletion of a company', () => {
  it('purge_tenant takes a published version and a locked checklist with all that belongs to it', async () => {
    for (const { id, target } of tenantDatabases()) {
      const [tenant, other] = [newTenantId(), newTenantId()];
      try {
        for (const t of [tenant, other]) {
          await inTenant(
            'client',
            target,
            t,
            async (c) => {
              await seed(c, t);
              await put(c, 'preparation_erasures', {
                tenant_id: t,
                kind: 'checklist',
                key: newId(),
                at: AT,
              });
            },
            true,
          );
        }
        const rows = (t: string) => inTenant('migrator', target, t, contents);
        const kept = await rows(other);
        for (const table of TABLES) {
          expect((await rows(tenant))[table]?.length, `${id}: ${table}`).toBeGreaterThan(0);
        }
        await purgeTenant(tenant);
        expect(await rows(tenant), id).toEqual(Object.fromEntries(TABLES.map((t) => [t, []])));
        expect(await rows(other), id).toEqual(kept);
      } finally {
        for (const t of [tenant, other]) await purgeTenant(t);
      }
    }
  });
});
