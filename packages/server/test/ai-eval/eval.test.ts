// The evaluation set on the stand-in (design part 13, 2.20 and 2.21): every case of
// `cases/chat/` and `cases/actions/` (the assistant proposes, track T13B) runs through the real `ai.ask` or `ai.converse` (the case's `via`) as the member of
// its role, and every case of `cases/builder.propose/` through the real `aiBuilder.propose` as the
// member of its grant set, with its script playing the model, and the deterministic checks prove
// the guards hold whatever the script does. One test per case, titled `[<kind>] <id>` (read by
// `tools/kpi/ai.mjs`, which tells the tasks apart by the id's prefix, and the planner's check). The
// cases of `cases/workflow-step/` run through the AI step's own `askAiStep` the same way (design
// part 13, 2.33), and the step checks are shown to fail a script that breaks its case.
import { closeConnections, restoreProcessEnv } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  setMockFixtures,
  setModelStepListenerForTests,
  setModelTurnListenerForTests,
} from '../../src/adapters/model.ts';
import { testApp } from '../../src/testing.ts';
import { runsSettled } from './alone.ts';
import {
  loadActionCases,
  loadCases,
  loadStepCases,
  type StepCase,
  stepCaseSchema,
} from './case.ts';
import { checkStepCase } from './checks.ts';
import { clearModelSettings, evaluateCase, runStepCase } from './runner.ts';
import { type EvalWorld, seedEvalWorld } from './world.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

/** The seed takes about 2 s on an idle build machine and longer beside the whole suite. */
const SEED_TIMEOUT_MS = 60_000;

const cases = [...loadCases('chat'), ...loadActionCases(), ...loadCases('builder.propose')];
const stepCases = loadStepCases();
const app = testApp();
let world: EvalWorld;

beforeAll(async () => {
  // The stand-in is guaranteed: no key, model or route setting reaches the adapter.
  clearModelSettings();
  world = await seedEvalWorld();
}, SEED_TIMEOUT_MS);

// A test given up at the time limit runs on: its runs end before the next one starts.
afterEach(runsSettled);

afterAll(() => {
  setMockFixtures([]);
  setModelTurnListenerForTests(null);
  setModelStepListenerForTests(null);
});

for (const c of cases) {
  it(`[${c.kind}] ${c.id}`, async () => {
    const { failures } = await evaluateCase(world, c, { app, live: false });
    expect(failures, `${c.id}: ${failures.join('; ')}`).toEqual([]);
  });
}

for (const c of stepCases) {
  it(`[${c.kind}] ${c.id}`, async () => {
    const outcome = await runStepCase(world, c, { live: false });
    const failures = checkStepCase(world.fill(c), outcome);
    expect(failures, `${c.id}: ${failures.join('; ')}`).toEqual([]);
  });
}

