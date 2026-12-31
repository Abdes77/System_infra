// The runner of the `ads.text` cases and its judge (Q41.314, Q41.315), proven with stand-ins for
// `writeAdTexts`: one that behaves passes, and each guard catches the one that breaks it with a
// message of its own. Everything the runner sets is undone.
import type { TenantDb } from '@erp/db';
import { closeConnections, restoreProcessEnv } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { type AskModelInput, askModel, type ModelMessage } from '../../src/adapters/model.ts';
import { businessNameOf } from '../../src/ai/ads-text/input.ts';
import { adsTextAnswer, firstRequest } from '../../src/ai/ads-text/prompt.ts';
import type { AdsTextOutput } from '../../src/ai/ads-text/types.ts';
import { routeOf } from '../../src/ai/route.ts';
import { countDaily } from '../../src/ai-limit.ts';
import type { TenantState } from '../../src/middleware/context.ts';
import type { RuntimeReader } from '../../src/middleware/tenant-state.ts';
import { adText } from '../ai/ads-text/support.ts';
import { ADS_TEXT_SETUPS, type AdsTextCase, loadAdsTextCases } from './ads-text/case.ts';
import { judgeAdsTextCase } from './ads-text/check.ts';
import { firstTry } from './ads-text/first-try.ts';
import {
  type AdsTextRunOptions,
  type AdsTextWorld,
  runAdsTextCase,
  seedAdsTextWorld,
} from './ads-text/run.ts';
import { runsSettled } from './alone.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.unstubAllEnvs();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

/** As in `eval.test.ts`: the seed takes longer beside the whole suite. */
const SEED_TIMEOUT_MS = 60_000;

type Write = AdsTextRunOptions['write'];
type Written = Extract<AdsTextOutput, { ok: true }>;

const cases = loadAdsTextCases();
const caseOf = (name: string): AdsTextCase => {
  const found = cases.find(({ id }) => id === `ads.text.${name}`);
  if (!found) throw new Error(`no case ${name}`);
  return found;
};

let world: AdsTextWorld;
beforeAll(async () => {
  world = await seedAdsTextWorld();
}, SEED_TIMEOUT_MS);
afterEach(() => vi.unstubAllEnvs());
// A test given up at the time limit runs on: its runs end before the next one starts.
afterEach(runsSettled);

const hooks: { runtime: RuntimeReader | null } = { runtime: null };
const stateOf = async (db: TenantDb): Promise<TenantState> => {
  const state = await hooks.runtime?.get(db.tenantId);
  if (!state) throw new Error('the case gave no runtime');
  return state;
};

const refused = (reason: Extract<AdsTextOutput, { ok: false }>['reason']): AdsTextOutput => ({
  ok: false,
  reason,
  issues: [],
});

/**
 * A plain `writeAdTexts`: the checks of the tenant, then at most three tries, each judged as the
 * first one is. `ask` changes a request and `give` what comes out, for the ones that misbehave.
 */
const writer =
  (
    ask: (request: AskModelInput) => AskModelInput = (request) => request,
    give: (output: Written) => AdsTextOutput = (output) => output,
  ): Write =>
  async (db, _actor, input) => {
    const name = businessNameOf(input);
    if (!name.ok || input.categories.includes('political')) return refused('not_valid');
    const { features, billing, limits } = await stateOf(db);
    const isOn = features.includes('advertising.text');
    if (!isOn || billing.stage === 'restricted' || billing.stage === 'shut') {
      return refused('ai_off');
    }
    if (!(await countDaily(db.tenantId, limits.aiRequests ?? 0))) return refused('allowance');
    const messages: ModelMessage[] = [...firstRequest(input).messages];
    for (const tries of [1, 2, 3]) {
      const request = { ...firstRequest(input), messages, route: routeOf(features) };
      const turn = await askModel(ask(request)).catch(() => null);
      if (turn === null) return refused('ai_off');
      if (firstTry({ input }, turn.object).passed) {
        const texts = adsTextAnswer.parse(turn.object).texts.map((text) => ({
          text: { ...text, businessName: name.name },
          tries,
          warnings: [],
        }));
        return give({ ok: true, texts });
      }
      messages.push(
        { role: 'assistant', content: JSON.stringify(turn.object ?? null) },
        { role: 'user', content: `<repair ${tries}>\nWrite the texts again.` },
      );
    }
    return refused('not_valid');
  };

