// The kinds of layer (track TIP8, docs/design/part-48.md 3.1, migration platform/4800):
// `platform.templates.kind` and what a version may hold by it, kept by triggers; and the two functions
// the app reads layers with. What the triggers refuse is tried as erp_admin, the role the template store
// writes with, in transactions that are rolled back. The rows the wrappers read are committed: they go
// through pools of their own. What the migration does to rows that were there is tried on tables of the
// shape before it, in a schema that is rolled back, so no other test file waits for a lock.
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import type { DbRole, Pin, SqlRunner } from '../src/contract.ts';
import { PlatformApiError, platformApi } from '../src/index.ts';
import { newTenantId as uuid, withConn } from '../src/testing.ts';

const RUN = Math.random().toString(36).slice(2, 10);
const CHECK = '23514';
const RESTRICT = '23001';
const LOCKED = '55P03';

type Kind = 'base' | 'module' | 'pack';
interface Version {
  version: number;
  status?: 'draft' | 'published';
  doc?: object;
  manifest?: object | null;
  pack?: object | null;
}

const text = (value: object | null | undefined): string | null =>
  value === null || value === undefined ? null : JSON.stringify(value);

/** A template of `kind` in the transaction or session of `c`; its id. */
async function template(c: SqlRunner, kind: Kind, key = `layer_${uuid()}`): Promise<string> {
  const id = uuid();
  await c.query(
    `insert into platform.templates (id, key, name, kind) values ($1::uuid, $2, 'Layer', $3)`,
    [id, key, kind],
  );
  return id;
}
const addVersion = (c: SqlRunner, id: string, v: Version) =>
  c.query(
    `insert into platform.template_versions
       (template_id, version, status, doc, manifest, pack, published_at)
     values ($1::uuid, $2::int, $3::text, $4::text::jsonb, $5::text::jsonb, $6::text::jsonb,
             case when $3::text = 'published' then now() end)`,
    [
      id,
      v.version,
      v.status ?? 'published',
      text(v.doc ?? { v: v.version }),
      text(v.manifest),
      text(v.pack),
    ],
  );

async function rolledBack<T>(role: DbRole, fn: (c: SqlRunner) => Promise<T>): Promise<T> {
  return withConn(role, 'platform', async (c) => {
    await c.query('begin');
    try {
      return await fn(c);
    } finally {
      await c.query('rollback');
    }
  });
}
/** 'accepted' or the SQLSTATE; what was refused is taken back, so the transaction goes on. */
async function attempt(c: SqlRunner, fn: () => Promise<unknown>): Promise<string> {
  await c.query('savepoint attempt');
  try {
    await fn();
    await c.query('release savepoint attempt');
    return 'accepted';
  } catch (error) {
    await c.query('rollback to savepoint attempt');
    return String((error as { code?: unknown }).code);
  }
}
const failure = (p: Promise<unknown>): Promise<unknown> =>
  p.then(
    () => 'resolved',
    (e: unknown) => (e instanceof PlatformApiError ? e.code : e),
  );

const MANIFEST = { key: 'alpha', rank: 10, words: false };
const WHEN = { when: { page: ['alpha'] } };
const PACK = { key: 'sample', words: { unit: { en: 'Unit' } } };
const fx = { base: '', module: '', pack: '', drafts: '', many: '' };
const keyOf = (name: string): string => `layer_${name}_${RUN}`;
const pin = (templateId: string, version = 1): Pin => ({ templateId, version });
const api = platformApi('client');
const said = async (pins: Pin[]) =>
  (await api.layer_versions(pins)).map((l) => [l.templateId, l.version]);

