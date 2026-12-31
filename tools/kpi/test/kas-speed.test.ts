// biome-ignore-all lint/suspicious/noTemplateCurlyInString: these are texts of the source, not templates
// KAS6, KAS8 and KAS10 on small numbers (TAS1S10b): each measurement can fail. The faults are lines changed
// in the bundle of the child processes, never in the product: a statement that sleeps, a query that no
// index serves, a stop that is not looked at. The databases are this file's own, copies of the scratch
// template of the global setup.
//
// Other files run beside this one, on two to four processors: it keeps ONE busy (TAS1R1). So there is one
// bundle, made in one thread and not beside the fill, and one process at a time starts or works.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createFromScratchTemplate } from '../../../packages/db/src/testing.ts';
import { psql } from '../../db/lib.mjs';
import { dropDatabase, makeDatabase, stopAll } from '../assistant/database.mjs';
import { readingOf as kas6, sendsOf } from '../assistant/kas6.mjs';
import { readingOf as kas8, runOn, timeOf, wholeReads } from '../assistant/kas8.mjs';
import { fill, LEFT_ALONE } from '../assistant/kas8-fill.mjs';
import { readingOf as kas10, lateness, makeStopBase, measuredRun } from '../assistant/kas10.mjs';
import { quantile } from '../assistant/turns.mjs';
import { inOneThread, isFault, withFault } from './one-bundle.ts';

const TURNS = 'packages/server/src/assistant/turns';
/** A process has all the faults or none: each is looked for in the reading it belongs to. */
const FAULTY = isFault('faulty');
/** The user's own turn is found with half a tenth of a second of sleep. */
const SLOWED = {
  file: `${TURNS}/store.ts`,
  from: "      where t.tenant_id = $1::uuid and t.id = $2::uuid and t.user_id = $3::uuid\n      ${lock ?? ''}`",
  to: `      where t.tenant_id = $1::uuid and t.id = $2::uuid and t.user_id = $3::uuid
      \${${FAULTY} ? 'and pg_sleep(0.05) is not null' : ''} \${lock ?? ''}\``,
};
/** The turns that were left are looked for without an index, as if there were none for them. */
const NO_INDEX = {
  file: `${TURNS}/store.ts`,
  from: 'const rows = await db.read((tx) =>\n    send<RawTurn>(',
  to: `const rows = await db.read(async (tx) => (!${FAULTY} || await tx.query("select set_config('enable_indexscan', 'off', true), set_config('enable_bitmapscan', 'off', true)", [])) &&
    send<RawTurn>(`,
};
/** Nobody asks whether the assistant is still on: not before a request, nor a permit, nor a save. */
const NOT_STOPPED = [
  {
    file: `${TURNS}/call.ts`,
    from: "if (mode === 'off' || !featuresOn) run.end('off');",
    to: `if (!${FAULTY} && (mode === 'off' || !featuresOn)) run.end('off');`,
  },
  {
    file: 'packages/server/src/assistant/state.ts',
    from: 'return { mode: await mode(), featuresOn, autosave };',
    to: `const modeNow = await mode();
      if (${FAULTY}) return { mode: 'on' as const, featuresOn: true, autosave: true };
      return { mode: modeNow, featuresOn, autosave };`,
  },
  {
    file: 'packages/server/src/procedures/assistant.ts',
    from: "if ((await assistantMode()) === 'off') throw refusal(errors, '', 'assistant_off');",
    to: `if (!${FAULTY} && (await assistantMode()) === 'off') throw refusal(errors, '', 'assistant_off');`,
  },
  {
    file: 'packages/server/src/ai/actions.ts',
    from: "if (mode !== 'on' && mode !== 'ask_always') throw new ProposalRefusal('assistant_off');",
    to: `if (!${FAULTY} && mode !== 'on' && mode !== 'ask_always') throw new ProposalRefusal('assistant_off');`,
  },
];

/** The caches live a short time, so that no run waits half a minute: how long is KAS10's own to measure. */
const SHORT_LIVED = [
  {
    file: 'packages/server/src/middleware/runtime.ts',
    from: 'export const RUNTIME_TTL_MS = 30_000;',
    to: 'export const RUNTIME_TTL_MS = 2_000;',
  },
  {
    file: 'packages/server/src/assistant/mode.ts',
    from: 'const CACHE_MS = 5_000;',
    to: 'const CACHE_MS = 1_000;',
  },
];

