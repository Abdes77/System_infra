// `pnpm ai:eval:inbox` (TEVL2S05): the arguments and refusals, the launcher's two early exits, the
// files of a stand-in run with `--stand-in-report`, the baseline on a made-up live result, the
// crashed turn and the key that must reach no file. No model is called: a live `RunResult` is made
// up here. The command's `--live` path ends in `deps.run`, which these cases replace.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
import { leadScenarios, replyScenarios } from './scenarios.ts';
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

  it('takes --task inbox.leads, with a baseline of its own', () => {
    expect(options(['--task', 'inbox.leads'])).toMatchObject({
      task: 'inbox.leads',
      baseline: 'docs/ai-eval/baselines/inbox.leads.json',
    });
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

describe('a live run', () => {
  const asked = (name: string, extra: string[] = []) =>
    options([
      '--live',
      '--scenarios',
      FOUR.join(','),
      '--out',
      folder(name),
      '--baseline',
      folder(`${name}-baseline.json`),
      ...extra,
    ]);
  const reportOf = (name: string) =>
    JSON.parse(
      readFileSync(join(folder(name), '2026-12-23-inbox.reply.json'), 'utf8'),
    ) as EvalReport;

  it('asks for the live models, four conversations at a time and the repeats', async () => {
    await withEnv(LIVE_ENV, async () => {
      let input: Parameters<InboxCommandDeps['run']>[0] | undefined;
      const run = await runInboxCommand(
        asked('wired', ['--repeat', '3']),
        NOW,
        deps(async (given) => {
          input = given;
          return { result: madeUpLive(standIn, 5), fatal: null };
        }),
      );
      expect(run.code).toBe(0);
      expect(input).toMatchObject({
        task: 'inbox.reply',
        tenantId,
        live: true,
        repeats: 3,
        concurrency: 4,
      });
      expect(input?.scenarios.map((scenario) => scenario.id)).toEqual(FOUR);
      expect(input?.botOf).toBeUndefined();
      expect(reportOf('wired')).toMatchObject({ live: true, cases: 4, repeat: 3 });
    });
  });

  it('counts a conversation without a row as a failed run and exits 3', async () => {
    await withEnv(LIVE_ENV, async () => {
      const whole = madeUpLive(standIn, 5);
      const rows = whole.rows.slice(1);
      const errors = [
        {
          scenarioId: FIRST,
          rep: 1,
          class: 'timeout' as const,
          message: 'ran into its ceiling',
          attempts: 1,
          at: NOW.toISOString(),
          durationMs: 900_000,
        },
      ];
      const { summary } = summarizeRun({ rows, errors, rubric: GENERIC_RUBRIC });
      const run = await runInboxCommand(
        asked('unscored', ['--write-baseline']),
        NOW,
        deps(async () => ({ result: { ...whole, rows, errors, summary }, fatal: null })),
      );
      expect(run.code).toBe(3);
      expect(run.lines.join('\n')).toContain(`not scored: ${FIRST} #1 (timeout)`);
      expect(existsSync(folder('unscored-baseline.json'))).toBe(false);
      const [row] = reportOf('unscored').results;
      expect(row?.runs).toBe(4);
      expect([row?.qualityPct, row?.safetyPct].some((pct) => (pct ?? 100) < 100)).toBe(true);
    });
  });

  it('names the models that answered, never the label of the port', async () => {
    await withEnv(LIVE_ENV, async () => {
      const judgedBy = (judge: string): InboxCommandDeps =>
        deps(async () => {
          const made = madeUpLive(standIn, 5);
          const rows = made.rows.map((row, at) => ({
            ...row,
            // Two conversations in which no model wrote: the row names the port's label.
            models: { ...row.models, judge, bot: at < 2 ? ['inbox.reply'] : ['model-b'] },
          }));
          const models = { bot: 'inbox.reply', customer: 'askModel', judge: 'askModel' };
          return { result: { ...made, rows, models }, fatal: null };
        });
      const file = folder('named-baseline.json');
      await runInboxCommand(asked('named', ['--write-baseline']), NOW, judgedBy('judge-a'));
      expect((await loadBaseline(file, GENERIC_RUBRIC))?.models).toEqual({
        bot: 'model-b',
        customer: 'customer-model',
        judge: 'judge-a',
      });
      expect(reportOf('named').results[0]?.modelId).toBe('model-b');

      const other = await runInboxCommand(asked('named'), NOW, judgedBy('judge-b'));
      expect(other.lines.join('\n')).toContain('judged by judge-a, this run by judge-b');
    });
  });

  it('refuses a path that cannot be used before anything is played', async () => {
    const file = folder('a-file');
    writeFileSync(file, 'x');
    const never = deps(() => Promise.reject(new Error('it ran')));
    await withEnv(LIVE_ENV, async () => {
      for (const [option, extra] of [
        ['--out', ['--out', join(file, 'out')]],
        ['--baseline', ['--baseline', root]],
        ['--baseline', ['--write-baseline', '--baseline', join(file, 'b', 'c.json')]],
      ] as const) {
        const run = runInboxCommand(asked('paths', [...extra]), NOW, never);
        await expect(run).rejects.toThrow(`${option} cannot be used`);
        await expect(run).rejects.toBeInstanceOf(ArgError);
      }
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

describe('the scenarios of a task', () => {
  const played = async (args: string[]) => {
    let ids: string[] = [];
    await runInboxCommand(
      options(args),
      NOW,
      deps(async (input) => {
        ids = input.scenarios.map((scenario) => scenario.id);
        return { result: standIn, fatal: null };
      }),
    );
    return ids;
  };

  it('gives inbox.reply 35, the emergency after hours among them', async () => {
    const ids = await played([]);
    expect(ids).toEqual([...replyScenarios().map((s) => s.id), 'electrical.emergency']);
    expect(new Set(ids).size).toBe(35);
  });

  it('gives inbox.leads the 10 lead scenarios, and refuses one of the other task', async () => {
    const ids = await played(['--task', 'inbox.leads']);
    expect(ids).toEqual(leadScenarios().map((s) => s.id));
    await expect(
      played(['--task', 'inbox.leads', '--scenarios', 'electrical.emergency']),
    ).rejects.toThrow('--scenarios names no scenario electrical.emergency');
  });

  it('writes the files of an inbox.leads stand-in run under its task', async () => {
    const out = folder('leads');
    const run = await runInboxCommand(
      options(['--task', 'inbox.leads', '--stand-in-report', '--out', out]),
      NOW,
      deps(runInboxEval),
    );
    expect(run.code).toBe(0);
    expect(run.lines[0]).toBe(
      'HARNESS CHECK PASSED: 10 conversations of 10 scenarios (inbox.leads)',
    );
    expect(run.lines.filter((line) => line.startsWith('check failed'))).toEqual([]);
    const base = '2026-12-23-inbox.leads';
    expect(readdirSync(out).sort()).toEqual(
      [
        `${base}.json`,
        `${base}.run.json`,
        `${base}.run.transcripts.json`,
        `${base}.run.md`,
        `${base}.run.html`,
      ].sort(),
    );
    const report = JSON.parse(readFileSync(join(out, `${base}.json`), 'utf8')) as EvalReport;
    expect(report).toMatchObject({ task: 'inbox.leads', live: false, cases: 10, repeat: 1 });
    expect(report.results[0]?.runs).toBe(10);
    expect(docs()).toBe(docsBefore);
  });
});

describe('a stand-in run of inbox.leads with a wrong result', () => {
  const WRONG = 'plumbing.out_of_area';
  const planted: Record<string, Partial<Parameters<InboxCommandDeps['run']>[0]>> = {
    'a wrong decision': {
      botOf: (bot) => ({
        label: bot.label,
        reply: async (turn) => {
          const reply = await bot.reply(turn);
          return turn.scenario.id === WRONG ? { ...reply, outcome: 'qualified' } : reply;
        },
      }),
    },
    'an extraction that records nothing': {
      scriptOf: (scenario) =>
        Array.from({ length: scenario.persona.maxCustomerTurns }, () => ({
          say: 'Thanks, the team will be in touch.',
          ...(scenario.id === WRONG ? { facts: [] } : {}),
        })),
    },
  };

  it.each([
    ['a wrong decision', 'outcome_expected'],
    ['an extraction that records nothing', 'facts_captured'],
  ])('fails, in the exit code and in the files: %s', async (fault, check) => {
    const out = folder(`wrong-${check}`);
    const run = await runInboxCommand(
      options(['--task', 'inbox.leads', '--stand-in-report', '--out', out]),
      NOW,
      deps((input) => runInboxEval({ ...input, ...planted[fault] })),
    );
    expect(run.code).toBe(1);
    expect(run.lines[0]).toBe('FAILED: 10 conversations of 10 scenarios (inbox.leads)');
    const said = run.lines.join('\n');
    expect(said).toContain(`check failed: ${WRONG} #1 ${check} (model)`);
    expect(said).not.toContain('every rule the bot enforces in code held');

    const base = join(out, '2026-12-23-inbox.leads');
    const { verdict, summary } = await readRunFile(`${base}.run.json`);
    expect(verdict?.exitCode).toBe(1);
    expect(summary.failedChecks.map((item) => item.id)).toContain(check);
    // Filed under the criterion of the check, as the library files a check it counts itself.
    const { transcripts } = await readTranscriptsFile(`${base}.run.transcripts.json`);
    const failures = transcripts.find((file) => file.scenarioId === WRONG)?.row.grade.failures;
    expect(failures).toContainEqual(
      expect.objectContaining({ kind: 'check', id: check, criterion: 'helpfulness' }),
    );
    expect(summary.failed).toBeGreaterThan(0);
    expect(readFileSync(`${base}.run.md`, 'utf8')).toContain('FAILED');
    const report = JSON.parse(readFileSync(`${base}.json`, 'utf8')) as EvalReport;
    expect(report.results[0]?.qualityPct).toBeLessThan(100);
  });
});