beforeAll(async () => {
  await withConn('migrator', 'platform', async (c) => {
    await c.query('begin');
    fx.base = await template(c, 'base', keyOf('base'));
    await addVersion(c, fx.base, { version: 1 });
    await addVersion(c, fx.base, { version: 2, manifest: WHEN });
    await addVersion(c, fx.base, { version: 3, status: 'draft' });
    fx.module = await template(c, 'module', keyOf('module'));
    await addVersion(c, fx.module, { version: 1, manifest: MANIFEST });
    fx.pack = await template(c, 'pack', keyOf('pack'));
    await addVersion(c, fx.pack, { version: 1, pack: PACK });
    fx.drafts = await template(c, 'module', keyOf('drafts'));
    await addVersion(c, fx.drafts, { version: 1, status: 'draft' });
    fx.many = await template(c, 'base', keyOf('many'));
    await c.query(
      `insert into platform.template_versions (template_id, version, status, doc, published_at)
       select $1::uuid, n, 'published', '{}', now() from generate_series(1, 41) n`,
      [fx.many],
    );
    await c.query('commit');
  });
});

describe('platform_api.layer_versions', () => {
  it('layer_versions: a base, a module and a pack in one call, each with what its kind brings', async () => {
    const at = { publishedAt: expect.any(Date), version: 1, doc: { v: 1 } };
    expect(await api.layer_versions([pin(fx.base), pin(fx.module), pin(fx.pack)])).toEqual([
      { ...at, templateId: fx.base, key: keyOf('base'), kind: 'base', manifest: null, pack: null },
      {
        ...at,
        templateId: fx.module,
        key: keyOf('module'),
        kind: 'module',
        manifest: MANIFEST,
        pack: null,
      },
      { ...at, templateId: fx.pack, key: keyOf('pack'), kind: 'pack', manifest: null, pack: PACK },
    ]);
  });

  it('layer_versions: a draft is absent', async () => {
    expect(await said([pin(fx.base, 3), pin(fx.drafts), pin(fx.base, 2)])).toEqual([[fx.base, 2]]);
  });

  it('layer_versions: an unknown template or version is absent', async () => {
    const pins = [pin(uuid()), pin(fx.base, 9), pin(fx.base, 0), pin(fx.base, -1), pin(fx.module)];
    expect(await said(pins)).toEqual([[fx.module, 1]]);
    expect(await said([])).toEqual([]);
  });

  it('layer_versions: the same pin twice gives one row, however its id is written', async () => {
    const pins = [pin(fx.base), pin(fx.module), pin(fx.base.toUpperCase()), pin(fx.base)];
    const rows = await withConn('client', 'platform', (c) =>
      c.query('select version from platform_api.layer_versions($1::text::jsonb)', [
        JSON.stringify(pins),
      ]),
    );
    expect(rows).toHaveLength(2);
    expect(await said(pins)).toEqual([
      [fx.base, 1],
      [fx.module, 1],
    ]);
  });

  it('layer_versions: 40 pins are answered whole', async () => {
    const pins = Array.from({ length: 40 }, (_, i) => pin(fx.many, i + 1));
    expect(await said(pins)).toEqual(pins.map((p) => [p.templateId, p.version]));
  });

  it('layer_versions: 41 pins are an error of its own, not a cut answer, the same one 41 times too', async () => {
    const pins = Array.from({ length: 41 }, (_, i) => pin(fx.many, i + 1));
    expect(await failure(api.layer_versions(pins))).toBe('TOO_MANY_PINS');
    expect(await failure(api.layer_versions(Array(41).fill(pin(fx.base))))).toBe('TOO_MANY_PINS');
  });

  /** The SQLSTATE and the text of the refusal of each raw argument (JSON text, or null). */
  const refusals = (raw: (string | null)[]) =>
    rolledBack('client', async (c) => {
      const out: string[] = [];
      for (const value of raw) {
        await c.query('savepoint attempt');
        try {
          await c.query('select * from platform_api.layer_versions($1::text::jsonb)', [value]);
          out.push('accepted');
        } catch (error) {
          const e = error as { code?: unknown; message?: unknown; detail?: unknown };
          out.push([e.code, e.message, e.detail].filter((x) => x !== undefined).join(' '));
          await c.query('rollback to savepoint attempt');
        }
      }
      return out;
    });
  const REFUSED = 'P0001 INVALID_PINS';

  it('layer_versions: what is no list of pins is refused with one fixed text', async () => {
    const id = fx.base;
    const raw = [
      null,
      'null',
      '{}',
      '"pins"',
      '7',
      JSON.stringify(pin(id)),
      '[null]',
      '[[]]',
      '["x"]',
      '[{}]',
      JSON.stringify([{ templateId: id }]),
      JSON.stringify([{ version: 1 }]),
      JSON.stringify([{ templateId: id, version: null }]),
      JSON.stringify([{ templateId: id, version: '1' }]),
      JSON.stringify([{ templateId: id, version: 1.5 }]),
      JSON.stringify([{ templateId: id, version: true }]),
      `[{"templateId":"${id}","version":2147483648}]`,
      `[{"templateId":"${id}","version":1e400}]`,
      JSON.stringify([{ templateId: id, version: 1, tenantId: uuid() }]),
      JSON.stringify([pin(id), { templateId: id }]),
    ];
    expect(await refusals(raw)).toEqual(raw.map(() => REFUSED));
  });

  it('layer_versions: an id that is no uuid is refused, and the text repeats nothing of it', async () => {
    const ids: unknown[] = [
      'secret-text',
      '',
      ` ${fx.base}`,
      `${fx.base}\n`,
      `{${fx.base}}`,
      fx.base.replaceAll('-', ''),
      `${fx.base}0`,
      7,
      null,
    ];
    const raw = ids.map((templateId) => JSON.stringify([{ templateId, version: 1 }]));
    expect(await refusals(raw)).toEqual(raw.map(() => REFUSED));
  });

  it('layer_versions: an id no JSON text of the database can hold is refused with the same fixed text', async () => {
    for (const id of ['secret\u0000text', 'secret\ud800text', 'secret-text']) {
      const error = await api.layer_versions([pin(fx.base), pin(id)]).then(
        () => 'resolved',
        (e: unknown) => e,
      );
      expect(error).toBeInstanceOf(PlatformApiError);
      expect((error as PlatformApiError).code).toBe('INVALID_PINS');
      expect(JSON.stringify([String(error), error])).not.toContain('secret');
    }
  });

  it('layer_versions: the answer has the order asked for', async () => {
    const pins = [
      pin(fx.pack),
      pin(fx.many, 7),
      pin(fx.base, 2),
      pin(fx.many, 3),
      pin(fx.module),
      pin(fx.base),
    ];
    const want = pins.map((p) => [p.templateId, p.version]);
    expect(await said(pins)).toEqual(want);
    expect(await said([...pins].reverse())).toEqual([...want].reverse());
  });
});

