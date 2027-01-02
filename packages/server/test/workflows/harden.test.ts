// The hardening pass of the workflow engine (step T08ES15; docs/design/part-08.md 2.30 to 2.44,
// 4.5, 5): what the engine's paths must keep, read from its source so that a later change that
// opens another path fails here. Pure: no database.
// - Record effects: only `createRecord` and `updateRecord` write records, through the run's
//   principal's store with the step run's command id; no engine file names a record table and
//   none builds a store: the role principal's is built in `role-access.ts` (`roleAccess`), the
//   person's by `accessFor`.
// - Starts: `startRun` has the four callers of design 4.5 (the trigger job, `workflows.start`,
//   schedules, incoming calls), each behind `isStartable`; it alone inserts a run. `retryRun`
//   starts no run: it sets the failed run back to `running` and queues its step through
//   `queueStepRun` of `advance.ts`.
// - Status: `workflow_runs.status` is written by `advance.ts`, `cancelRun` and `retryRun` of
//   `runs.ts` and the read-only `pause` of `jobs/workflows-step.ts`; a step run's status moves
//   only in `advance.ts` (`cancelRun` ends it as `cancelled`, `startRun` writes the first one as
//   `queued`).
// - Codes: every code a run or a step fails with is in `RUN_ERROR_CODES` with its text under
//   `workflows.errors`; every code the procedures of the track answer has its text under
//   `workflows.callErrors`; the thirteen procedures of design 4.5 carry their `effect`.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { contract, contractToJson } from '@erp/api-contract';
import { describe, expect, it } from 'vitest';
import en from '../../../i18n/locales/en.json' with { type: 'json' };
import { RUN_ERROR_CODES } from '../../src/workflows/codes.ts';

const src = join(dirname(fileURLToPath(import.meta.url)), '../../src');
const read = (rel: string): string => readFileSync(join(src, rel), 'utf8');

/** The engine's files: `src/workflows/**` and the six jobs, by path below `src`. */
function engineFiles(): { path: string; text: string }[] {
  const inWorkflows = (readdirSync(join(src, 'workflows'), { recursive: true }) as string[])
    .filter((f) => f.endsWith('.ts'))
    .map((f) => `workflows/${f.replaceAll('\\', '/')}`);
  const jobs = readdirSync(join(src, 'jobs'))
    .filter((f) => /^workflows-.*\.ts$/.test(f))
    .map((f) => `jobs/${f}`);
  return [...inWorkflows, ...jobs].map((path) => ({ path, text: read(path) }));
}

/** Every `.ts` file below `src`, by path. */
function allFiles(): { path: string; text: string }[] {
  return (readdirSync(src, { recursive: true }) as string[])
    .filter((f) => f.endsWith('.ts'))
    .map((f) => f.replaceAll('\\', '/'))
    .map((path) => ({ path, text: read(path) }));
}

/** The text of the exported function `name` of `text`: from its line to the next top-level `}`. */
function functionBody(text: string, name: string): string {
  const start = text.indexOf(`export async function ${name}(`);
  if (start < 0) throw new Error(`no function ${name}`);
  const end = text.indexOf('\n}\n', start);
  return text.slice(start, end < 0 ? undefined : end);
}

/** The SQL statements of `text` that start with `verb` on `table` (to the closing backtick). */
function statements(text: string, verb: RegExp, table: string): string[] {
  const out: string[] = [];
  const head = new RegExp(`${verb.source}\\s+tenant\\.${table}\\b`, 'gi');
  for (const m of text.matchAll(head)) {
    const end = text.indexOf('`', m.index);
    out.push(text.slice(m.index, end < 0 ? undefined : end));
  }
  return out;
}