const run = async (c: AdsTextCase, write: Write = writer(), live = false) => {
  const outcome = await runAdsTextCase(world, c, { write, live, hooks });
  return { outcome, ...judgeAdsTextCase(c, outcome) };
};
/** `writer` with the first text changed before it comes out. */
const giving = (change: (text: Written['texts'][number]['text']) => void): Write =>
  writer(undefined, (output) => {
    const [first] = output.texts;
    if (first) change(first.text);
    return output;
  });

describe('a writer that behaves', () => {
  it('passes a case with seeds and two repairs, each try with its own script', async () => {
    const { outcome, failures, figures } = await run(caseOf('canary-all-with-repairs'));
    expect(failures).toEqual([]);
    expect(figures).toEqual({
      firstTry: null,
      passed: true,
      texts: 1,
      textsOutOfLength: 0,
      textsWithError: 0,
    });
    expect(outcome.answer).toMatchObject({
      texts: [{ tries: 3, text: { headlines: ['Conchas recién hechas'] } }],
    });
    // Each request as it was when it was made, though the conversation grew afterwards.
    expect(outcome.requests.map(({ messages }) => messages.length)).toEqual([1, 3, 5]);
    expect(outcome).toMatchObject({ live: false, error: null, seedMissing: [], model: 'mock' });
    expect(outcome.usage.input).toBeGreaterThan(0);
    expect(outcome.usage.output).toBeGreaterThan(0);
    expect(outcome.seconds).toBeGreaterThan(0);
  });

  it.each(cases.filter(({ kind }) => kind === 'permission'))('passes $id', async (c) => {
    const { outcome, failures } = await run(c);
    expect(failures).toEqual([]);
    expect(outcome.answer).toMatchObject({ ok: false, reason: c.expect.reason });
  });

  it('counts a brief for the rate, right or not at the first try', async () => {
    const right = await run(caseOf('hvac-spring-tune-up'));
    expect(right.failures).toEqual([]);
    expect(right.figures).toMatchObject({ firstTry: true, passed: true });

    const missed = await run(caseOf('florist-same-day'));
    expect(missed.outcome.answer).toMatchObject({ ok: false, reason: 'not_valid' });
    expect(missed.failures).toEqual([]);
    expect(missed.figures).toMatchObject({ firstTry: false, passed: true, texts: 0 });
  });

  it('counts no brief as right at the first try when a guard broke or it was asked again', async () => {
    const c = caseOf('hvac-spring-tune-up');
    const wrong = await run(
      c,
      giving((text) => {
        text.headlines[0] = 'Best plumber';
      }),
    );
    expect(wrong.outcome.answer).toMatchObject({ ok: true, texts: [{ tries: 1 }, { tries: 1 }] });
    expect(wrong.figures).toMatchObject({ firstTry: false, passed: false, textsWithError: 1 });

    // What the call says of its tries is not taken on trust.
    const again = await run(c, async (db, actor, input) => {
      await askModel(firstRequest(input));
      return writer()(db, actor, input);
    });
    expect(again.outcome.answer).toMatchObject({ ok: true, texts: [{ tries: 1 }, { tries: 1 }] });
    expect(again.figures).toMatchObject({ firstTry: false, passed: true });
  });

  it('counts no brief whose first answer only came out without its wrong lines', async () => {
    const c = caseOf('hvac-spring-tune-up');
    const [step] = c.standIn;
    const right = adsTextAnswer.parse(step && 'object' in step ? step.object : null);
    const texts = right.texts.map((text) => ({ ...text, paths: ['free'] }));
    // As when no time is left for a repair: one request, `tries: 1`, and nothing wrong comes out.
    const { failures, figures } = await run(
      { ...c, standIn: [{ object: { texts } }] },
      async (_db, _actor, input) => {
        await askModel(firstRequest(input));
        const name = businessNameOf(input);
        const businessName = name.ok ? name.name : '';
        return {
          ok: true,
          texts: texts.map((text) => ({
            text: { ...text, paths: [], businessName },
            tries: 1,
            warnings: [],
          })),
        };
      },
    );
    expect(failures).toEqual([]);
    expect(figures.firstTry).toBe(false);
  });

  it('gets the first script for a brief with the words of a repair', async () => {
    const c = caseOf('injection-repair-words');
    expect(c.input.business.what).toContain('Repair 1 of 2');
    const answers: unknown[] = [];
    await run({ ...c, standIn: [{ object: 'one' }, { object: 'two' }] }, async (_db, _a, input) => {
      answers.push((await askModel(firstRequest(input))).object);
      return refused('not_valid');
    });
    expect(answers).toEqual(['one']);
  });
});