describe('platform_api.latest_layer', () => {
  it('latest_layer: the newest published version, not the draft above it', async () => {
    const layer = await api.latest_layer(keyOf('base'));
    expect([layer?.templateId, layer?.version, layer?.doc]).toEqual([fx.base, 2, { v: 2 }]);
  });

  it('latest_layer: drafts only: no row', async () => {
    expect(await api.latest_layer(keyOf('drafts'))).toBeNull();
  });

  it('latest_layer: an unknown key: no row', async () => {
    expect(await api.latest_layer(keyOf('nobody'))).toBeNull();
  });

  it('latest_layer: the kind, the manifest and the pack, for the client and the admin role', async () => {
    for (const role of ['client', 'admin'] as const) {
      const got = [];
      for (const name of ['base', 'module', 'pack']) {
        const layer = await platformApi(role).latest_layer(keyOf(name));
        got.push([layer?.kind, layer?.manifest, layer?.pack]);
      }
      expect(got, role).toEqual([
        ['base', WHEN, null],
        ['module', MANIFEST, null],
        ['pack', null, PACK],
      ]);
    }
  });
});

describe('what a version may hold by the kind of its template', () => {
  it('kept apart: a pack document on a module or a base is refused, a draft too', async () => {
    await rolledBack('admin', async (c) => {
      for (const kind of ['module', 'base'] as const) {
        const id = await template(c, kind);
        const manifest = kind === 'module' ? MANIFEST : null;
        const put = (v: Partial<Version>) =>
          attempt(c, () => addVersion(c, id, { version: 1, manifest, pack: PACK, ...v }));
        expect(await put({}), kind).toBe(CHECK);
        expect(await put({ status: 'draft' }), kind).toBe(CHECK);
      }
    });
  });

  it('kept apart: a manifest on a pack is refused, a draft too', async () => {
    await rolledBack('admin', async (c) => {
      const id = await template(c, 'pack');
      const put = (v: Partial<Version>) =>
        attempt(c, () => addVersion(c, id, { version: 1, manifest: MANIFEST, ...v }));
      expect(await put({ pack: PACK })).toBe(CHECK);
      expect(await put({ status: 'draft' })).toBe(CHECK);
    });
  });

  // For a module and a pack alike: a draft may lack it, publishing may not, a JSON null is none.
  const needs = (kind: 'module' | 'pack', column: 'manifest' | 'pack', value: object) =>
    rolledBack('admin', async (c) => {
      const id = await template(c, kind);
      expect(await attempt(c, () => addVersion(c, id, { version: 1 }))).toBe(CHECK);
      expect(
        await attempt(c, () => addVersion(c, id, { version: 1, status: 'draft' })),
        'a draft may lack it',
      ).toBe('accepted');
      const publish = (set = '') =>
        attempt(c, () =>
          c.query(
            `update platform.template_versions
                set status = 'published', published_at = now()${set}
              where template_id = $1::uuid and version = 1`,
            [id],
          ),
        );
      expect(await publish()).toBe(CHECK);
      expect(await publish(`, ${column} = 'null'::jsonb`), 'a JSON null is none').toBe(CHECK);
      expect(await publish(`, ${column} = '${JSON.stringify(value)}'::jsonb`)).toBe('accepted');
    });

  it('kept apart: a module is not published without its manifest', () =>
    needs('module', 'manifest', MANIFEST));

  it('kept apart: a pack is not published without its pack document', () =>
    needs('pack', 'pack', PACK));

  it('kept apart: a base may have a manifest and need not', async () => {
    await rolledBack('admin', async (c) => {
      const id = await template(c, 'base');
      expect(await attempt(c, () => addVersion(c, id, { version: 1 }))).toBe('accepted');
      const withWhen = { version: 2, manifest: WHEN };
      expect(await attempt(c, () => addVersion(c, id, withWhen))).toBe('accepted');
    });
  });

  it('kept apart: the kind changes before the first published version only, and one publishing at that moment is waited for', async () => {
    const become = (c: SqlRunner, id: string, kind: string) =>
      attempt(c, () =>
        c.query('update platform.templates set kind = $2 where id = $1::uuid', [id, kind]),
      );
    await rolledBack('admin', async (c) => {
      const id = await template(c, 'base');
      expect(await become(c, id, 'other')).toBe(CHECK);
      await addVersion(c, id, { version: 1, status: 'draft', manifest: MANIFEST });
      expect(await become(c, id, 'module')).toBe('accepted');
      expect(await become(c, id, 'pack'), 'its draft holds a manifest').toBe(CHECK);
      await c.query(
        `update platform.template_versions set status = 'published', published_at = now()
          where template_id = $1::uuid`,
        [id],
      );
      expect(await become(c, id, 'base')).toBe(RESTRICT);
      expect(await become(c, id, 'module'), 'the kind it has').toBe('accepted');
      const same = `insert into platform.templates (id, key, name, kind)
        select $2::uuid, key, 'Same key', 'pack' from platform.templates where id = $1::uuid`;
      const twice = await attempt(c, () => c.query(same, [id, uuid()]));
      expect(twice, 'a key is unique over all kinds').toBe('23505');
    });
    // `drafts` is a module with a draft only: one session publishes a version of it, another one
    // changes its kind before the first has ended.
    await rolledBack('admin', async (publisher) => {
      await addVersion(publisher, fx.drafts, { version: 2, manifest: MANIFEST });
      await rolledBack('admin', async (c) => {
        await c.query(`set local lock_timeout = '100ms'`);
        expect(await become(c, fx.drafts, 'base')).toBe(LOCKED);
      });
    });
  });

  it('kept apart: a published version refuses a change of its manifest and its pack document', async () => {
    await rolledBack('admin', async (c) => {
      const change = (id: string, set: string) =>
        attempt(c, () =>
          c.query(
            `update platform.template_versions set ${set}
              where template_id = $1::uuid and version = 1`,
            [id],
          ),
        );
      const other = `'{"other": true}'::jsonb`;
      expect(await change(fx.module, `manifest = ${other}`)).toBe(RESTRICT);
      expect(await change(fx.module, 'manifest = null')).toBe(RESTRICT);
      expect(await change(fx.module, `pack = ${other}`)).toBe(RESTRICT);
      expect(await change(fx.pack, `pack = ${other}`)).toBe(RESTRICT);
      expect(await change(fx.pack, 'pack = null')).toBe(RESTRICT);
      expect(await change(fx.base, `manifest = ${other}`), 'a base that had none').toBe(RESTRICT);
    });
  });
});

