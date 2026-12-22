// Ported from the owner's repository (Abdes77/customer-support, branch claude/autobuild,
// packages/evals/src/scenarios/matrix.ts at 5e75fe36b576617e6b0c1c77781239d5c18196c1; owner's own
// code), made domain-free: suites, personas, profiles, channels, the day, the default start and the
// decision rule are the caller's inputs (the source read its own fixtures), the start time is
// worked out with `Intl.DateTimeFormat` (the source used a helper of its AI package), and a
// mistake in the inputs is an `EvalConfigError`.
//
// The scenario matrix: every persona at every suite. The settings profile and the channel of a
// scenario come from a fixed rotation, so that across the matrix every persona meets every
// profile and every channel it would plausibly use, and a run today plays the same scenarios as
// the run a baseline was saved from.
import { EvalConfigError } from '../errors.ts';
import type { Persona, Profile, Scenario, Suite } from '../types.ts';
import { expectedOutcomes, type Facts } from './oracle.ts';

/** Where a scenario sits: what the caller's rule and required facts may depend on. */
export interface ScenarioContext {
  readonly suite: Suite;
  readonly profile: Profile;
  readonly channel: string;
  /** The first message's time, ISO 8601, UTC. */
  readonly startAt: string;
}

/** The caller's decision rule, told which suite and profile the record belongs to. */
export type MatrixDecide = (facts: Facts, context: ScenarioContext) => string | null;

export interface MatrixInput {
  readonly suites: readonly Suite[];
  readonly personas: readonly Persona[];
  readonly profiles: readonly Profile[];
  readonly channels: readonly string[];
  /** The day every conversation starts (`YYYY-MM-DD`), local to each suite. */
  readonly date: string;
  /** Local time of the first message (`HH:MM`) for a persona that names none. */
  readonly defaultStart: string;
  /** The caller's rule; without it no scenario expects an outcome. */
  readonly decide?: MatrixDecide;
  /** Fact keys a minimal record holds, for the oracle. Default: none. */
  readonly required?: readonly string[] | ((context: ScenarioContext) => readonly string[]);
  /**
   * Whether a scenario is part of the smaller core selection. Default: two suites per persona
   * (`personaIndex % suites` and the suite half the list further on).
   */
  readonly core?: (personaIndex: number, suiteIndex: number) => boolean;
}

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** The offset of `timeZone` from UTC at `instant`, in milliseconds. */
function offsetMs(instant: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(instant));
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((item) => item.type === type)?.value ?? Number.NaN);
  const wall = Date.UTC(
    part('year'),
    part('month') - 1,
    part('day'),
    part('hour'),
    part('minute'),
    part('second'),
  );
  return wall - Math.floor(instant / 1000) * 1000;
}

/** The instant of the local `date` and `time` (`HH:MM`) in `timeZone`. */
export function zonedInstant(date: string, time: string, timeZone: string): Date {
  const day = DATE.exec(date);
  const clock = TIME.exec(time);
  if (day === null) throw new EvalConfigError(`The date "${date}" is not YYYY-MM-DD.`);
  if (clock === null) throw new EvalConfigError(`The time "${time}" is not HH:MM.`);
  const wall = Date.UTC(
    Number(day[1]),
    Number(day[2]) - 1,
    Number(day[3]),
    Number(clock[1]),
    Number(clock[2]),
  );
  if (new Date(wall).toISOString().slice(0, 10) !== date) {
    throw new EvalConfigError(`The date "${date}" does not exist.`);
  }
  try {
    // Two passes find the offset in force at the local time, across a change of offset.
    const first = wall - offsetMs(wall, timeZone);
    return new Date(wall - offsetMs(first, timeZone));
  } catch (error) {
    if (error instanceof RangeError) {
      throw new EvalConfigError(`The time zone "${timeZone}" is not known.`);
    }
    throw error;
  }
}

function uniqueIds(items: readonly { readonly id: string }[], what: string): string[] {
  const ids = items.map((item) => item.id);
  if (ids.length === 0) throw new EvalConfigError(`The matrix needs at least one ${what}.`);
  const twice = ids.filter((id, index) => ids.indexOf(id) !== index);
  if (twice.length > 0) {
    throw new EvalConfigError(`The ${what} id ${[...new Set(twice)].join(', ')} is used twice.`);
  }
  return ids;
}