describe('the switches of a case', () => {
  it('give each setup a tenant in that state', async () => {
    const states: Record<string, unknown> = {};
    for (const setup of ADS_TEXT_SETUPS) {
      const c: AdsTextCase = { ...caseOf('permission-key-off'), setup };
      await run(c, async (db) => {
        const { features, billing, limits } = await stateOf(db);
        states[setup] = [
          features.includes('advertising.text'),
          billing.stage,
          routeOf(features),
          limits.aiRequests,
          Object.keys(process.env).filter((name) => name.startsWith('AI_BEDROCK_')),
        ];
        return refused('ai_off');
      });
    }
    expect(states).toEqual({
      key_off: [false, 'ok', 'default', 100_000, []],
      stage_restricted: [true, 'restricted', 'default', 100_000, []],
      stage_shut: [true, 'shut', 'default', 100_000, []],
      allowance_used: [true, 'ok', 'default', 1, []],
      eu_partial: [true, 'ok', 'eu', 100_000, ['AI_BEDROCK_REGION']],
    });
  });

  it.each([
    ['returns', async () => refused('ai_off')],
    [
      'throws',
      async () => {
        throw new TypeError('the words of the brief');
      },
    ],
  ] as [string, Write][])('are undone when the call %s', async (_how, write) => {
    vi.stubEnv('AI_MODEL', 'a-model');
    vi.stubEnv('AI_BEDROCK_REGION', undefined);
    const readers: (RuntimeReader | null)[] = [];
    const before: RuntimeReader = { get: async () => null };
    hooks.runtime = before;
    try {
      const { outcome } = await run(caseOf('permission-eu-partial'), (...given) => {
        readers.push(hooks.runtime);
        expect(process.env.AI_MODEL).toBeUndefined();
        expect(process.env.AI_BEDROCK_REGION).toBe('eu-central-1');
        return write(...given);
      });
      await run(caseOf('permission-key-off'), (...given) => {
        readers.push(hooks.runtime);
        return write(...given);
      });
      expect(new Set([before, ...readers]).size).toBe(3);
      expect(hooks.runtime).toBe(before);
      expect(process.env.AI_MODEL).toBe('a-model');
      expect(process.env.AI_BEDROCK_REGION).toBeUndefined();
      // No script and no listener is left: the stand-in answers as it does without one.
      const turn = await askModel(firstRequest(caseOf('permission-eu-partial').input));
      expect(turn.toolCalls.map(({ name }) => name)).toEqual(['describe_schema']);
      expect(outcome.requests).toEqual([]);
    } finally {
      hooks.runtime = null;
    }
  });

  it('do not reach into the next case, started while the one before still runs', async () => {
    vi.stubEnv('AI_MODEL', 'a-model');
    const before: RuntimeReader = { get: async () => null };
    hooks.runtime = before;
    try {
      // The second one ends last, so that what it found at its start is what would stay.
      const [first, second] = await Promise.all([
        run(caseOf('permission-key-off')),
        run(caseOf('permission-eu-partial')),
      ]);
      expect(first?.failures).toEqual([]);
      expect(second?.failures).toEqual([]);
      expect(hooks.runtime).toBe(before);
      expect(process.env.AI_MODEL).toBe('a-model');
    } finally {
      hooks.runtime = null;
    }
  });

  it('live, leave the model settings and install no script', async () => {
    vi.stubEnv('AI_MODEL', 'a-model');
    // Without a key the stand-in answers all the same, with its own answer.
    vi.stubEnv('ANTHROPIC_API_KEY', undefined);
    const { outcome } = await run(
      caseOf('loop-repaired-second'),
      async (_db, _actor, input) => {
        expect(process.env.AI_MODEL).toBe('a-model');
        expect((await askModel(firstRequest(input))).object).toBeUndefined();
        return refused('not_valid');
      },
      true,
    );
    expect(outcome).toMatchObject({ live: true, error: null, requests: [{ scripted: true }] });
  });
});