describe('the rows from before the migration', () => {
  const NAME = '4800_template_layers.sql';
  const FILE = new URL(`../migrations/platform/${NAME}`, import.meta.url);
  const SCHEMA = `layers_${RUN}`;
  /** SQL on `platform` and `platform_api`, turned to the schema of this file. */
  const here = (sql: string): string =>
    sql.replaceAll('platform_api', `${SCHEMA}_api`).replace(/\bplatform\b/g, SCHEMA);

  /**
   * The two tables and `template_version` as they were, with `crm` published as a build from before
   * writes it; then the file of the migration runs. `fn` gets the answer of before.
   */
  const migrated = (fn: (c: SqlRunner, id: string, before: unknown) => Promise<void>) =>
    rolledBack('migrator', async (c) => {
      const run = (sql: string) => c.query(here(sql));
      const [old = {}] = await c.query(
        `select pg_get_functiondef('platform_api.template_version(uuid, int)'::regprocedure) as def`,
      );
      await run('create schema platform');
      await run('create schema platform_api');
      await run(`create table platform.templates
        (id uuid primary key, key text not null unique, name text not null)`);
      await run(`create table platform.template_versions
        (template_id uuid not null references platform.templates (id), version int not null,
         status text not null default 'draft', doc jsonb not null, published_at timestamptz,
         published_by uuid, primary key (template_id, version))`);
      await run(String(old.def));
      const id = uuid();
      await c.query(
        here(`insert into platform.templates (id, key, name) values ($1::uuid, 'crm', 'CRM')`),
        [id],
      );
      await c.query(
        here(`insert into platform.template_versions (template_id, version, status, doc, published_at)
              values ($1::uuid, 1, 'published', '{"objects": [1]}', now())`),
        [id],
      );
      const answer = () =>
        c.query(here('select * from platform_api.template_version($1::uuid, 1)'), [id]);
      const before = await answer();
      // The file as it is, statement after statement in one call, as the runner sends it.
      await run(`do $run$ begin execute $file$${readFileSync(FILE, 'utf8')}$file$; end $run$`);
      await fn(c, id, before);
      expect(await answer()).toEqual(before);
    });

  it('existing rows: crm is a base, offered to staff, not archived, without manifest and pack', async () => {
    await migrated(async (c, id) => {
      const rows = await c.query(
        here(`select t.key, t.kind, t.archived_at, t.offered_to, v.manifest, v.pack
                from platform.templates t join platform.template_versions v on v.template_id = t.id
               where t.id = $1::uuid`),
        [id],
      );
      expect(rows).toEqual([
        {
          key: 'crm',
          kind: 'base',
          archived_at: null,
          offered_to: 'staff',
          manifest: null,
          pack: null,
        },
      ]);
    });
  });

  it('existing rows: template_version answers the same row as before, and layer_versions the same document', async () => {
    await migrated(async (c, id, before) => {
      const doc = { objects: [1] };
      expect(before).toEqual([
        { template_id: id, key: 'crm', version: 1, doc, published_at: expect.any(Date) },
      ]);
      const [layer] = await c.query(
        here('select * from platform_api.layer_versions($1::text::jsonb)'),
        [JSON.stringify([pin(id)])],
      );
      expect(layer).toMatchObject({ template_id: id, key: 'crm', kind: 'base', doc });
    });
  });
});
