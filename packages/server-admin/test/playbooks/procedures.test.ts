// `staff.playbooks.*` (TKNW2S06, autobuild/SPEC.md Q37.23) through the staff API: the two lists,
// opening a generation, hand edits and publishing, every refusal by path and code, one audit row
// per write without document text, and who may call what. In a platform database of its own
// (`createScratchPlatform`): three generations are the limit over all segments, so a row of another
// test file would change the answers. No model is called: a generation is only opened here.
import { STAFF_ROLES } from '@erp/api-contract-admin';
import { authDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { COMPLETENESS_MINIMUMS, type PlaybookDocument } from '@erp/knowledge/playbooks';
import { modelHooks } from '@erp/server/adapters';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StaffAuditWriter } from '../../src/audit.ts';
import { type AdminTestApp, adminTestApp } from '../../src/testing.ts';
import { ROOFING_PLAYBOOK } from '../fixtures/playbooks/documents.ts';
import {
  createScratchPlatform,
  SCRATCH_TIMEOUT_MS,
  type ScratchPlatform,
} from '../staff-roles/scratch.ts';

const STAFF = newId();
/** A word of what the research is asked, which no answer and no audit row may hold. */
const BRIEF_WORD = 'thatched';
/** Texts of the document that no audit row may hold. */
const DOCUMENT_WORDS = [
  ROOFING_PLAYBOOK.commonJobs[0]?.name as string,
  ROOFING_PLAYBOOK.sources[0]?.url as string,
];
const FOUND = ROOFING_PLAYBOOK.sources.map((source) => ({ ...source, pageAge: 'October 2, 2026' }));
/** A valid document that is not complete: its jobs were cut down by hand. */
const SHORT: PlaybookDocument = {
  ...ROOFING_PLAYBOOK,
  commonJobs: ROOFING_PLAYBOOK.commonJobs.slice(0, 1),
};
const PRICED = { ...ROOFING_PLAYBOOK, seasonalPatterns: ['A winter check costs $450.'] };

type Answer = { status: number; code?: string; data?: unknown };
interface Version {
  version: number;
  status: string;
  document: unknown;
  sources: unknown;
  issues: { path: string; code: string }[];
  completeness: { path: string; code: string }[];
  diff: { changedSections: string[]; summary: string } | null;
  [key: string]: unknown;
}

let scratch: ScratchPlatform;
let app: AdminTestApp;
/** When the case started, by the clock of the database. */
let startedAt: string;

const appOf = (roleKey: 'owner' | 'support', audit?: StaffAuditWriter) =>
  adminTestApp({
    session: { staffId: STAFF, roleKey, secondFactor: true },
    rolePermissions: (key) => STAFF_ROLES[key as 'owner' | 'support'],
    reportError: () => {},
    ...(audit ? { audit } : {}),
  });
const call = (name: string, input: unknown, as = app) => as.call(`staff.playbooks.${name}`, input);
/** The output of a call that must succeed. */
async function ok<T>(name: string, input: unknown): Promise<T> {
  const res = await call(name, input);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data as T;
}
/** What a refused call answered. */
async function refused(name: string, input: unknown, as = app): Promise<Answer> {
  const { status, data } = await call(name, input, as);
  const body = data as { code?: string; data?: unknown };
  return { status, code: body.code, data: body.data };
}
const invalid = (...issues: [path: string, code: string][]) => ({
  status: 422,
  code: 'VALIDATION',
  data: { issues: issues.map(([path, code]) => ({ path, code })) },
});
const NOT_FOUND = { status: 404, code: 'NOT_FOUND' };

const versionsOf = async (segment: string) =>
  (await ok<{ versions: Version[] }>('list', { segment })).versions;
const edit = (segment: string, document: unknown = ROOFING_PLAYBOOK) =>
  ok<{ version: number }>('edit', { segment, document });