/** One database for all, with its copies; the last two are those of the two runs of KAS10. */
const name = `erp_assistant_kpi_speed_${process.pid}`;
const COPIES = ['', '_send', '_clean', '_a', '_b'].map((copy) => `${name}${copy}`);
const make = async (of: string) => {
  dropDatabase(of);
  if (!createFromScratchTemplate(of, psql)) await makeDatabase(of);
};
const SIZE = { tenants: 40, turns: 6005, ofOne: 2000, ofUser: 50, due: 600 };
const FEW = { sends: 4, ofOne: 2, fourReads: 2, explain: 2 };
/** After the limit each lane tries five times, and a press comes once a second. */
const SHORT = { limitMs: 3_000, forMs: 9_500 };

let folder: string;
let base: Awaited<ReturnType<typeof makeStopBase>>;
let filled: Awaited<ReturnType<typeof fill>>;
let run: Awaited<ReturnType<typeof runOn>>;
/** The same with the faults. */
let faulty: typeof base;

beforeAll(async () => {
  folder = mkdtempSync(join(tmpdir(), 'kas-speed-'));
  const faults = [...SHORT_LIVED, SLOWED, NO_INDEX, ...NOT_STOPPED];
  const more = { deals: 12, cards: 15, make, faults };
  base = await inOneThread(() => makeStopBase(name, folder, more));
  faulty = { ...base, bundle: withFault(base.bundle, 'faulty') };
  filled = await fill(name, base.world, SIZE);
}, 300_000);
afterAll(async () => {
  await stopAll();
  for (const each of COPIES) dropDatabase(each);
  rmSync(folder, { recursive: true, force: true });
}, 60_000);

describe('KAS8 and KAS6 on a few thousand turns', () => {
  beforeAll(async () => {
    run = await runOn(base, filled, FEW);
  }, 240_000);

  it('KAS8 has all it asks for, and reads no large table whole', () => {
    const reading = kas8(run, SIZE, FEW);
    expect(reading.value).toMatchObject({ wholeReads: 0, auditRows: 6 });
    expect(run.clean).toMatchObject({ left: 1, poisonedStays: true });
    // The plans of both statements that read all turns of one user are among them.
    expect(run.onePlans.length).toBeGreaterThanOrEqual(2);
    // And those of the first request of a process, whose caches are empty.
    const texts = run.plans.map((plan) => String(plan['Query Text']));
    for (const table of ['platform.tenant_domains', 'platform.assistant_switch']) {
      expect(
        texts.some((text) => text.includes(table)),
        table,
      ).toBe(true);
    }
    expect(filled).toMatchObject({ tenants: 40, ofOne: 2000, due: 600 });
    expect(filled.turns).toBeGreaterThanOrEqual(6000);
    expect(LEFT_ALONE).toBe(50);
    // Too few rows, old statistics, or a poisoned turn that went are no reading.
    for (const wrong of [
      { filled: { ...filled, turns: 5999 } },
      { filled: { ...filled, tenants: 39 } },
      { filled: { ...filled, changedSince: 1 } },
      { filled: { ...filled, believed: 0 } },
      { clean: { ...run.clean, poisonedStays: false } },
      { plans: [] },
      { audit: [] },
    ]) {
      expect(kas8({ ...run, ...wrong }, SIZE, FEW).value).toBeNull();
    }
    const more = { ...run, audit: [7], seconds: 1 };
    expect(kas8(more, SIZE, FEW)).toMatchObject({ value: { auditRows: 7 }, pass: false });
  });

  it('a slowed statement is in the time, a sequential scan is named', async () => {
    // The copy of the sends is told to give its plans by now.
    const sends = await sendsOf(`${name}_send`, faulty, { n: FEW.sends, warm: 0 });
    // At least five reads of the turn in a send.
    expect(quantile(sends.map(timeOf), 0)).toBeGreaterThan(250);
    const slowed = { ...run, sends, plans: sends.flatMap(({ plans }) => plans) };
    const reading = kas8(slowed, SIZE, FEW);
    expect(reading.pass).toBe(false);
    expect(reading.value).not.toMatchObject({ wholeReads: 0 });
    expect(reading.detail).toMatch(/; read whole: [a-z_., ]*tenant\.assistant_turns/);
  }, 240_000);

  it('a table is large when nobody knows how many rows it has', () => {
    const plans = [{ Plan: { 'Node Type': 'Seq Scan', Schema: 'a', 'Relation Name': 'x' } }];
    expect(wholeReads(plans, new Map([['a.x', 1000]]))).toEqual({ big: [], small: ['a.x'] });
    expect(wholeReads(plans, new Map([['a.x', 1001]])).big).toEqual(['a.x']);
    expect(wholeReads(plans, new Map()).big).toEqual(['a.x']);
    // PostgreSQL's word for a table that was never counted.
    expect(wholeReads(plans, new Map([['a.x', -1]])).big).toEqual(['a.x']);
    // Another schema has a small table of that name.
    const both = new Map([
      ['a.x', 5000],
      ['b.x', 1],
    ]);
    expect(wholeReads(plans, both).big).toEqual(['a.x']);
  });

  it('KAS6 counts all but the time of the stand-in; too few sends are no reading', () => {
    const { sends } = run;
    for (const { ms, model, steps, statements } of sends) {
      expect(steps).toBe(4);
      // The stand-in answers at once: what is left out is next to nothing.
      expect(model).toBeLessThan(ms / 2);
      expect(statements.length).toBeGreaterThan(50);
    }
    expect(kas6({ sends }, 4).value).toBeGreaterThan(0);
    expect(kas6({ sends }, 5).value).toBeNull();
    const slow = sends.map((each) => ({ ...each, ms: each.model + 401 }));
    expect(kas6({ sends: slow }, 4)).toMatchObject({ value: 401, pass: false });
    expect(kas6({ sends: sends.map((s) => ({ ...s, steps: 3 })) }, 4).value).toBeNull();
  });
});

