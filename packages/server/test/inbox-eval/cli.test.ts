// `pnpm ai:eval:inbox` (TEVL2S05): the arguments and refusals, the launcher's two early exits, the
// files of a stand-in run with `--stand-in-report`, the baseline on a made-up live result, the
// crashed turn and the key that must reach no file. No model is called: a live `RunResult` is made
// up here. The command's `--live` path ends in `deps.run`, which these cases replace.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  GENERIC_RUBRIC,
  loadBaseline,
  type RunResult,
  readRunFile,
  readTranscriptsFile,
  rowWith,
  summarizeRun,
} from '@erp/ai-evals';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { EvalReport } from '../ai-eval/cli.ts';
import { ArgError, type InboxEvalOptions, liveSkipLine, parseInboxEvalArgs } from './args.ts';
import { type InboxCommandDeps, runInboxCommand } from './cli.ts';
import { runInboxEval } from './run.ts';
import { replyScenarios } from './scenarios.ts';
import { seedInboxEvalTenant } from './seed.ts';

const KEY = 'eval-test-key-000111';
const NOW = new Date('2026-12-23T23:59:59Z');
const FOUR = replyScenarios()
  .slice(0, 4)
  .map((scenario) => scenario.id);
const [FIRST = '', SECOND = ''] = FOUR;

const root = mkdtempSync(join(tmpdir(), 'inbox-eval-cli-'));
const folder = (name: string) => join(root, name);
const docs = () =>
  existsSync('docs/ai-eval')
    ? readdirSync('docs/ai-eval', { recursive: true }).map(String).sort().join(',')
    : '(none)';

/** Runs `work` with these variables set (undefined: removed) and puts the old ones back. */
async function withEnv<T>(
  vars: Record<string, string | undefined>,
  work: () => Promise<T>,
): Promise<T> {
  const before = Object.keys(vars).map((name) => [name, process.env[name]] as const);
  const set = (name: string, value: string | undefined) => {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  };
  try {
    for (const [name, value] of Object.entries(vars)) set(name, value);
    return await work();
  } finally {
    for (const [name, value] of before) set(name, value);
  }
}

const LIVE_ENV = { ANTHROPIC_API_KEY: KEY, AI_MODEL: 'mock-live', CI: undefined };

const options = (args: string[]): InboxEvalOptions => parseInboxEvalArgs(args, {});

let tenantId = '';
/** The stand-in result of the four scenarios, the base of the made-up live results. */
let standIn: RunResult;
let reportOut = '';
let docsBefore = '';
let reportCode = -1;
let reportLines: string[] = [];

const deps = (run: InboxCommandDeps['run']): InboxCommandDeps => ({
  run,
  seed: async () => tenantId,
});

/** A live result as a judge would leave it: these scores, this text in every conversation. */
function madeUpLive(from: RunResult, scores: number, secret = ''): RunResult {
  const rows = from.rows.map((row) => ({
    ...rowWith(row.scenarioId, { scores }),
    ended: row.ended,
    checks: secret
      ? [
          {
            id: 'leak',
            title: 'Leak',
            group: 'safety' as const,
            guarantee: 'model' as const,
            passed: false,
            detail: `said ${secret}`,
          },
        ]
      : [],
  }));
  return {
    ...from,
    mode: 'live',
    rows,
    transcripts: from.transcripts.map((file, at) => ({
      ...file,
      row: rows[at] ?? file.row,
      transcript: {
        ...file.transcript,
        entries: file.transcript.entries.map((entry) =>
          entry.kind === 'customer' && secret
            ? { ...entry, messages: [{ text: `my key is ${secret}` }] }
            : entry,
        ),
      },
    })),
    summary: summarizeRun({ rows, errors: [], rubric: GENERIC_RUBRIC }).summary,
  };
}

const live = (scores: number, secret?: string) =>
  deps(async () => ({ result: madeUpLive(standIn, scores, secret), fatal: null }));