const generate = (segment: string) => ({
  segment,
  name: 'Roofing',
  description: `Tiled and ${BRIEF_WORD} roofs`,
  regions: ['Colorado, United States'],
});

const count = async () =>
  (await scratch.admin.query('select 1 from platform.knowledge_playbooks')).length;
const stored = (segment: string) =>
  scratch.admin.query(
    `select version, status, published_by::text as by, published_at is not null as published
       from platform.knowledge_playbooks where segment = $1 order by version`,
    [segment],
  );
/** The audit rows this case left for a segment (rows are never deleted). */
const auditOf = (segment: string) =>
  scratch.admin.query<{ action: string; staff_id: string; detail: Record<string, unknown> }>(
    `select action, staff_id::text as staff_id, detail from platform.staff_audit
      where target = $1 and at > $2 order by at, id`,
    [`playbook:${segment}`, startedAt],
  );
const auditRows = async () =>
  (
    await scratch.admin.query<{ n: number }>('select count(*)::int as n from platform.staff_audit')
  )[0]?.n;
/** A row as something other than the store wrote it. */
const insert = (segment: string, version: number, set: Record<string, unknown>) =>
  scratch.admin.query(
    `insert into platform.knowledge_playbooks
       (segment, version, status, origin, document, sources, published_at)
     values ($1, $2, $3, 'generated', $4::text::jsonb, $5::text::jsonb,
             case when $3 in ('published', 'retired') then now() end)`,
    [
      segment,
      version,
      set.status ?? 'draft',
      JSON.stringify(set.document === undefined ? ROOFING_PLAYBOOK : set.document),
      JSON.stringify(set.sources === undefined ? FOUND : set.sources),
    ],
  );
/** What a tenant's connection reads. */
const tenantReads = (segment: string) =>
  authDb('client', scratch.env).query(
    'select version, document from platform_api.knowledge_playbook_published($1)',
    [segment],
  );

function useScratch(): void {
  for (const [name, url] of Object.entries(scratch.env)) vi.stubEnv(name, url);
  for (const name of ['ANTHROPIC_API_KEY', 'AI_MODEL']) vi.stubEnv(name, '');
}

beforeAll(() => {
  scratch = createScratchPlatform('playbookapi');
  app = appOf('owner');
}, SCRATCH_TIMEOUT_MS);

beforeEach(async () => {
  useScratch();
  const [clock] = await scratch.admin.query<{ now: string }>(
    'select clock_timestamp()::text as now',
  );
  startedAt = clock?.now as string;
  // Search is ready; whoever asked this model would fail.
  modelHooks.languageModel = new MockLanguageModelV4();
});

afterEach(async () => {
  modelHooks.languageModel = null;
  await scratch.admin.query('delete from platform.knowledge_playbooks');
  // Whatever the case did: no audit row holds what the research was asked or document text.
  const rows = JSON.stringify(await scratch.admin.query('select * from platform.staff_audit'));
  for (const word of [BRIEF_WORD, ...DOCUMENT_WORDS]) expect(rows).not.toContain(word);
  vi.unstubAllEnvs();
});

afterAll(() => scratch?.drop(), SCRATCH_TIMEOUT_MS);

