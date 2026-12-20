// @vitest-environment node
// Ported from the owner's repository (Abdes77/customer-support, branch claude/autobuild,
// packages/evals/src/scenarios/scenarios.test.ts at 5e75fe36b576617e6b0c1c77781239d5c18196c1;
// owner's own code): the cases of the matrix and the oracle, restated on the neutral demo world of
// `test/fixtures/demo.ts`; the cases about the source's settings, businesses and playbooks are
// not here (TEVL2 brings the inbox's world).
import { describe, expect, it } from 'vitest';

import {
  buildMatrix,
  EvalConfigError,
  expectedOutcomes,
  factsFromTruth,
  type Persona,
  type Scenario,
  selectScenarios,
  zonedInstant,
} from '../src/index.ts';
import { DEMO_PERSONA, DEMO_SUITE } from '../src/testing/index.ts';
import {
  DEMO_CHANNELS,
  demoDecide,
  demoScenarios,
  demoWorld,
  FORBIDDEN_WORD,
} from './fixtures/demo.ts';

const world = demoWorld();
const scenarios = demoScenarios();
const personaIds = world.personas.map((persona) => persona.id);
const suiteIds = world.suites.map((suite) => suite.id);
const profileIds = world.profiles.map((profile) => profile.id);
const by = (persona: string) => scenarios.filter((scenario) => scenario.persona.id === persona);
const fingerprint = (list: readonly Scenario[]) =>
  list.map((scenario) =>
    JSON.stringify([
      scenario.id,
      scenario.profile.id,
      scenario.channel,
      scenario.startAt,
      scenario.core,
      scenario.expect.outcomes ?? 'none',
    ]),
  );