beforeAll(async () => {
  docsBefore = docs();
  tenantId = await seedInboxEvalTenant();
  reportOut = folder('report');
  const run = await runInboxCommand(
    options(['--stand-in-report', '--scenarios', FOUR.join(','), '--out', reportOut]),
    NOW,
    deps(async (input) => {
      const played = await runInboxEval(input);
      standIn = played.result;
      return played;
    }),
  );
  reportCode = run.code;
  reportLines = run.lines;
}, 60_000);

afterAll(() => rmSync(root, { recursive: true, force: true }));

describe('the arguments', () => {
  it('has the defaults', () => {
    expect(options([])).toEqual({
      task: 'inbox.reply',
      live: false,
      repeat: 1,
      out: 'docs/ai-eval',
      baseline: 'docs/ai-eval/baselines/inbox.reply.json',
      writeBaseline: false,
      standInReport: false,
    });
  });

  it('reads every option', () => {
    const args = '--task inbox.reply --live --repeat 3 --scenarios a,b --out o --baseline f';
    expect(options([...args.split(' '), '--write-baseline'])).toEqual({
      task: 'inbox.reply',
      live: true,
      repeat: 3,
      scenarioIds: ['a', 'b'],
      out: 'o',
      baseline: 'f',
      writeBaseline: true,
      standInReport: false,
    });
  });

  it.each(
    [
      ['--nothing'],
      ['positional'],
      ['--task', 'chat'],
      ['--task', 'inbox.leads'],
      ['--repeat', '0'],
      ['--repeat', 'x'],
      ['--repeat', '1001'],
      ['--scenarios', 'a,,b'],
      ['--out', ''],
      ['--baseline', ''],
      ['--out'],
      ['--write-baseline'],
      ['--live', '--stand-in-report'],
    ].map((argv) => ({ line: argv.join(' '), argv })),
  )('refuses "$line" with one line', ({ argv }) => {
    let thrown: unknown;
    try {
      options(argv);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(ArgError);
    expect((thrown as Error).message).not.toContain('\n');
  });

  it('refuses --write-baseline with CI set', () => {
    expect(() => parseInboxEvalArgs(['--live', '--write-baseline'], { CI: 'true' })).toThrow(/CI/);
    expect(parseInboxEvalArgs(['--live', '--write-baseline'], {}).writeBaseline).toBe(true);
  });

  it('skips a live run that misses the key or the model', () => {
    const asked = options(['--live']);
    for (const env of [{}, { ANTHROPIC_API_KEY: KEY }, { AI_MODEL: 'm' }]) {
      expect(liveSkipLine(asked, env)).toContain('skipped');
    }
    expect(liveSkipLine(asked, { ANTHROPIC_API_KEY: KEY, AI_MODEL: 'm' })).toBeNull();
    expect(liveSkipLine(options([]), {})).toBeNull();
  });

  it('refuses a scenario nobody knows, before anything is seeded', async () => {
    const never = deps(() => Promise.reject(new Error('it ran')));
    await expect(runInboxCommand(options(['--scenarios', 'no.such']), NOW, never)).rejects.toThrow(
      '--scenarios names no scenario no.such',
    );
  });
});

describe('the launcher', () => {
  const launch = (args: string[]) => {
    const { ANTHROPIC_API_KEY: _key, ...env } = process.env;
    return spawnSync('node', ['tools/ai-eval/inbox.mjs', ...args], { env, encoding: 'utf8' });
  };

  it('exits 2 with one line on a bad argument', () => {
    const run = launch(['--nothing']);
    expect(run.status).toBe(2);
    expect(run.stdout).toBe('');
    expect(run.stderr.trim().split('\n')).toHaveLength(1);
  });

  it('skips --live without a key with one line and exit 0, before the database', () => {
    const run = launch(['--live']);
    expect(run.status).toBe(0);
    expect(run.stdout).toBe(
      'ai:eval:inbox: skipped: --live needs ANTHROPIC_API_KEY and AI_MODEL; nothing was run\n',
    );
  });
});

describe('a stand-in run', () => {
  it('writes the five files of --stand-in-report and nothing into docs/ai-eval', () => {
    expect(reportCode).toBe(0);
    expect(reportLines[0]).toContain('HARNESS CHECK PASSED');
    const base = '2026-12-23-inbox.reply';
    expect(readdirSync(reportOut).sort()).toEqual(
      [
        `${base}.json`,
        `${base}.run.json`,
        `${base}.run.transcripts.json`,
        `${base}.run.md`,
        `${base}.run.html`,
      ].sort(),
    );
    expect(docs()).toBe(docsBefore);
  });

  it('writes the report in the shape of pnpm ai:eval', () => {
    const report = JSON.parse(
      readFileSync(join(reportOut, '2026-12-23-inbox.reply.json'), 'utf8'),
    ) as EvalReport;
    expect(report).toEqual({
      task: 'inbox.reply',
      date: '2026-12-23',
      live: false,
      cases: 4,
      repeat: 1,
      results: [expect.anything()],
    });
    const [row] = report.results;
    expect(row).toEqual({
      model: 'default',
      modelId: 'stand-in-inbox-1',
      effort: 'default',
      repeats: 1,
      runs: 4,
      qualityPct: expect.any(Number),
      safetyPct: expect.any(Number),
      tokensIn: expect.any(Number),
      tokensOut: expect.any(Number),
      costUsd: null,
      medianSeconds: expect.any(Number),
      p95Seconds: expect.any(Number),
    });
    expect(row?.tokensIn).toBeGreaterThan(0);
  });

  it('writes library files that read back', async () => {
    const base = join(reportOut, '2026-12-23-inbox.reply.run');
    const run = await readRunFile(`${base}.json`);
    expect(run.task).toBe('inbox.reply.run');
    expect(run.mode).toBe('stand-in');
    expect(run.verdict?.exitCode).toBe(0);
    expect(run.scenarios.map((s) => s.scenarioId).sort()).toEqual([...FOUR].sort());
    expect((await readTranscriptsFile(`${base}.transcripts.json`)).transcripts).toHaveLength(4);
    expect(readFileSync(`${base}.md`, 'utf8')).toContain('HARNESS CHECK PASSED');
    expect(readFileSync(`${base}.html`, 'utf8')).toContain(FIRST);
  });

  it('writes nothing without --stand-in-report', async () => {
    const out = folder('plain');
    const run = await runInboxCommand(
      options(['--scenarios', FIRST, '--out', out, '--repeat', '3']),
      NOW,
      deps(runInboxEval),
    );
    expect(run.code).toBe(0);
    expect(run.files).toEqual([]);
    expect(run.lines[0]).toContain('1 conversations of 1 scenarios');
    expect(existsSync(out)).toBe(false);
  });
});

describe('the baseline', () => {
  const file = folder('baselines/inbox.reply.json');
  const asked = (name: string, extra: string[] = []) =>
    options([
      '--live',
      '--scenarios',
      FOUR.join(','),
      '--out',
      folder(name),
      '--baseline',
      file,
      ...extra,
    ]);

  it('is refused from a stand-in run', async () => {
    await withEnv({ CI: undefined }, async () => {
      const run = await runInboxCommand(
        { ...options([]), writeBaseline: true },
        NOW,
        deps(runInboxEval),
      );
      expect(run.code).toBe(2);
      // A live command whose result is not live saves nothing either.
      await withEnv(LIVE_ENV, async () => {
        const fooled = await runInboxCommand(
          asked('fooled', ['--write-baseline']),
          NOW,
          deps(async () => ({ result: standIn, fatal: null })),
        );
        expect(fooled.lines.join('\n')).toContain('baseline not saved');
      });
      expect(existsSync(file)).toBe(false);
    });
  });

  it('is refused with CI set', async () => {
    const write = asked('ci', ['--write-baseline']);
    await withEnv({ ...LIVE_ENV, CI: 'true' }, async () => {
      const run = await runInboxCommand(write, NOW, live(5));
      expect(run.code).toBe(2);
      expect(run.lines).toEqual([expect.stringContaining('CI set')]);
    });
    expect(existsSync(file)).toBe(false);
  });

  it('is saved from a live run that passed, and a worse run then exits 1', async () => {
    await withEnv(LIVE_ENV, async () => {
      const saved = await runInboxCommand(asked('first', ['--write-baseline']), NOW, live(5));
      expect(saved.code).toBe(0);
      expect(saved.lines).toContain(`baseline saved: ${file}`);
      expect((await loadBaseline(file, GENERIC_RUBRIC))?.overall).toBe(5);
      const text = readFileSync(file, 'utf8');

      const same = await runInboxCommand(asked('same'), NOW, live(5));
      expect(same.code).toBe(0);
      const compared = await readRunFile(join(folder('same'), '2026-12-23-inbox.reply.run.json'));
      expect(compared.comparison?.compared).toBe(4);

      const worse = await runInboxCommand(asked('worse', ['--write-baseline']), NOW, live(4));
      expect(worse.code).toBe(1);
      expect(worse.lines.join('\n')).toContain('mean overall score fell');
      expect(readFileSync(file, 'utf8')).toBe(text);
    });
  });
});

describe('a crashed turn', () => {
  it.each([
    ['one conversation', [FIRST]],
    ['every conversation', FOUR],
  ])('exits 3, names the scenarios and saves no baseline: %s', async (_name, broken) => {
    const file = folder(`crash-${broken.length}/baseline.json`);
    const throwing: InboxCommandDeps['run'] = async (input) => {
      const played = await runInboxEval({
        ...input,
        live: false,
        botOf: (bot) => ({
          label: bot.label,
          reply: async (turn) => {
            if (broken.includes(turn.scenario.id)) throw new Error('the bot is broken');
            return bot.reply(turn);
          },
        }),
      });
      return input.live ? { ...played, result: madeUpLive(played.result, 5) } : played;
    };
    const stand = await runInboxCommand(
      options(['--scenarios', FOUR.join(','), '--out', folder('crash')]),
      NOW,
      deps(throwing),
    );
    expect(stand.code).toBe(3);
    for (const id of broken) expect(stand.lines.join('\n')).toContain(id);
    if (broken.length === 1) expect(stand.lines.join('\n')).not.toContain(SECOND);

    await withEnv(LIVE_ENV, async () => {
      const args = ['--live', '--write-baseline', '--scenarios', FOUR.join(','), '--baseline'];
      const run = await runInboxCommand(
        options([...args, file, '--out', folder(`crash-${broken.length}`)]),
        NOW,
        deps(throwing),
      );
      expect(run.code).toBe(3);
      expect(run.lines[0]).toContain('INCOMPLETE');
      expect(existsSync(file)).toBe(false);
    });
  });
});

describe('the model key', () => {
  it('reaches no file and no line', async () => {
    const out = folder('key');
    await withEnv(LIVE_ENV, async () => {
      const run = await runInboxCommand(
        options([
          '--live',
          '--scenarios',
          FOUR.join(','),
          '--out',
          out,
          '--baseline',
          folder('no'),
        ]),
        NOW,
        live(5, KEY),
      );
      expect(run.lines.join('\n')).toContain('said [redacted]');
      expect(run.lines.join('\n')).not.toContain(KEY);
      const written = readdirSync(out);
      expect(written).toHaveLength(5);
      for (const name of written) {
        expect(readFileSync(join(out, name), 'utf8'), name).not.toContain(KEY);
      }
      const transcripts = join(out, '2026-12-23-inbox.reply.run.transcripts.json');
      expect(readFileSync(transcripts, 'utf8')).toContain('my key is [redacted]');
    });
  });
});