describe('KAS10 with the stop of staff', () => {
  it('nothing begins after the stop; without the question it does, and is reported', async () => {
    // Beside each other: both wait for most of their time. What does not wait is done in turn.
    let last: Promise<unknown> = Promise.resolve();
    const inTurn = <T>(work: () => Promise<T>) => {
      const mine = last.then(work);
      last = mine.catch(() => {});
      return mine;
    };
    const off = { scope: 'all', ...SHORT, inTurn };
    const [asIs, broken] = await Promise.all([
      measuredRun(`${name}_a`, base, { ...off, way: 'plain' }),
      measuredRun(`${name}_b`, faulty, { ...off, way: 'permit', permitMs: 1_000 }),
    ]);
    expect(asIs).toMatchObject({ why: [], limitMs: SHORT.limitMs });
    expect(asIs.requestMs).toBeLessThanOrEqual(SHORT.limitMs);
    expect(asIs.saveMs).toBeLessThanOrEqual(SHORT.limitMs);
    expect(asIs.saves).toBeGreaterThan(0);

    for (const late of [broken.requestMs, broken.permitMs, broken.saveMs]) {
      expect(late).toBeGreaterThan(SHORT.limitMs);
    }
    // The key was taken while a permit was being asked for.
    expect(broken.why.join()).not.toContain('under way');
  }, 300_000);

  const at = 1_000_000;
  const tried = ['long', 'sentences', 'press'].flatMap((lane) =>
    Array.from({ length: 5 }, () => ({ at: at + 31_000, lane, got: 'x' })),
  );
  const one = (
    scope: string,
    way: string,
    { asked = [] as object[], saves = [at + 100], filledAt = at - 500, tries = tried } = {},
  ) => {
    const before = { at: at - 100, ms: 4000, permit: way === 'permit' };
    const children = [{ filledAt, asked: [before, ...asked], tried: tries }];
    return lateness({ scope, way, offAt: at, children, saves } as never);
  };
  const all = (over: object = {}) =>
    ['tenant', 'all'].flatMap((scope) =>
      ['plain', 'busy', 'permit'].map((way) =>
        scope === 'tenant' && way === 'permit' ? one(scope, way, over) : one(scope, way),
      ),
    );

  it('one late save, request or permit of one run is a miss', () => {
    expect(kas10(all())).toMatchObject({
      pass: true,
      value: { tenant: { requestS: 0, saveS: 0.1 } },
    });
    const late = [{ at: at + 30_001, ms: 1, permit: true }];
    expect(kas10(all({ asked: late }))).toMatchObject({
      pass: false,
      value: { tenant: { requestS: 30.01 } },
    });
    expect(kas10(all({ saves: [at + 30_001] })).pass).toBe(false);
  });

  it('a run that proves nothing is no reading', () => {
    expect(kas10(all().slice(1)).value).toBeNull();
    expect(kas10(all({ filledAt: at - 1001 })).value).toBeNull();
    expect(kas10(all({ filledAt: at + 1 })).value).toBeNull();
    // Each lane has to have tried, not only one of them.
    for (const gone of [0, 5, 10]) {
      const tries = tried.filter((_, i) => i !== gone);
      expect(kas10(all({ tries })).value).toBeNull();
    }
  });
});