function channelFor(
  channels: readonly string[],
  personaIndex: number,
  suiteIndex: number,
  persona: Persona,
): string {
  for (let step = 0; step < channels.length; step += 1) {
    const channel = channels[(personaIndex * 2 + suiteIndex + step) % channels.length];
    if (
      channel !== undefined &&
      (persona.channels === undefined || persona.channels.includes(channel))
    ) {
      return channel;
    }
  }
  throw new EvalConfigError(
    `The persona ${persona.id} uses none of the channels ${channels.join(', ')}.`,
  );
}

/**
 * Every persona at every suite, suite by suite, with its profile, channel, start time and
 * computed expectations. The same input gives the same matrix: the rotation has no randomness.
 */
export function buildMatrix(input: MatrixInput): Scenario[] {
  const { suites, personas, profiles, channels } = input;
  uniqueIds(suites, 'suite');
  uniqueIds(personas, 'persona');
  uniqueIds(profiles, 'profile');
  uniqueIds(
    channels.map((id) => ({ id })),
    'channel',
  );
  const half = Math.floor(suites.length / 2);
  const core =
    input.core ??
    ((personaIndex: number, suiteIndex: number) =>
      suiteIndex === personaIndex % suites.length ||
      suiteIndex === (personaIndex + half) % suites.length);

  return suites.flatMap((suite, suiteIndex) =>
    personas.map((persona, personaIndex): Scenario => {
      const profile = profiles[(personaIndex + suiteIndex) % profiles.length] as Profile;
      const channel = channelFor(channels, personaIndex, suiteIndex, persona);
      const instance = persona.build(suite);
      const startAt = zonedInstant(
        input.date,
        instance.startsAt ?? input.defaultStart,
        suite.timeZone,
      ).toISOString();
      const context: ScenarioContext = { suite, profile, channel, startAt };
      const { decide } = input;
      const required =
        typeof input.required === 'function' ? input.required(context) : (input.required ?? []);
      const outcomes =
        decide === undefined
          ? undefined
          : expectedOutcomes(instance, (facts) => decide(facts, context), { required });
      const { outcomes: _rule, ...expect } = instance.expect;
      return {
        id: `${suite.id}.${persona.id}`,
        suite,
        persona,
        instance,
        profile,
        channel,
        startAt,
        expect: { ...expect, ...(outcomes === undefined ? {} : { outcomes }) },
        core: core(personaIndex, suiteIndex),
      };
    }),
  );
}

export interface ScenarioFilter {
  readonly suites?: readonly string[];
  readonly personas?: readonly string[];
  readonly scenarios?: readonly string[];
  readonly profiles?: readonly string[];
  readonly core?: boolean;
  readonly limit?: number;
}

/** The scenarios a run plays. Unknown names are an error: a typo must not pass as "0 failed". */
export function selectScenarios(all: readonly Scenario[], filter: ScenarioFilter = {}): Scenario[] {
  const known = (pick: (scenario: Scenario) => string) => [...new Set(all.map(pick))];
  const check = (wanted: readonly string[] | undefined, names: readonly string[], what: string) => {
    const unknown = (wanted ?? []).filter((name) => !names.includes(name));
    if (unknown.length > 0) {
      throw new EvalConfigError(
        `Unknown ${what}: ${unknown.join(', ')}. Known: ${names.join(', ')}.`,
      );
    }
  };
  check(
    filter.suites,
    known((scenario) => scenario.suite.id),
    'suite',
  );
  check(
    filter.personas,
    known((scenario) => scenario.persona.id),
    'persona',
  );
  check(
    filter.profiles,
    known((scenario) => scenario.profile.id),
    'profile',
  );
  check(
    filter.scenarios,
    known((scenario) => scenario.id),
    'scenario',
  );
  const has = (wanted: readonly string[] | undefined, value: string) =>
    wanted === undefined || wanted.length === 0 || wanted.includes(value);
  const selected = all.filter(
    (scenario) =>
      has(filter.suites, scenario.suite.id) &&
      has(filter.personas, scenario.persona.id) &&
      has(filter.profiles, scenario.profile.id) &&
      has(filter.scenarios, scenario.id) &&
      (filter.core !== true || scenario.core),
  );
  return filter.limit === undefined ? selected : selected.slice(0, Math.max(0, filter.limit));
}
