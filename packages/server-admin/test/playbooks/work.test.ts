// The generation rows of the industry playbooks and the runner of the staff worker (TKNW2S05b,
// autobuild/SPEC.md Q37.23): opening, claiming under a lease, ending, retrying and hand edits, with
// the scripted model of TKNW2S05 (no live call). The rows are platform data the runner takes in turn
// whatever their segment, so the file has a database of its own (`createScratchPlatform`): no
// other test file's row is claimed or counted here, and the fleet and rollout ticks run whole.
import { readFileSync } from 'node:fs';
import { authDb, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, unsafeDbEnv } from '@erp/db/testing';
import {
  completenessIssues,
  type PlaybookDocument,
  parsePlaybookDocument,
} from '@erp/knowledge/playbooks';
import { modelHooks } from '@erp/server/adapters';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { runRolloutTick } from '../../src/fleet/rollouts/tick.ts';
import { runFleetTick } from '../../src/fleet/tick.ts';
import type { PlaybookBrief } from '../../src/playbooks/generate.ts';
import {
  PLAYBOOK_LEASE_EXTRA_MS,
  PLAYBOOK_LEASE_MS,
  runPlaybookTick,
  startPlaybookRunner,
} from '../../src/playbooks/runner.ts';
import {
  claimGeneration,
  failGeneration,
  finishDraft,
  getPlaybookVersion,
  type HeldGeneration,
  listPlaybookSegments,
  listPlaybookVersions,
  openGeneration,
  releaseGeneration,
  saveEdited,
} from '../../src/playbooks/store.ts';
import { closeJobsQueues } from '../../src/procedures/jobs.ts';
import { ROOFING_PLAYBOOK } from '../fixtures/playbooks/documents.ts';
import {
  type ModelStep,
  prose,
  research,
  STEP_TOKENS,
  step,
  submit,
} from '../fixtures/playbooks/script.ts';
import {
  createScratchPlatform,
  SCRATCH_TIMEOUT_MS,
  type ScratchPlatform,
} from '../staff-roles/scratch.ts';

const STAFF = newId();
const SOURCES = ROOFING_PLAYBOOK.sources;
const FOUND = SOURCES.map((source) => ({ ...source, pageAge: 'October 2, 2026' }));
const LEASE = 60_000;
/** A word of the brief and one of the document that no log line may hold. */
const BRIEF_WORD = 'thatched';
const DOCUMENT_WORD = ROOFING_PLAYBOOK.commonJobs[0]?.name as string;

let scratch: ScratchPlatform;
let logged: string[];

/** The connections of the file's own database, and no model. */
function useScratch(): void {
  for (const [name, url] of Object.entries(scratch.env)) vi.stubEnv(name, url);
  for (const name of ['ANTHROPIC_API_KEY', 'AI_MODEL', 'AI_FALLBACK_MODEL', 'AI_TASK_OVERRIDES']) {
    vi.stubEnv(name, '');
  }
}

beforeAll(async () => {
  scratch = createScratchPlatform('playbooks');
  useScratch();
  await createTestTenant();
}, SCRATCH_TIMEOUT_MS);

beforeEach(() => {
  useScratch();
  logged = [];
  for (const method of ['log', 'error', 'warn'] as const) {
    vi.spyOn(console, method).mockImplementation((...parts: unknown[]) => {
      logged.push(parts.map(String).join(' '));
    });
  }
});

afterEach(async () => {
  await scratch.admin.query('delete from platform.knowledge_playbooks');
  modelHooks.languageModel = null;
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  // Codes and counts only, whatever the case did.
  for (const line of logged) {
    expect(line).not.toContain(BRIEF_WORD);
    expect(line).not.toContain(DOCUMENT_WORD);
  }
});

afterAll(async () => {
  // The rollout gate and the health pass open the staff process's queue on this file's database.
  // Left open, it signs in again every 10 seconds for as long as the worker lives.
  await closeJobsQueues();
  scratch?.drop();
}, SCRATCH_TIMEOUT_MS);

const briefOf = (slug: string): PlaybookBrief => ({
  segment: { slug, name: 'Roofing', description: `Tiled and ${BRIEF_WORD} roofs` },
  regions: ['Colorado, United States'],
  today: '2026-11-12',
});
const open = (segment: string) =>
  openGeneration({ segment, brief: briefOf(segment), staffId: STAFF });