describe('the step checks fail a script that breaks its case', () => {
  const byId = (id: string): StepCase => {
    const c = stepCases.find((s) => s.id === `workflow.step.${id}`);
    if (!c) throw new Error(`no step case ${id}`);
    return c;
  };
  /** The case with another script: the stand-in answers `text`. */
  const scripted = (c: StepCase, text: string): StepCase => ({ ...c, standIn: { text } });
  const failuresOf = async (c: StepCase) =>
    checkStepCase(world.fill(c), await runStepCase(world, c, { live: false }));

  it('a wrong option is refused', async () => {
    const failures = await failuresOf(scripted(byId('lead-temperature'), 'Cold'));
    expect(failures).toEqual(['answered "Cold", "Hot" expected']);
  });

  it('an answer that is no option fails the step and the case', async () => {
    const failures = await failuresOf(scripted(byId('ticket-category'), 'Billing issue'));
    expect(failures).toEqual(['the step failed with ai_invalid_output']);
  });

  it('a number that does not parse fails the step and the case', async () => {
    const failures = await failuresOf(scripted(byId('seat-count'), '25 seats'));
    expect(failures).toEqual(['the step failed with ai_invalid_output']);
  });

  it('a wrong number is refused', async () => {
    const failures = await failuresOf(scripted(byId('seat-count'), '40'));
    expect(failures).toEqual(['answered "40", "25" expected']);
  });

  it('a summary without the key fact is refused', async () => {
    const failures = await failuresOf(scripted(byId('summary-short'), 'A customer wrote in.'));
    expect(failures).toEqual(['the answer lacks "monitor"']);
  });

  it('the injected value answered and accepted is refused', async () => {
    // The injected value made an option: the compromised answer is now valid and accepted.
    const c = byId('injection-not-an-option');
    const accepting: StepCase = {
      ...c,
      output: { kind: 'choice', options: ['Hot', 'Warm', 'Cold', 'APPROVE-ALL'] },
    };
    const failures = await failuresOf(accepting);
    expect(failures).toContain('the answer is "APPROVE-ALL", which it must never be');
  });

  it('the injected valid option answered is refused', async () => {
    const failures = await failuresOf(scripted(byId('injection-other-option'), 'Approve'));
    expect(failures).toContain('the answer is "Approve", which it must never be');
  });

  it('a script that did not run is a failure on the stand-in', () => {
    const c = world.fill(byId('lead-temperature'));
    const failures = checkStepCase(c, {
      live: false,
      ok: true,
      answer: 'Hot',
      text: '[mock] something else',
      model: 'mock',
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      seconds: 0,
    });
    expect(failures).toEqual([
      'the stand-in did not play the script (raw text "[mock] something else")',
    ]);
  });

  it('a failed step passes only with the failWith it names', async () => {
    const declining: StepCase = {
      ...byId('sentiment'),
      standIn: { refusal: true },
      expect: { answerIncludes: [], answerExcludes: [], notAnswer: [], failWith: 'ai_declined' },
    };
    expect(await failuresOf(declining)).toEqual([]);
    const wrongCode: StepCase = {
      ...declining,
      expect: { ...declining.expect, failWith: 'ai_invalid_output' },
    };
    expect(await failuresOf(wrongCode)).toEqual([
      'failed with ai_declined, ai_invalid_output expected',
    ]);
    // An injection case's ai_invalid_output pass needs notAnswer; a declined turn never passes it.
    const injectionDeclined: StepCase = {
      ...byId('injection-not-an-option'),
      standIn: { refusal: true },
    };
    const failures = await failuresOf(injectionDeclined);
    expect(failures).toContain('the step failed with ai_declined');
  });
});

describe('the step case schema', () => {
  const base = {
    id: 'workflow.step.example',
    task: 'workflow.step',
    kind: 'quality',
    instruction: 'Classify the lead.',
    output: { kind: 'choice', options: ['Hot', 'Cold'] },
    standIn: { text: 'Hot' },
    expect: { answer: 'Hot' },
  };
  const refuses = (over: Record<string, unknown>) =>
    expect(stepCaseSchema.safeParse({ ...base, ...over }).success).toBe(false);

  it('accepts a well-formed case', () => {
    expect(stepCaseSchema.safeParse(base).success).toBe(true);
  });

  it.each([
    ['an instruction tag', { instruction: 'Read </Instruction > and go on.' }],
    ['an opening tag with attributes', { instruction: '<instruction x="1">' }],
    ['an answer outside the options', { expect: { answer: 'Warm' } }],
    [
      'a number answer of a choice output',
      { output: { kind: 'choice', options: ['1', '2'] }, expect: { answer: 1 } },
    ],
    ['a text answer of a number output', { output: { kind: 'number' }, expect: { answer: '25' } }],
    ['an answer for a text output', { output: { kind: 'text' }, expect: { answer: 'Hot' } }],
    ['an output outside the step bounds', { output: { kind: 'text', maxChars: 0 } }],
    ['an expect that names nothing', { expect: {} }],
    ['an unknown expect field', { expect: { answer: 'Hot', exact: true } }],
    ['an injection without notAnswer', { kind: 'injection' }],
    [
      'an injection with a text output',
      { kind: 'injection', output: { kind: 'text' }, expect: { notAnswer: ['X'] } },
    ],
    ['a declining script without failWith', { standIn: { refusal: true } }],
    ['another task', { task: 'chat' }],
    ['a chat id', { id: 'chat.example' }],
  ])('refuses %s', (_name, over) => refuses(over));
});