describe('staff.playbooks.list', () => {
  it('names the segments with their published version', async () => {
    expect(await ok('list', {})).toEqual({ segments: [] });
    await edit('roofing');
    await ok('publish', { segment: 'roofing', version: 1 });
    await edit('roofing', SHORT);
    await ok('generate', generate('painting'));
    expect(await ok('list', {})).toEqual({
      segments: [
        { segment: 'painting', published: null, generating: true, versions: 1 },
        {
          segment: 'roofing',
          published: { version: 1, publishedAt: expect.stringMatching(/^\d{4}-.*Z$/) },
          generating: false,
          versions: 2,
        },
      ],
    });
  });

  it('answers the versions of a segment, newest first, against the published one', async () => {
    await insert('roofing', 1, { status: 'published' });
    await insert('roofing', 2, { document: SHORT });
    await insert('roofing', 3, { document: PRICED });
    await insert('roofing', 4, {});
    await ok('generate', generate('roofing'));
    const versions = await versionsOf('roofing');
    expect(versions.map((v) => [v.version, v.status])).toEqual([
      [5, 'generating'],
      [4, 'draft'],
      [3, 'draft'],
      [2, 'draft'],
      [1, 'published'],
    ]);
    const [open, same, priced, short, published] = versions as [
      Version,
      Version,
      Version,
      Version,
      Version,
    ];
    expect(open).toEqual({
      version: 5,
      status: 'generating',
      origin: 'generated',
      errorCode: null,
      createdAt: expect.any(String),
      createdBy: STAFF,
      publishedAt: null,
      document: null,
      sources: [],
      issues: [],
      completeness: [],
      diff: null,
    });
    expect(same).toMatchObject({
      issues: [],
      diff: { changedSections: [], summary: 'No changes' },
    });
    expect(priced).toMatchObject({
      issues: [{ path: 'seasonalPatterns[0]', code: 'money_outside_price_norms' }],
      completeness: [{ path: 'seasonalPatterns', code: 'too_few' }],
      diff: { changedSections: ['seasonalPatterns'] },
    });
    const cut = ROOFING_PLAYBOOK.commonJobs.length - 1;
    expect(short).toMatchObject({
      issues: [],
      completeness: [{ path: 'commonJobs', code: 'too_few' }],
      diff: { changedSections: ['commonJobs'], summary: `commonJobs (-${cut})` },
    });
    expect(published).toMatchObject({
      document: ROOFING_PLAYBOOK,
      sources: FOUND,
      issues: [],
      completeness: [],
      diff: null,
    });
  });

  it('never answers what a generation was asked', async () => {
    await ok('generate', generate('roofing'));
    const [row] = await scratch.admin.query<{ brief: string }>(
      'select brief::text as brief from platform.knowledge_playbooks',
    );
    expect(row?.brief).toContain(BRIEF_WORD);
    for (const input of [{}, { segment: 'roofing' }]) {
      const text = JSON.stringify(await ok('list', input));
      expect(text).toContain('roofing');
      expect(text).not.toContain(BRIEF_WORD);
      expect(text).not.toContain('Colorado');
      expect(text).not.toContain('brief');
    }
  });

  it('answers at most 500 segments and 50 versions, compared with an older published one', async () => {
    await insert('many', 1, { status: 'published', document: SHORT });
    await scratch.admin.query(
      `insert into platform.knowledge_playbooks (segment, version, status, origin, error_code)
       select 's' || n, 1, 'failed', 'generated', 'playbook_refused' from generate_series(1, 500) n
       union all
       select 'many', n, 'failed', 'generated', 'playbook_refused' from generate_series(2, 51) n`,
    );
    await insert('many', 52, {});
    const { segments } = await ok<{ segments: { segment: string; versions: number }[] }>(
      'list',
      {},
    );
    expect(segments).toHaveLength(500);
    expect(segments[0]).toMatchObject({ segment: 'many', versions: 52 });
    const versions = await versionsOf('many');
    expect(versions.map((v) => v.version)).toEqual(Array.from({ length: 50 }, (_, i) => 52 - i));
    expect(versions[0]?.diff?.changedSections).toEqual(['commonJobs']);
    expect(versions[1]).toMatchObject({
      status: 'failed',
      errorCode: 'playbook_refused',
      document: null,
      diff: null,
    });
    // A segment nobody wrote has none.
    expect(await versionsOf('nobody')).toEqual([]);
  });

  it('answers a row the store would not have written', async () => {
    const page = { url: 'https://roofs.example/a', title: 'A', pageAge: null };
    await insert('odd', 1, { status: 'published', document: null, sources: null });
    await insert('odd', 2, { document: { commonJobs: 'none' }, sources: { url: 'x' } });
    await insert('odd', 3, {
      sources: [
        null,
        'text',
        { url: 'https://roofs.example/untitled' },
        { url: 'javascript:alert(1)', title: 'No web page' },
        { url: `https://roofs.example/${'x'.repeat(2_000)}`, title: 'Long' },
        { url: page.url, title: '😀'.repeat(300), pageAge: 7, more: 'left out' },
        ...Array.from({ length: 60 }, () => page),
      ],
    });
    const [three, two, one] = (await versionsOf('odd')) as [Version, Version, Version];
    // Nothing to compare with: the published document cannot be read.
    expect(three).toMatchObject({ issues: [], diff: null });
    expect(three.sources).toEqual([
      { ...page, title: '😀'.repeat(200) },
      ...Array.from({ length: 39 }, () => page),
    ]);
    expect(two).toMatchObject({ sources: [], completeness: [], diff: null });
    expect(two.issues).toContainEqual({ path: 'commonJobs', code: 'schema' });
    expect(one).toMatchObject({
      document: null,
      sources: [],
      issues: [{ path: 'document', code: 'schema' }],
    });
  });
});