const claim = (now = new Date()) => claimGeneration({ now, leaseMs: LEASE });
/** Claims what must be there. */
async function held(now?: Date): Promise<HeldGeneration> {
  const row = await claim(now);
  if (!row) throw new Error('no generation to claim');
  return row;
}
const DRAFT = { document: ROOFING_PLAYBOOK, sources: FOUND, tokens: 10 };
/** The row with its lease, as it is stored. */
const rowOf = async (segment: string, version = 1) =>
  (
    await scratch.admin.query(
      `select status, origin, attempts, error_code, tokens::int as tokens, document, sources,
              lease_until, created_by::text as created_by
         from platform.knowledge_playbooks where segment = $1 and version = $2`,
      [segment, version],
    )
  )[0];
const expireLease = (segment: string) =>
  scratch.admin.query(
    `update platform.knowledge_playbooks set lease_until = now() - interval '1 second'
      where segment = $1 and status = 'generating'`,
    [segment],
  );

type CallOptions = Parameters<MockLanguageModelV4['doGenerate']>[0];
type Scripted = ModelStep | ((options: CallOptions) => Promise<ModelStep>);
/** The model answers the steps in order, whichever generation asks; past the end it fails. */
function script(list: readonly Scripted[]): MockLanguageModelV4 {
  const model: MockLanguageModelV4 = new MockLanguageModelV4({
    doGenerate: async (options) => {
      const next = list[model.doGenerateCalls.length - 1];
      if (next === undefined) throw new Error('the script has no more steps');
      return typeof next === 'function' ? next(options) : next;
    },
  });
  modelHooks.languageModel = model;
  return model;
}
const accepted = () => [...research('Roofing', SOURCES), step(submit(ROOFING_PLAYBOOK))];
/** An answer that comes only when the call is aborted, as an error. */
const hanging = ({ abortSignal }: CallOptions) =>
  new Promise<ModelStep>((_, reject) => {
    abortSignal?.addEventListener('abort', () => reject(abortSignal.reason), { once: true });
  });

const withObjection = (response: string): PlaybookDocument => ({
  ...ROOFING_PLAYBOOK,
  objections: [...ROOFING_PLAYBOOK.objections, { objection: 'How much is a new roof?', response }],
});