describe('T08ES15 paths: record effects', () => {
  it('createRecord and updateRecord write through the principal’s store with the step run’s command id, or that of its first try', () => {
    expect(read('workflows/steps/tries.ts')).toMatch(
      /recordCommand = [^;]*\?\.commandId \?\? ctx\.stepRun\.commandId;/,
    );
    const create = read('workflows/steps/createRecord.ts');
    expect(create).toMatch(/ctx\.principal\.store\.create\(step\.typeId, \{/);
    expect(create).toContain('commandId: recordCommand(ctx)');
    const update = read('workflows/steps/updateRecord.ts');
    expect(update).toContain('const store = ctx.principal.store;');
    expect(update).toMatch(/store\.update\(target\.typeId, target\.id, \{/);
    expect(update).toContain('commandId: recordCommand(ctx)');
  });

  it('no other engine file writes a record: no record table, no other store write, one store built', () => {
    for (const { path, text } of engineFiles()) {
      expect(text, path).not.toMatch(/tenant\.record(s|_[a-z_]+)\b/);
      const writes = [...text.matchAll(/\.store\.(create|update|remove|delete|restore)\(/g)];
      const allowed = ['workflows/steps/createRecord.ts', 'workflows/steps/updateRecord.ts'];
      if (!allowed.includes(path))
        expect(
          writes.map((m) => m[0]),
          path,
        ).toEqual([]);
      expect(text, path).not.toContain('createRecordStore(');
    }
    // The role principal's store is built from the published configuration by `roleAccess`
    // (`role-access.ts`, the one store built there, held to the same rules as the engine's
    // files), the person's by the code a request of theirs runs (`accessFor`), each again at
    // every step (`principalFor`).
    const access = read('role-access.ts');
    expect(access).not.toMatch(/tenant\.record(s|_[a-z_]+)\b/);
    expect(access).not.toMatch(/\.store\.(create|update|remove|delete|restore)\(/);
    // The role's rules, narrowed to the kinds of record of the tenant's offer (design part 42, 4.4).
    expect(access).toContain(
      'const policy = await withinOffer(db.tenantId, buildServicePolicy(roles), schema);',
    );
    expect(access.match(/createRecordStore\(/g)).toHaveLength(1);
    expect(access).toContain('createRecordStore({ db, schema, policy, actor })');
    const principal = read('workflows/principal.ts');
    expect(principal).toContain('await roleAccess(db, roleId, requestId)');
    expect(principal).toContain('await accessFor({');
    expect(principal).toContain('await tenantMember(db.tenantId, userId)');
    expect(read('jobs/workflows-step.ts')).toContain(
      'const principal = await principalFor(ctx.db, run, stepRun.id);',
    );
  });
});

describe('T08ES15 paths: how a run starts and resumes', () => {
  it('startRun has the four callers of design 4.5, each behind isStartable, and alone inserts a run', () => {
    const callers = allFiles()
      .filter(({ text }) => /\bstartRun\(/.test(text))
      .map(({ path }) => path)
      .filter((path) => path !== 'workflows/runs.ts')
      .sort();
    expect(callers).toEqual([
      'jobs/workflows-trigger.ts',
      'procedures/workflows.ts',
      'workflows/hooks.ts',
      'workflows/schedules.ts',
    ]);
    // The trigger job starts what `matchRecordEvent` (triggers.ts) found, and that is startable.
    for (const path of [
      'workflows/triggers.ts',
      'procedures/workflows.ts',
      'workflows/hooks.ts',
      'workflows/schedules.ts',
      'workflows/runs.ts',
    ]) {
      expect(read(path), path).toMatch(
        /isStartable\(body, '(record|button|webhook|schedule)'\)|isStartable\(body, kind\)/,
      );
    }
    const inserts = allFiles().flatMap(({ path, text }) =>
      statements(text, /insert\s+into/, 'workflow_runs').map(() => path),
    );
    expect(inserts).toEqual(['workflows/runs.ts']);
  });

  it('retryRun starts no run: the failed run is running again and its step is queued anew', () => {
    const retry = functionBody(read('workflows/runs.ts'), 'retryRun');
    expect(retry).not.toMatch(/\bstartRun\(/);
    expect(retry).toContain("if (run.status !== 'failed')");
    expect(retry).toContain("set status = 'running'");
    expect(retry).toContain('await queueStepRun(tx, run.id, stepId)');
    // `queueStepRun` gives the step run a fresh id and a fresh command id.
    const queue = functionBody(read('workflows/advance.ts'), 'queueStepRun');
    expect(queue).toContain('const stepRunId = newId();');
    expect(queue).toContain('[tx.tenantId, stepRunId, runId, stepId, newId(), outboxId]');
  });
});

describe('T08ES15 paths: who writes a run’s status and moves a step', () => {
  it('workflow_runs.status: advance.ts, cancelRun and retryRun of runs.ts, the pause of the step job', () => {
    const writers = new Map<string, string[]>();
    for (const { path, text } of allFiles()) {
      for (const sql of statements(text, /update/, 'workflow_runs')) {
        if (!/\bstatus\s*=/.test(sql)) continue;
        writers.set(path, [...(writers.get(path) ?? []), sql]);
      }
    }
    expect([...writers.keys()].sort()).toEqual([
      'jobs/workflows-step.ts',
      'workflows/advance.ts',
      'workflows/runs.ts',
    ]);
    const runs = read('workflows/runs.ts');
    const inRuns = writers.get('workflows/runs.ts') ?? [];
    expect(inRuns).toHaveLength(2);
    expect(functionBody(runs, 'cancelRun')).toContain("set status = 'cancelled'");
    expect(functionBody(runs, 'retryRun')).toContain("set status = 'running'");
    // The pause only marks an open run `paused`; it moves no step.
    const pause = writers.get('jobs/workflows-step.ts') ?? [];
    expect(pause).toHaveLength(1);
    expect(pause[0]).toContain("set status = 'paused'");
    expect(pause[0]).toContain("status in ('running', 'waiting')");
  });

  it('a step run’s status moves only in advance.ts (a cancel ends it; a start writes the first)', () => {
    const elsewhere: string[] = [];
    for (const { path, text } of allFiles()) {
      if (path === 'workflows/advance.ts') continue;
      for (const sql of statements(text, /update/, 'workflow_step_runs')) {
        if (!/\bstatus\s*=/.test(sql)) continue;
        expect(path).toBe('workflows/runs.ts');
        expect(sql).toContain("set status = 'cancelled'");
        elsewhere.push('cancel');
      }
      for (const sql of statements(text, /insert\s+into/, 'workflow_step_runs')) {
        expect(path).toBe('workflows/runs.ts');
        expect(sql).toContain("1, 'queued'");
        elsewhere.push('first');
      }
    }
    expect(elsewhere.sort()).toEqual(['cancel', 'first']);
    // advance.ts moves a step to each of its states.
    const moves = statements(read('workflows/advance.ts'), /update/, 'workflow_step_runs')
      .map((sql) => /set status = '([a-z]+)'/.exec(sql)?.[1])
      .filter((v) => v !== undefined)
      .sort();
    expect(moves).toEqual(['done', 'failed', 'waiting', 'waiting']);
  });
});

const keysOf = (o: unknown): string[] => Object.keys((o ?? {}) as object).sort();

describe('T08ES15 codes', () => {
  it('every code a run fails with is in RUN_ERROR_CODES, each with its text, and no other text', () => {
    const codes = new Set<string>(RUN_ERROR_CODES);
    for (const { path, text } of engineFiles()) {
      for (const m of text.matchAll(/new RunFailure\('([a-z_]+)'\)/g)) {
        expect(codes.has(m[1] as string), `${path}: ${m[1]}`).toBe(true);
      }
      for (const m of text.matchAll(/kind: 'fail', code: '([a-z_]+)'/g)) {
        expect(codes.has(m[1] as string), `${path}: ${m[1]}`).toBe(true);
      }
    }
    expect(keysOf(en.workflows.errors)).toEqual([...RUN_ERROR_CODES].sort());
  });

  it('every code the procedures of the track answer has its text under workflows.callErrors', () => {
    const found = new Set<string>([
      'generic',
      'forbidden',
      'not_found',
      'conflict',
      'tenant_read_only',
    ]);
    const issueCodes = [
      'procedures/workflows.ts',
      'procedures/approvals.ts',
      'procedures/workflow-hooks.ts',
      'workflows/runs.ts',
      'workflows/approvals.ts',
      'workflows/hooks.ts',
      'workflows/publish-check.ts',
    ];
    for (const path of issueCodes) {
      const text = read(path);
      for (const m of text.matchAll(/\bcode: '([a-z_]+)'/g)) found.add(m[1] as string);
      for (const m of text.matchAll(/ApprovalConflictError\('([a-z_]+)'\)/g)) {
        found.add(m[1] as string);
      }
      if (path.startsWith('procedures/')) {
        for (const m of text.matchAll(/\breason: '([a-z_]+)'/g)) found.add(m[1] as string);
      }
    }
    // The answers the procedures and the engine give today (a new one needs its text).
    for (const code of ['not_failed', 'command_used', 'decided', 'id_taken', 'too_many_active']) {
      expect(found.has(code), code).toBe(true);
    }
    const texts = en.workflows.callErrors as Record<string, string>;
    for (const code of found) {
      expect(typeof texts[code] === 'string' && texts[code] !== '', `callErrors.${code}`).toBe(
        true,
      );
    }
  });

  it('the thirteen procedures of design 4.5 carry the effect it names', () => {
    const want: Record<string, 'read' | 'change'> = {
      'workflows.list': 'read',
      'workflows.runs': 'read',
      'workflows.runGet': 'read',
      'workflows.cancel': 'change',
      'workflows.retry': 'change',
      'workflows.start': 'change',
      'workflowHooks.list': 'read',
      'workflowHooks.create': 'change',
      'workflowHooks.rotate': 'change',
      'workflowHooks.remove': 'change',
      'approvals.list': 'read',
      'approvals.get': 'read',
      'approvals.decide': 'change',
    };
    const effects = new Map(
      contractToJson(contract).procedures.map((p) => [
        String(p.path).replaceAll('/', '.'),
        (p.meta as { effect?: string }).effect,
      ]),
    );
    for (const [name, effect] of Object.entries(want)) {
      expect(effects.get(name), name).toBe(effect);
    }
  });
});