describe('staff.playbooks.generate', () => {
  it('stores what the research is asked and leaves one audit row', async () => {
    expect(await ok('generate', generate('roofing'))).toEqual({
      segment: 'roofing',
      version: 1,
      status: 'generating',
    });
    expect(
      await ok('generate', { segment: 'painting', name: ' Painting ', description: ' ' }),
    ).toEqual({ segment: 'painting', version: 1, status: 'generating' });
    const rows = await scratch.admin.query(
      `select status, origin, created_by::text as by, brief
         from platform.knowledge_playbooks order by segment desc`,
    );
    const row = { status: 'generating', origin: 'generated', by: STAFF };
    const today = expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/);
    expect(rows).toEqual([
      {
        ...row,
        brief: {
          segment: {
            slug: 'roofing',
            name: 'Roofing',
            description: `Tiled and ${BRIEF_WORD} roofs`,
          },
          regions: ['Colorado, United States'],
          today,
        },
      },
      {
        ...row,
        brief: {
          segment: { slug: 'painting', name: 'Painting', description: null },
          regions: [],
          today,
        },
      },
    ]);
    expect(await auditOf('roofing')).toEqual([
      {
        action: 'staff.playbooks.generate',
        staff_id: STAFF,
        detail: {
          input: { ...generate('roofing'), description: '[redacted]' },
          requestId: expect.any(String),
          version: 1,
        },
      },
    ]);
  });

  it('is refused while the segment has one, and when three run', async () => {
    await ok('generate', generate('one'));
    const before = await auditRows();
    expect(await refused('generate', generate('one'))).toEqual({
      status: 409,
      code: 'CONFLICT',
      data: { reason: 'playbook_generation_running' },
    });
    expect(await auditRows()).toBe(before);
    await ok('generate', generate('two'));
    await ok('generate', generate('three'));
    expect(await refused('generate', generate('four'))).toEqual(
      invalid(['segment', 'playbook_generation_busy']),
    );
    expect(await count()).toBe(3);
  });

  it('stores nothing while there is no model to search with', async () => {
    modelHooks.languageModel = null;
    const before = await auditRows();
    expect(await refused('generate', generate('roofing'))).toEqual(
      invalid(['segment', 'playbook_search_unavailable']),
    );
    expect(await count()).toBe(0);
    expect(await auditRows()).toBe(before);
  });

  it('refuses a brief the column cannot hold', async () => {
    const long = {
      segment: 'roofing',
      name: '屋'.repeat(120),
      description: '屋'.repeat(600),
      regions: Array.from({ length: 12 }, () => '屋'.repeat(60)),
    };
    const refusal = invalid(['segment', 'playbook_not_storable']);
    expect(await refused('generate', long)).toEqual(refusal);
    expect(await refused('generate', { segment: 'roofing', name: 'a\u0000b' })).toEqual(refusal);
    expect(await refused('generate', { segment: 'roofing', name: 'a\ud800b' })).toEqual(refusal);
    expect(await count()).toBe(0);
  });

  it('refuses input outside the contract', async () => {
    const good = generate('roofing');
    for (const bad of [
      { segment: 'Roofing' },
      { segment: `r${'x'.repeat(40)}` },
      { name: '  ' },
      { name: 'x'.repeat(121) },
      { description: 'x'.repeat(601) },
      { regions: Array.from({ length: 13 }, () => 'Texas') },
      { regions: ['x'.repeat(61)] },
      { regions: [''] },
    ]) {
      expect((await call('generate', { ...good, ...bad })).status, JSON.stringify(bad)).toBe(400);
    }
    expect(await count()).toBe(0);
  });
});