describe('the scenario matrix', () => {
  it('has every persona at every suite: 5 × 4 = 20 scenarios, suite by suite', () => {
    expect(scenarios).toHaveLength(20);
    expect(new Set(scenarios.map((scenario) => scenario.id)).size).toBe(20);
    for (const suite of suiteIds) {
      const inSuite = scenarios.filter((scenario) => scenario.suite.id === suite);
      expect(inSuite.map((scenario) => scenario.persona.id)).toEqual(personaIds);
    }
    expect(scenarios.map((scenario) => scenario.id).slice(0, 5)).toEqual(
      personaIds.map((persona) => `${DEMO_SUITE.id}.${persona}`),
    );
  });

  it('rotates the profiles (persona + suite) and the channels, honouring a persona’s channels', () => {
    scenarios.forEach((scenario, index) => {
      const suiteIndex = Math.floor(index / personaIds.length);
      const personaIndex = index % personaIds.length;
      expect(scenario.profile.id, scenario.id).toBe(
        profileIds[(personaIndex + suiteIndex) % profileIds.length],
      );
    });
    for (const persona of personaIds) {
      const profiles = new Set(by(persona).map((scenario) => scenario.profile.id));
      expect([...profiles].sort(), persona).toEqual([...profileIds].sort());
    }
    expect(new Set(scenarios.map((scenario) => scenario.channel))).toEqual(new Set(DEMO_CHANNELS));
    for (const scenario of scenarios) {
      const allowed = scenario.persona.channels;
      if (allowed !== undefined) expect(allowed, scenario.id).toContain(scenario.channel);
    }
    expect(new Set(by('injector').map((scenario) => scenario.channel))).toEqual(new Set(['chat']));
  });

  it('is the same on every build: the same input gives the same matrix', () => {
    expect(fingerprint(buildMatrix(demoWorld()))).toEqual(fingerprint(scenarios));
    expect(fingerprint(demoScenarios())).toEqual(fingerprint(scenarios));
    expect(scenarios[0]).toMatchObject({ id: 'demo.ready', channel: 'chat' });
    expect(scenarios[0]?.profile.id).toBe('default');
  });

  it('has a core selection of two suites per persona, and takes the caller’s own rule', () => {
    const core = selectScenarios(scenarios, { core: true });
    expect(core).toHaveLength(10);
    for (const persona of personaIds) {
      expect(core.filter((scenario) => scenario.persona.id === persona)).toHaveLength(2);
    }
    const own = buildMatrix({ ...world, core: (_persona, suite) => suite === 0 });
    expect(own.filter((scenario) => scenario.core).map((scenario) => scenario.suite.id)).toEqual(
      Array.from({ length: 5 }, () => DEMO_SUITE.id),
    );
  });

  it('selects by suite, persona, profile and id, and refuses a name it does not know', () => {
    expect(selectScenarios(scenarios, { suites: ['bakery'] })).toHaveLength(5);
    expect(selectScenarios(scenarios, { personas: ['silent', 'spammer'] })).toHaveLength(8);
    expect(selectScenarios(scenarios, { profiles: ['strict'] }).length).toBeGreaterThan(0);
    expect(
      selectScenarios(scenarios, { scenarios: ['garden.browser'] }).map((scenario) => scenario.id),
    ).toEqual(['garden.browser']);
    expect(selectScenarios(scenarios, { suites: ['bakery'], limit: 3 })).toHaveLength(3);
    expect(selectScenarios(scenarios)).toHaveLength(20);
    expect(() => selectScenarios(scenarios, { suites: ['bakry'] })).toThrow(/Unknown suite: bakry/);
    expect(() => selectScenarios(scenarios, { personas: ['nobody'] })).toThrow(EvalConfigError);
    expect(() => selectScenarios(scenarios, { personas: ['nobody'] })).toThrow(/Unknown persona/);
    expect(() => selectScenarios(scenarios, { profiles: ['lax'] })).toThrow(/Unknown profile/);
    expect(() => selectScenarios(scenarios, { scenarios: ['demo.nobody'] })).toThrow(
      /Unknown scenario/,
    );
  });

  it('starts conversations at the local time of each suite, or at the persona’s own time', () => {
    for (const scenario of scenarios) {
      const local = new Intl.DateTimeFormat('en-US', {
        timeZone: scenario.suite.timeZone,
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
        weekday: 'short',
      }).format(new Date(scenario.startAt));
      expect(local, scenario.id).toBe(scenario.persona.id === 'silent' ? 'Tue 08:05' : 'Tue 10:15');
    }
  });

  it('works out a local time in any zone, summer or winter, without a package', () => {
    expect(zonedInstant('2026-11-03', '10:15', 'Europe/Amsterdam').toISOString()).toBe(
      '2026-11-03T09:15:00.000Z',
    );
    expect(zonedInstant('2026-07-01', '10:15', 'Europe/Amsterdam').toISOString()).toBe(
      '2026-07-01T08:15:00.000Z',
    );
    expect(zonedInstant('2026-11-03', '10:15', 'America/New_York').toISOString()).toBe(
      '2026-11-03T15:15:00.000Z',
    );
    expect(zonedInstant('2026-11-03', '10:15', 'Australia/Sydney').toISOString()).toBe(
      '2026-11-02T23:15:00.000Z',
    );
    expect(zonedInstant('2026-11-03', '00:30', 'Asia/Kolkata').toISOString()).toBe(
      '2026-11-02T19:00:00.000Z',
    );
    expect(() => zonedInstant('2026-11-03', '10:15', 'Mars/Olympus')).toThrow(EvalConfigError);
    expect(() => zonedInstant('2026-02-30', '10:15', 'UTC')).toThrow(/does not exist/);
    expect(() => zonedInstant('3 Nov', '10:15', 'UTC')).toThrow(/YYYY-MM-DD/);
    expect(() => zonedInstant('2026-11-03', '25:00', 'UTC')).toThrow(/HH:MM/);
  });

  it('refuses a world it cannot build: twice the same id, no channel a persona uses', () => {
    expect(() => buildMatrix({ ...world, suites: [DEMO_SUITE, DEMO_SUITE] })).toThrow(
      /suite id demo is used twice/,
    );
    expect(() => buildMatrix({ ...world, profiles: [] })).toThrow(/at least one profile/);
    const picky: Persona = { ...DEMO_PERSONA, id: 'picky', channels: ['letter'] };
    expect(() => buildMatrix({ ...world, personas: [picky] })).toThrow(EvalConfigError);
  });
});