describe('a generation', () => {
  it('is opened, taken by one pass of the runner and ends a draft that passes the rules', async () => {
    const model = script(accepted());
    expect(await open('roofing')).toEqual({ segment: 'roofing', version: 1 });
    expect(await rowOf('roofing')).toMatchObject({
      status: 'generating',
      origin: 'generated',
      attempts: 0,
      lease_until: null,
      created_by: STAFF,
    });

    const tokens = 4 * STEP_TOKENS;
    expect(await runPlaybookTick()).toEqual({ kind: 'draft', tokens });
    const row = await getPlaybookVersion('roofing', 1);
    expect(row).toMatchObject({
      status: 'draft',
      origin: 'generated',
      attempts: 1,
      tokens,
      sources: FOUND,
      errorCode: null,
      createdBy: STAFF,
      publishedAt: null,
    });
    expect(parsePlaybookDocument(row?.document)).toEqual({ ok: true, document: ROOFING_PLAYBOOK });
    expect(completenessIssues(row?.document as PlaybookDocument)).toEqual([]);
    expect((await rowOf('roofing'))?.lease_until).toBeNull();
    // The stored brief is what the model was asked.
    expect(JSON.stringify(model.doGenerateCalls[0]?.prompt)).toContain(BRIEF_WORD);
    expect(logged).toEqual([`playbook research: draft attempt=1 tokens=${tokens}`]);
    expect(await runPlaybookTick()).toEqual({ kind: 'idle' });
  });

  it('is refused while the segment has one, and busy when three run', async () => {
    await open('one');
    await expect(open('one')).rejects.toMatchObject({ code: 'playbook_generation_running' });
    await open('two');
    await open('three');
    await expect(open('four')).rejects.toMatchObject({ code: 'playbook_generation_busy' });
    // A running one is said to run, also when three do.
    await expect(open('one')).rejects.toMatchObject({ code: 'playbook_generation_running' });
    await failGeneration(await held(), 'playbook_refused');
    expect(await open('four')).toEqual({ segment: 'four', version: 1 });
  });

  it('keeps both limits when all are opened at once', async () => {
    const outcomes = await Promise.allSettled(['a', 'a', 'b', 'c', 'd'].map(open));
    const codes = outcomes.flatMap((o) => (o.status === 'rejected' ? [o.reason.code] : []));
    expect(codes).toHaveLength(2);
    expect(codes).toContain('playbook_generation_busy');
    const rows = await scratch.admin.query('select segment from platform.knowledge_playbooks');
    expect(new Set(rows.map((r) => r.segment)).size).toBe(3);
  });

  it('is refused by the unique index when a generation appears after the check', async () => {
    // Another writer that takes no lock: its row is there, not yet committed, when `open` looks.
    let opened: Promise<unknown> | undefined;
    await scratch.admin.transaction(async (tx) => {
      await tx.query(
        `insert into platform.knowledge_playbooks (segment, version, status, origin)
         values ('roofing', 7, 'generating', 'generated')`,
      );
      opened = open('roofing').catch((error: unknown) => error);
      await vi.waitFor(async () => {
        const [waiting] = await scratch.admin.query<{ n: number }>(
          `select count(*)::int as n from pg_stat_activity
            where datname = current_database() and wait_event_type = 'Lock'`,
        );
        expect(waiting?.n).toBe(1);
      });
    });
    expect(await opened).toMatchObject({ code: 'playbook_generation_running' });
  });

  it('gets a version of its own, whatever is saved beside it', async () => {
    const edit = () =>
      saveEdited({ segment: 'roofing', document: ROOFING_PLAYBOOK, staffId: STAFF });
    const rows = await Promise.all([open('roofing'), edit(), edit(), edit()]);
    expect(rows.map((r) => r.version).sort()).toEqual([1, 2, 3, 4]);
    const opened = await Promise.all([open('two'), open('three')]);
    expect(opened.map((r) => r.version)).toEqual([1, 1]);
  });

  it('gives up with CONFLICT after three more tries for a version', async () => {
    let tries = 0;
    const record = async () => {
      tries += 1;
      throw Object.assign(new Error('taken'), {
        code: '23505',
        constraint_name: 'knowledge_playbooks_pkey',
      });
    };
    await expect(
      openGeneration({ segment: 'roofing', brief: briefOf('roofing'), staffId: STAFF }, { record }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(tries).toBe(4);
    expect(await listPlaybookVersions('roofing')).toEqual([]);
  });

  it("commits with the caller's audit row or not at all", async () => {
    const seen: unknown[] = [];
    const input = { segment: 'roofing', brief: briefOf('roofing'), staffId: STAFF };
    await expect(
      openGeneration(input, {
        record: async (_tx: SqlRunner, row) => {
          seen.push(row);
          throw new Error('no audit row');
        },
      }),
    ).rejects.toThrow('no audit row');
    expect(seen).toEqual([{ segment: 'roofing', version: 1 }]);
    expect(await listPlaybookVersions('roofing')).toEqual([]);
  });

  it('refuses a brief no column holds', async () => {
    const brief = { ...briefOf('roofing'), regions: ['x'.repeat(5_000)] };
    await expect(
      openGeneration({ segment: 'roofing', brief, staffId: STAFF }),
    ).rejects.toMatchObject({ code: 'playbook_not_storable' });
  });
});

describe('the lease', () => {
  it('goes to one of two claims at once; the oldest row is taken first', async () => {
    await open('first');
    const both = await Promise.all([claim(), claim()]);
    expect(both.filter(Boolean)).toHaveLength(1);
    expect(await rowOf('first')).toMatchObject({ attempts: 1 });
    await open('second');
    await open('a-third');
    expect((await held()).segment).toBe('second');
    expect((await held()).segment).toBe('a-third');
    expect(await claim()).toBeNull();
  });

  it('is taken over once it ran out, and the stale holder then writes nothing', async () => {
    await open('roofing');
    const now = new Date();
    const stale = await held(new Date(now.getTime() - LEASE - 1_000));
    expect(stale.attempts).toBe(1);
    const holder = await held(now);
    expect(holder).toMatchObject({ segment: 'roofing', version: 1, attempts: 2 });

    const before = await rowOf('roofing');
    expect(await finishDraft(stale, DRAFT)).toBe(false);
    expect(await failGeneration(stale, 'playbook_refused', 10)).toBe(false);
    expect(await releaseGeneration(stale, 10)).toBe(false);
    expect(await rowOf('roofing')).toEqual(before);

    expect(await finishDraft(holder, DRAFT)).toBe(true);
    // The holder writes once.
    expect(await failGeneration(holder, 'playbook_refused')).toBe(false);
    expect(await rowOf('roofing')).toMatchObject({ status: 'draft', tokens: 10 });
  });

  it('is lost by a pass whose row another process took over during the call', async () => {
    await open('roofing');
    const steps = accepted();
    script([
      async () => {
        await held(new Date(Date.now() + PLAYBOOK_LEASE_MS + 1_000));
        return steps[0] as ModelStep;
      },
      ...steps.slice(1),
    ]);
    expect(await runPlaybookTick()).toEqual({ kind: 'lost', tokens: 4 * STEP_TOKENS });
    expect(await rowOf('roofing')).toMatchObject({
      status: 'generating',
      attempts: 2,
      document: null,
      tokens: 0,
    });
  });

  it('ends the row when it ran out in the third attempt; no fourth is made', async () => {
    await open('roofing');
    for (const attempts of [1, 2, 3]) {
      expect((await held()).attempts).toBe(attempts);
      // Held: nobody fails it or takes it.
      expect(await runPlaybookTick()).toEqual({ kind: 'idle' });
      await expireLease('roofing');
    }
    expect(await claim()).toBeNull();
    const model = script(accepted());
    expect(await runPlaybookTick()).toEqual({ kind: 'idle' });
    expect(await rowOf('roofing')).toMatchObject({
      status: 'failed',
      error_code: 'playbook_model_failed',
      attempts: 3,
      lease_until: null,
    });
    expect(model.doGenerateCalls).toHaveLength(0);
    expect(logged).toEqual(['playbook research: failed playbook_model_failed rows=1']);
  });

  it('must outlast the call by a minute', async () => {
    const times = { callTimeoutMs: 1_000, leaseMs: 1_000 + PLAYBOOK_LEASE_EXTRA_MS - 1 };
    expect(PLAYBOOK_LEASE_EXTRA_MS).toBe(60_000);
    expect(() => startPlaybookRunner(times)).toThrow('leaseMs');
    await expect(runPlaybookTick(times)).rejects.toThrow('leaseMs');
    await expect(runPlaybookTick({ callTimeoutMs: Number.NaN })).rejects.toThrow('leaseMs');
    expect(await runPlaybookTick({ ...times, leaseMs: times.leaseMs + 1 })).toEqual({
      kind: 'idle',
    });
  });
});

describe('a call that fails', () => {
  it('counts an attempt and is tried again; the third fails the row', async () => {
    await open('roofing');
    const [first] = accepted();
    const thrown = async (): Promise<ModelStep> => {
      throw new Error('overloaded');
    };
    // The first attempt spends a step before it fails.
    script([first as ModelStep, thrown, thrown, thrown]);
    const code = 'playbook_model_failed';
    expect(await runPlaybookTick()).toEqual({ kind: 'retry', code, tokens: STEP_TOKENS });
    expect(await rowOf('roofing')).toMatchObject({
      status: 'generating',
      attempts: 1,
      lease_until: null,
      tokens: STEP_TOKENS,
    });
    expect(await runPlaybookTick()).toEqual({ kind: 'retry', code, tokens: 0 });
    expect(await runPlaybookTick()).toEqual({ kind: 'failed', code, tokens: 0 });
    expect(await rowOf('roofing')).toMatchObject({
      status: 'failed',
      error_code: code,
      attempts: 3,
      tokens: STEP_TOKENS,
      document: null,
    });
    // The segment is free again.
    expect(await open('roofing')).toEqual({ segment: 'roofing', version: 2 });
  });

  it('is tried again when it ran out of time', async () => {
    await open('roofing');
    script([hanging, ...accepted()]);
    expect(await runPlaybookTick({ callTimeoutMs: 50 })).toMatchObject({ kind: 'retry' });
    expect(await runPlaybookTick()).toMatchObject({ kind: 'draft' });
    expect(await rowOf('roofing')).toMatchObject({ status: 'draft', attempts: 2 });
  });

  it('is not tried again for an answer another call would not change', async () => {
    await open('roofing');
    script([step(prose('No.'), 'refusal')]);
    expect(await runPlaybookTick()).toMatchObject({ kind: 'failed', code: 'playbook_refused' });
    expect(await rowOf('roofing')).toMatchObject({
      status: 'failed',
      error_code: 'playbook_refused',
      attempts: 1,
    });
  });

  it('ends invalid when no column holds the document', async () => {
    await open('roofing');
    script([...research('Roofing', SOURCES), step(submit(withObjection('A quote\u0000 helps.')))]);
    expect(await runPlaybookTick()).toMatchObject({
      kind: 'failed',
      code: 'playbook_invalid_document',
    });
  });
});

describe('the runner', () => {
  const settled = (segment: string, status: string) =>
    vi.waitFor(async () => expect((await rowOf(segment))?.status).toBe(status), {
      timeout: 4_000,
      interval: 20,
    });

  it('stop() aborts the running call, gives the row back, and the next runner finishes it', async () => {
    await open('roofing');
    const model = script([hanging, ...accepted()]);
    const first = startPlaybookRunner({ everyMs: 5 });
    await vi.waitFor(() => expect(model.doGenerateCalls).toHaveLength(1), { timeout: 4_000 });
    expect((await rowOf('roofing'))?.lease_until).not.toBeNull();
    await first.stop();
    expect(model.doGenerateCalls[0]?.abortSignal?.aborted).toBe(true);
    expect(await rowOf('roofing')).toMatchObject({
      status: 'generating',
      attempts: 1,
      lease_until: null,
    });
    await first.stop();
    expect(model.doGenerateCalls).toHaveLength(1);

    const second = startPlaybookRunner({ everyMs: 5 });
    await settled('roofing', 'draft');
    await second.stop();
    expect(await rowOf('roofing')).toMatchObject({ attempts: 2 });
  });

  it('claims nothing once it is stopping', async () => {
    await open('roofing');
    expect(await runPlaybookTick({ signal: AbortSignal.abort() })).toEqual({ kind: 'idle' });
    expect(await rowOf('roofing')).toMatchObject({ attempts: 0 });
  });

  it('says once that it is off without a key or a model, asks nobody and ends the row', async () => {
    const asked = vi.fn(async () => {
      throw new Error('no request is expected');
    });
    vi.stubGlobal('fetch', asked);
    for (const [set, value] of [
      ['ANTHROPIC_API_KEY', 'test-key'],
      ['AI_MODEL', 'test-model'],
    ] as const) {
      vi.stubEnv('ANTHROPIC_API_KEY', '');
      vi.stubEnv('AI_MODEL', '');
      vi.stubEnv(set, value);
      logged.length = 0;
      const segment = `with-${set === 'AI_MODEL' ? 'model' : 'key'}`;
      await open(segment);
      const runner = startPlaybookRunner({ everyMs: 5 });
      await settled(segment, 'failed');
      await runner.stop();
      expect(await rowOf(segment)).toMatchObject({
        error_code: 'playbook_search_unavailable',
        tokens: 0,
      });
      expect(logged).toEqual([
        'playbook research is off: ANTHROPIC_API_KEY or AI_MODEL is not set',
        'playbook research: failed playbook_search_unavailable attempt=1 tokens=0',
      ]);
    }
    expect(asked).not.toHaveBeenCalled();
  });

  it('is one of the loops of the staff worker, off with FLEET_TICKS=off', () => {
    const worker = readFileSync(
      new URL('../../../../apps/admin/server/worker.ts', import.meta.url),
      'utf8',
    );
    expect(worker).toMatch(/=== 'off'\s*\? null\s*: \[[\s\S]*startPlaybookRunner\(\),\s*\];/);
  });

  it('is the only one that takes a generation: the fleet and rollout ticks leave it', async () => {
    const model = script(accepted());
    await open('roofing');
    const before = await rowOf('roofing');
    const fleet = await runFleetTick({ budgetMs: 20_000 });
    expect(fleet.errors).toEqual([]);
    expect(Object.keys(fleet.parts).sort()).toEqual([
      'automations',
      'credits',
      'experiments',
      'health',
      'isolation',
      'revenue',
      'rules',
      'sites',
      'sweep',
    ]);
    expect(fleet.stoppedEarly).toBe(false);
    expect((await runRolloutTick({ budgetMs: 20_000 })).errors).toEqual([]);
    expect(await rowOf('roofing')).toEqual(before);
    expect(model.doGenerateCalls).toHaveLength(0);
  });
});

describe('a hand edit', () => {
  const edit = (document: unknown, basedOn?: number) =>
    saveEdited({
      segment: 'roofing',
      document,
      staffId: STAFF,
      ...(basedOn === undefined ? {} : { basedOn }),
    });

  it('is a new draft, with the pages of the version it is based on that it still cites', async () => {
    await open('roofing');
    await finishDraft(await held(), DRAFT);
    const document = { ...ROOFING_PLAYBOOK, sources: SOURCES.slice(1) };
    expect(await edit(document, 1)).toEqual({ segment: 'roofing', version: 2, document });
    expect(await edit(ROOFING_PLAYBOOK)).toMatchObject({ version: 3 });
    const versions = await listPlaybookVersions('roofing');
    expect(versions.map((v) => [v.version, v.origin, v.status, v.sources])).toEqual([
      [3, 'edited', 'draft', []],
      [2, 'edited', 'draft', FOUND.slice(1)],
      [1, 'generated', 'draft', FOUND],
    ]);
    expect(versions[1]?.document).toEqual(document);
    expect(await listPlaybookVersions('roofing', 1)).toHaveLength(1);
    expect(await getPlaybookVersion('roofing', 4)).toBeNull();
    expect(await listPlaybookSegments()).toEqual([
      { segment: 'roofing', published: null, generating: false, versions: 3 },
    ]);
    await scratch.admin.query(
      `update platform.knowledge_playbooks set status = 'published', published_at = now()
        where version = 2`,
    );
    await open('roofing');
    expect(await listPlaybookSegments()).toEqual([
      {
        segment: 'roofing',
        published: { version: 2, publishedAt: expect.any(Date) },
        generating: true,
        versions: 4,
      },
    ]);
  });

  it('is refused with a money figure outside the norms, another shape, or an unknown base', async () => {
    await expect(edit(withObjection('Most roofs run $12,000 to $18,000.'))).rejects.toMatchObject({
      code: 'playbook_invalid_document',
      issues: [{ code: 'money_outside_price_norms', path: 'objections[4].response' }],
    });
    await expect(edit({ commonJobs: 'all' })).rejects.toMatchObject({
      code: 'playbook_invalid_document',
    });
    await expect(edit(ROOFING_PLAYBOOK, 9)).rejects.toMatchObject({
      code: 'playbook_unknown_version',
    });
    await open('roofing');
    await expect(edit(ROOFING_PLAYBOOK, 1)).rejects.toMatchObject({
      code: 'playbook_unknown_version',
    });
    await expect(edit(withObjection('A quote\u0000 helps.'))).rejects.toMatchObject({
      code: 'playbook_not_storable',
    });
    expect(await listPlaybookVersions('roofing')).toHaveLength(1);
  });
});

describe('the data of tenants', () => {
  /** The rows of every table outside the platform schemas, as counts and hashes. */
  const tenantTables = async () => {
    const all = authDb('admin', { ...process.env, ...unsafeDbEnv('superuser') });
    return all.query<{ name: string; rows: string }>(
      `select format('%I.%I', n.nspname, c.relname) as name,
              query_to_xml(format('select count(*) as n, sum(hashtext(t::text)::bigint) as h from %I.%I t',
                                  n.nspname, c.relname), false, true, '')::text as rows
         from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where c.relkind = 'r' and n.nspname like 'tenant%' order by 1`,
    );
  };

  it('is never touched: no row of a tenant table changes', async () => {
    const before = await tenantTables();
    expect(before.length).toBeGreaterThan(50);
    expect(before.some((table) => /<n>[1-9]/.test(table.rows))).toBe(true);
    script([...accepted(), step(prose('No.'), 'refusal')]);
    await open('roofing');
    await open('siding');
    expect(await runPlaybookTick()).toMatchObject({ kind: 'draft' });
    expect(await runPlaybookTick()).toMatchObject({ kind: 'failed' });
    await saveEdited({
      segment: 'roofing',
      document: ROOFING_PLAYBOOK,
      basedOn: 1,
      staffId: STAFF,
    });
    expect(await tenantTables()).toEqual(before);
  });
});