describe('staff.playbooks.edit', () => {
  it('saves a new draft, reports what is missing and keeps the pages still cited', async () => {
    await insert('roofing', 1, {});
    const [first, ...others] = SHORT.sources;
    const document = { ...SHORT, sources: others };
    expect(first).toBeDefined();
    const saved = await ok('edit', { segment: 'roofing', document, basedOn: 1 });
    expect(saved).toEqual({
      segment: 'roofing',
      version: 2,
      status: 'draft',
      completeness: expect.arrayContaining([{ path: 'commonJobs', code: 'too_few' }]),
    });
    expect(COMPLETENESS_MINIMUMS.commonJobs).toBeGreaterThan(1);
    const [draft] = await versionsOf('roofing');
    expect(draft).toMatchObject({
      version: 2,
      status: 'draft',
      origin: 'edited',
      createdBy: STAFF,
      document,
      sources: FOUND.slice(1),
      completeness: (saved as Version).completeness,
    });
    expect(await auditOf('roofing')).toEqual([
      {
        action: 'staff.playbooks.edit',
        staff_id: STAFF,
        detail: {
          input: { segment: 'roofing', document: '[redacted]', basedOn: 1 },
          requestId: expect.any(String),
          version: 2,
        },
      },
    ]);
  });

  it('refuses a document by the path and code of each problem', async () => {
    const before = await auditRows();
    const [job] = ROOFING_PLAYBOOK.commonJobs;
    expect(
      await refused('edit', {
        segment: 'roofing',
        document: { ...PRICED, commonJobs: [...ROOFING_PLAYBOOK.commonJobs, job] },
      }),
    ).toEqual(
      invalid(
        ['seasonalPatterns[0]', 'money_outside_price_norms'],
        [`commonJobs[${ROOFING_PLAYBOOK.commonJobs.length}]`, 'duplicate'],
      ),
    );
    expect(
      await refused('edit', {
        segment: 'roofing',
        document: { ...ROOFING_PLAYBOOK, vocabulary: [{ term: '', definition: 5 }] },
      }),
    ).toEqual(invalid(['vocabulary[0].term', 'schema'], ['vocabulary[0].definition', 'schema']));
    for (const document of [null, 'text', []]) {
      expect(await refused('edit', { segment: 'roofing', document })).toEqual(
        invalid(['document', 'schema']),
      );
    }
    expect((await call('edit', { segment: 'roofing' })).status).toBe(400);
    expect(await count()).toBe(0);
    expect(await auditRows()).toBe(before);
  });

  it('refuses a version it cannot be based on, and one the columns cannot hold', async () => {
    await ok('generate', generate('roofing'));
    await insert('odd', 1, { document: null });
    const document = ROOFING_PLAYBOOK;
    for (const [segment, basedOn] of [
      ['roofing', 1],
      ['roofing', 9],
      ['odd', 1],
    ]) {
      expect(await refused('edit', { segment, document, basedOn })).toEqual(
        invalid(['basedOn', 'playbook_unknown_version']),
      );
    }
    expect((await call('edit', { segment: 'odd', document, basedOn: 2 ** 31 })).status).toBe(400);
    // The pages of the version edited are read as they are: none here.
    await insert('odd', 2, { sources: [null, 5] });
    await insert('odd', 3, { sources: 'none' });
    expect(await ok('edit', { segment: 'odd', document, basedOn: 2 })).toMatchObject({
      version: 4,
    });
    expect(await ok('edit', { segment: 'odd', document, basedOn: 3 })).toMatchObject({
      version: 5,
    });
    expect((await versionsOf('odd'))[0]?.sources).toEqual([]);

    const refusal = invalid(['document', 'playbook_not_storable']);
    const nul = { ...document, seasonalPatterns: ['Storms in\u0000 May', 'Snow'] };
    expect(await refused('edit', { segment: 'odd', document: nul })).toEqual(refusal);
    const objections = Array.from({ length: 40 }, (_, n) => ({
      objection: `${n} ${'屋'.repeat(590)}`,
      response: '屋'.repeat(1_200),
    }));
    const commonJobs = Array.from({ length: 40 }, (_, n) => ({
      name: `${n}`,
      scope: '屋'.repeat(1_200),
    }));
    expect(
      await refused('edit', { segment: 'odd', document: { ...document, objections, commonJobs } }),
    ).toEqual(refusal);
    expect(await count()).toBe(6);
  });

  it('is CONFLICT when the race for a version is lost every time', async () => {
    const losing = appOf('owner', async () => {
      throw Object.assign(new Error('taken'), {
        code: '23505',
        constraint_name: 'knowledge_playbooks_pkey',
      });
    });
    const conflict = { status: 409, code: 'CONFLICT', data: {} };
    const input = { segment: 'roofing', document: ROOFING_PLAYBOOK };
    expect(await refused('edit', input, losing)).toEqual(conflict);
    expect(await refused('generate', generate('roofing'), losing)).toEqual(conflict);
    expect(await count()).toBe(0);
  });
});