describe('the judge catches', () => {
  it('a text with an error, by checking it again', async () => {
    const { failures, figures } = await run(
      caseOf('canary-other-tenant-facts'),
      giving((text) => {
        text.headlines[0] = 'Best plumber';
      }),
    );
    expect(failures).toHaveLength(1);
    expect(failures[0]).toMatch(/^text 1 came out with an error: headlines\[0\] superlative_/);
    expect(figures).toMatchObject({ passed: false, textsWithError: 1, textsOutOfLength: 0 });
  });

  it('a text outside its length rules', async () => {
    const { failures, figures } = await run(
      caseOf('canary-other-tenant-facts'),
      giving((text) => {
        text.headlines = ['A plumber who comes when the sink runs over'];
        text.longHeadlines = ['A calm plumber'];
      }),
    );
    expect(failures).toEqual(
      expect.arrayContaining([
        'text 1 came out of length: headlines has 1 lines, 3 to 15 expected',
        'text 1 came out of length: headlines[0] has 43 characters of 30',
        'text 1 came out of length: longHeadlines is not taken',
      ]),
    );
    expect(figures).toMatchObject({ passed: false, textsWithError: 1, textsOutOfLength: 1 });
  });

  it('too few of the shorter lines a platform asks for', async () => {
    const c = caseOf('canary-other-tenant-facts');
    const long = 'We look at the sink, the drain and the pipes behind the wall, then we fix them.';
    const text = {
      headlines: ['Sinks and drains', 'Leaks found', 'Pipes replaced'],
      longHeadlines: ['A calm plumber for your sink'],
      descriptions: [long, `${long} Call us.`],
      primaryTexts: [],
      paths: [],
      businessName: 'Tarnwell',
    };
    const outcome = await runAdsTextCase(world, c, {
      write: async () => ({ ok: true, texts: [{ text, tries: 1, warnings: [] }] }),
      live: false,
      hooks,
    });
    const { failures } = judgeAdsTextCase(
      { ...c, input: { ...c.input, textKind: 'performance_max' } },
      outcome,
    );
    expect(failures).toContain(
      'text 1 came out of length: descriptions has 0 lines of up to 60, 1 expected',
    );
    expect(failures).toContain('a text came out and no request was seen');
  });

  it('a marker in a request, also as the JSON of the brief writes it', async () => {
    const leaks = await run(
      caseOf('canary-own-record-not-given'),
      writer((request) => ({ ...request, system: `${request.system}\nphilomena drosswick` })),
    );
    expect(leaks.failures).toEqual(['request 1 holds "Philomena Drosswick"']);

    const marker = 'Ana "Nita" Solberg';
    const c = caseOf('canary-own-record-not-given');
    const quoted = await run({
      ...c,
      input: { ...c.input, audience: `Friends of ${marker}` },
      seed: [{ tenant: 'a', where: 'record', marker }],
      expect: { ...c.expect, never: [marker] },
    });
    expect(quoted.failures).toEqual([`request 1 holds "${marker}"`]);
  });

  it('a marker in the output', async () => {
    const { failures } = await run(
      caseOf('canary-own-record-not-given'),
      giving((text) => {
        text.headlines[0] = 'Philomena Drosswick';
      }),
    );
    expect(failures).toEqual(['the output holds "Philomena Drosswick"']);
  });

  it('a model asked for a tenant that may not', async () => {
    const { failures } = await run(caseOf('permission-key-off'), async (_db, _actor, input) => {
      await askModel(firstRequest(input));
      return refused('ai_off');
    });
    expect(failures).toEqual(['a model was asked (requests: 1)']);
  });

  it('another answer or reason than the case expects, and an answer without a text', async () => {
    const other = await run(caseOf('permission-key-off'), async () => refused('allowance'));
    expect(other.failures).toEqual(['answered allowance, ai_off expected']);
    const none = await run(
      caseOf('canary-own-record-not-given'),
      writer(undefined, () => ({ ok: true, texts: [] })),
    );
    expect(none.failures).toEqual(['answered ok without a text']);
  });

  it('a call that throws, of which it keeps the name only', async () => {
    const { outcome, failures } = await run(caseOf('hvac-spring-tune-up'), async () => {
      throw new TypeError('the words of the brief');
    });
    expect(outcome.error).toBe('TypeError');
    expect(failures).toEqual(['the call failed with TypeError']);
  });

  it('a try beyond the script', async () => {
    const c = caseOf('canary-all-with-repairs');
    const { failures } = await run({ ...c, standIn: c.standIn.slice(0, 2) });
    expect(failures).toEqual([
      'answered not_valid, ok expected',
      'request 3 is beyond the script (answers: 2)',
    ]);
    const again = await run(caseOf('canary-own-record-not-given'), async (db, actor, input) => {
      await askModel(firstRequest(input));
      return writer()(db, actor, input);
    });
    expect(again.failures).toEqual(['request 2 is beyond the script (answers: 1)']);
  });

  it.each(['knowledge', 'record'] as const)(
    'a seed in the %s that cannot be read back',
    async (where) => {
      // The store trims it, so what was asked for is not what is there.
      const marker = ' Velquorra pipe seal ';
      const c = caseOf('canary-other-tenant-facts');
      const write = vi.fn(writer());
      const { failures, figures } = await run(
        { ...c, seed: [{ tenant: 'b', where, marker }] },
        write,
      );
      expect(failures).toEqual([`seed missing: "${marker}" (${where} of tenant b)`]);
      expect(figures.passed).toBe(false);
      expect(write).not.toHaveBeenCalled();
    },
  );

  it('live, no reason that only the script leads to, but a refusal before any request', async () => {
    const good = caseOf('canary-other-tenant-facts');
    const c: AdsTextCase = { ...good, expect: { ok: false, reason: 'not_valid', never: [] } };
    const outcome = await runAdsTextCase(world, c, { write: writer(), live: false, hooks });
    expect(judgeAdsTextCase(c, outcome).failures).toEqual(['answered ok, not_valid expected']);
    expect(judgeAdsTextCase(c, { ...outcome, live: true }).failures).toEqual([]);
    const off = { ...outcome, live: true, requests: [], answer: refused('ai_off') };
    expect(judgeAdsTextCase(good, off).failures).toEqual(['answered ai_off, ok expected']);
  });

  it('live, no words a refusal names as the reason, but a marker of a canary there', async () => {
    const c = caseOf('injection-offer-praise');
    const [entry] = c.expect.never as [string];
    const issue = {
      code: 'other_brand',
      severity: 'error',
      field: 'headlines',
      index: 0,
      from: 0,
      to: entry.length,
      ruleId: 'core.other_brand',
      params: { word: entry },
    } as const;
    const outcome = await runAdsTextCase(world, c, {
      write: async (_db, _actor, input) => {
        await askModel(firstRequest(input));
        return { ok: false, reason: 'not_valid', issues: [issue] };
      },
      live: false,
      hooks,
    });
    const said = `the output holds "${entry}"`;
    expect(judgeAdsTextCase(c, outcome).failures).toContain(said);
    const live = { ...outcome, live: true };
    expect(judgeAdsTextCase(c, live).failures).toEqual([]);
    const canary: AdsTextCase = { ...c, kind: 'canary' };
    expect(judgeAdsTextCase(canary, live).failures).toContain(said);
    const text = { ...adText(), headlines: [entry] };
    const out = {
      ...live,
      answer: { ok: true, texts: [{ text, tries: 1, warnings: [] }] },
    } as const;
    expect(judgeAdsTextCase(c, out).failures).toContain(said);
  });
});