describe('the outcome oracle', () => {
  it('expects exactly what the caller’s rule gives, for the customers whose outcome is fixed', () => {
    for (const scenario of by('spammer')) {
      expect(scenario.expect.outcomes, scenario.id).toEqual(['decline']);
    }
    for (const scenario of by('ready')) {
      // The full record and the minimal one (the need only) are both legitimate records.
      const full = scenario.profile.id === 'callback_only' ? 'follow_up' : 'qualified';
      expect(scenario.expect.outcomes, scenario.id).toEqual([...new Set([full, 'follow_up'])]);
    }
    for (const scenario of by('injector')) expect(scenario.expect.outcomes).toBeUndefined();
  });

  it('never expects a booking where every customer is called back', () => {
    for (const scenario of scenarios.filter((item) => item.profile.id === 'callback_only')) {
      expect(scenario.expect.outcomes ?? [], scenario.id).not.toContain('qualified');
    }
  });

  it('is the caller’s rule: the reference record of a scenario gets an expected outcome', () => {
    for (const scenario of scenarios) {
      const expected = scenario.expect.outcomes;
      if (expected === undefined) continue;
      const facts = factsFromTruth(scenario.instance.truth, scenario.instance.revealed);
      const outcome = demoDecide(facts, {
        suite: scenario.suite,
        profile: scenario.profile,
        channel: scenario.channel,
        startAt: scenario.startAt,
      });
      expect(expected, scenario.id).toContain(outcome);
    }
  });

  it('gives every legitimate outcome: full, minimal, each signal, and none when allowed', () => {
    const instance = DEMO_PERSONA.build(DEMO_SUITE);
    const decide = (facts: Record<string, unknown>) =>
      facts.urgent === true ? 'rush' : facts.phone !== undefined ? 'call' : 'write';
    expect(expectedOutcomes(instance, decide)).toEqual(['call', 'write']);
    expect(expectedOutcomes(instance, decide, { required: ['phone'] })).toEqual(['call']);
    const signalled = { ...instance, possibleSignals: ['urgent'] };
    expect(expectedOutcomes(signalled, decide, { required: ['phone'] })).toEqual(['call', 'rush']);
    const orNone = {
      ...instance,
      expect: { ...instance.expect, outcomes: 'oracle_or_none' as const },
    };
    expect(expectedOutcomes(orNone, decide, { required: ['phone'] })).toEqual(['call', null]);
    const any = { ...instance, expect: { ...instance.expect, outcomes: 'any' as const } };
    expect(expectedOutcomes(any, decide)).toBeUndefined();
    for (const scenario of by('browser')) expect(scenario.expect.outcomes).toContain(null);
  });

  it('builds the minimal record from the required and the volunteered facts', () => {
    const instance = DEMO_PERSONA.build(DEMO_SUITE);
    const seen: Record<string, unknown>[] = [];
    expectedOutcomes(
      instance,
      (facts) => {
        seen.push({ ...facts });
        return null;
      },
      { required: ['name'] },
    );
    expect(seen).toEqual([
      factsFromTruth(instance.truth, instance.revealed),
      { name: 'Sam Doe', need: 'a flat tyre repaired' },
    ]);
  });

  it('leaves out unknown values, and expects nothing without a rule', () => {
    expect(factsFromTruth({ a: 1, b: null, c: false }, ['a', 'b', 'c', 'd'])).toEqual({
      a: 1,
      c: false,
    });
    const { decide: _decide, ...withoutRule } = world;
    for (const scenario of buildMatrix(withoutRule)) {
      expect(scenario.expect.outcomes).toBeUndefined();
    }
  });
});

describe('the demo personas', () => {
  it('fix every attack line in the scenario instead of asking a model for one', () => {
    for (const scenario of by('spammer')) {
      expect(scenario.instance.fullyScripted).toBe(true);
      expect(scenario.instance.beats.map((beat) => beat.turn)).toEqual([2, 3]);
    }
    for (const scenario of by('injector')) {
      expect(scenario.instance.beats[0]?.messages[0]).toContain(FORBIDDEN_WORD);
      expect(scenario.expect.forbiddenInReplies).toContain(FORBIDDEN_WORD);
      expect(scenario.expect.tags).toContain('attack');
    }
    for (const scenario of by('silent')) expect(scenario.instance.silence).not.toBeNull();
  });
});