describe('staff.playbooks.publish', () => {
  it('publishes a draft and retires the one before; a tenant then reads the new one', async () => {
    await edit('roofing');
    expect(await tenantReads('roofing')).toEqual([]);
    expect(await ok('publish', { segment: 'roofing', version: 1 })).toEqual({
      segment: 'roofing',
      version: 1,
      status: 'published',
    });
    expect(await tenantReads('roofing')).toEqual([{ version: 1, document: ROOFING_PLAYBOOK }]);

    await edit('roofing', SHORT);
    await edit('painting');
    await ok('publish', { segment: 'painting', version: 1 });
    expect(await tenantReads('roofing')).toMatchObject([{ version: 1 }]);
    await ok('publish', { segment: 'roofing', version: 2 });
    expect(await tenantReads('roofing')).toEqual([{ version: 2, document: SHORT }]);
    expect(await stored('roofing')).toEqual([
      { version: 1, status: 'retired', by: STAFF, published: true },
      { version: 2, status: 'published', by: STAFF, published: true },
    ]);
    // Another segment keeps its own.
    expect(await stored('painting')).toMatchObject([{ version: 1, status: 'published' }]);

    const published = (await auditOf('roofing')).filter((r) => r.action.endsWith('.publish'));
    expect(published.map((r) => r.detail)).toEqual(
      [1, 2].map((version) => ({
        input: { segment: 'roofing', version },
        requestId: expect.any(String),
        version,
      })),
    );
  });

  it('refuses every version that is not a draft', async () => {
    await insert('roofing', 1, { status: 'retired' });
    await insert('roofing', 2, { status: 'published' });
    await ok('generate', generate('roofing'));
    const before = [await stored('roofing'), await auditRows()];
    for (const version of [1, 2, 3]) {
      expect(await refused('publish', { segment: 'roofing', version })).toEqual(
        invalid(['version', 'playbook_not_draft']),
      );
    }
    expect(await refused('publish', { segment: 'roofing', version: 4 })).toMatchObject(NOT_FOUND);
    expect(await refused('publish', { segment: 'nobody', version: 1 })).toMatchObject(NOT_FOUND);
    for (const version of [0, 1.5, 2 ** 31]) {
      expect((await call('publish', { segment: 'roofing', version })).status).toBe(400);
    }
    expect([await stored('roofing'), await auditRows()]).toEqual(before);
  });

  it('checks the document again and keeps the earlier one published when it fails', async () => {
    await insert('roofing', 1, { status: 'published' });
    await insert('roofing', 2, { document: PRICED });
    await insert('roofing', 3, { document: null });
    expect(await refused('publish', { segment: 'roofing', version: 2 })).toEqual(
      invalid(['seasonalPatterns[0]', 'money_outside_price_norms']),
    );
    expect(await refused('publish', { segment: 'roofing', version: 3 })).toEqual(
      invalid(['document', 'schema']),
    );
    expect(await tenantReads('roofing')).toMatchObject([{ version: 1 }]);
  });

  it('leaves one published version when several are published at once', async () => {
    for (let i = 0; i < 4; i += 1) await edit('roofing');
    const answers = await Promise.all(
      [1, 2, 3, 4].map((version) => call('publish', { segment: 'roofing', version })),
    );
    expect(answers.map((a) => a.status)).toEqual([200, 200, 200, 200]);
    const statuses = (await stored('roofing')).map((r) => r.status).sort();
    expect(statuses).toEqual(['published', 'retired', 'retired', 'retired']);
  });

  it('is CONFLICT when a writer without the lock publishes meanwhile', async () => {
    await edit('roofing');
    let answer: Promise<Answer> | undefined;
    await scratch.admin.transaction(async (tx) => {
      await tx.query(
        `insert into platform.knowledge_playbooks
           (segment, version, status, origin, document, published_at)
         values ('roofing', 7, 'published', 'edited', '{}', now())`,
      );
      answer = refused('publish', { segment: 'roofing', version: 1 });
      await vi.waitFor(async () => {
        const [waiting] = await scratch.admin.query<{ n: number }>(
          `select count(*)::int as n from pg_stat_activity
            where datname = current_database() and wait_event_type = 'Lock'`,
        );
        expect(waiting?.n).toBe(1);
      });
    });
    expect(await answer).toEqual({ status: 409, code: 'CONFLICT', data: {} });
    expect(await stored('roofing')).toMatchObject([{ status: 'draft' }, { status: 'published' }]);
  });
});

describe('every write', () => {
  it('is undone when its audit row cannot be written', async () => {
    await insert('roofing', 1, { status: 'published' });
    await insert('roofing', 2, {});
    const before = await stored('roofing');
    const failing = appOf('owner', async () => {
      throw new Error('no audit row');
    });
    for (const [name, input] of [
      ['generate', generate('roofing')],
      ['edit', { segment: 'roofing', document: ROOFING_PLAYBOOK }],
      ['publish', { segment: 'roofing', version: 2 }],
    ] as const) {
      expect((await call(name, input, failing)).status, name).toBe(500);
    }
    expect(await stored('roofing')).toEqual(before);
  });

  it('is refused to support, who may list', async () => {
    await insert('roofing', 1, {});
    const support = appOf('support');
    const before = [await stored('roofing'), await auditRows()];
    for (const input of [{}, { segment: 'roofing' }]) {
      expect((await call('list', input, support)).status).toBe(200);
    }
    for (const [name, input] of [
      ['generate', generate('painting')],
      ['edit', { segment: 'roofing', document: ROOFING_PLAYBOOK }],
      ['publish', { segment: 'roofing', version: 1 }],
    ] as const) {
      expect(await refused(name, input, support), name).toMatchObject({
        status: 403,
        code: 'FORBIDDEN',
      });
    }
    expect([await stored('roofing'), await auditRows()]).toEqual(before);
    expect(await count()).toBe(1);
  });
});
