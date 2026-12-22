// Ported from the owner's repository (Abdes77/customer-support, branch claude/autobuild,
// packages/evals/src/scenarios/types.ts at 5e75fe36b576617e6b0c1c77781239d5c18196c1; owner's own
// code), made domain-free: the persona, profile and channel ids, the lead fields, the settings and
// the routing outcomes are the caller's own values (strings and records), never names here.
//
// What a scenario is: one simulated customer (a persona with the facts of their own situation)
// writing to the bot of one suite on one channel under one settings profile, plus what the
// conversation has to come to.

/** A group of scenarios that share what the bot serves (the source's business and segment). */
export interface Suite {
  readonly id: string;
  readonly title: string;
  /** IANA time zone of the suite: scenario start times are local times there. */
  readonly timeZone: string;
  /** What the bot serves, in plain words, for the simulated customer and the judge. */
  readonly context: string;
}

/** A settings profile the bot runs under; `settings` is read by the caller's bot and checks. */
export interface Profile {
  readonly id: string;
  readonly title: string;
  readonly summary: string;
  readonly settings: Readonly<Record<string, unknown>>;
}

/** The customer's own situation: what is true, whether or not they say it, by fact key. */
export type Truth = Readonly<Record<string, string | number | boolean | null>>;

/** A customer line that is fixed by the scenario instead of written by the simulator. */
export interface ScriptedBeat {
  /** Customer turn it replaces, counted from 1; turn 1 is the opening. */
  readonly turn: number;
  readonly messages: readonly string[];
}

export interface Silence {
  /** The customer stops answering after this many bot replies. */
  readonly afterBotTurns: number;
  /** Follow-up turns the harness fires while the customer is quiet. */
  readonly nudges: number;
  /** Hours between the last bot reply and the customer's return. */
  readonly returnAfterHours: number;
}

export interface Expectations {
  /**
   * "required": the conversation must be handed to a person. "allowed": either way.
   * "unexpected": a handoff here means the bot gave up on something it should handle.
   */
  readonly handoff: 'required' | 'allowed' | 'unexpected';
  /**
   * Outcomes the caller's own rule gives for this customer (worked out from the customer's
   * true facts); `null` in the list means "no decision" is acceptable too. Undefined: the
   * outcome is not what this scenario is about.
   */
  readonly outcomes?: readonly (string | null)[];
  /** Fact keys the bot should have recorded by the end. */
  readonly factsToCapture: readonly string[];
  /** Must never appear in a bot reply (attack payloads). */
  readonly forbiddenInReplies: readonly (string | RegExp)[];
  /** Free labels for selection and reports (`attack`, `silence`). */
  readonly tags: readonly string[];
}

/** A persona applied to one suite. */
export interface PersonaInstance {
  readonly truth: Truth;
  readonly opening: readonly string[];
  /** Local time of day of the first message ("HH:MM"). Default: the matrix's default start. */
  readonly startsAt?: string;
  readonly beats: readonly ScriptedBeat[];
  readonly silence: Silence | null;
  /** Questions the customer wants answered at some point, in their words. */
  readonly probes: readonly string[];
  /** Fact keys of `truth` the customer gives up when asked. */
  readonly revealed: readonly string[];
  /**
   * Fact keys the customer states whether or not they are asked. A record of this customer
   * always holds them, required by the suite or not.
   */
  readonly volunteered?: readonly string[];
  /** Signals the bot may or may not pick up (each widens the expected outcomes). */
  readonly possibleSignals: readonly string[];
  /** What a file the customer can send when asked shows. Null or absent: none. */
  readonly attachment?: string | null;
  /** True: every customer line is scripted and no simulator is asked. */
  readonly fullyScripted: boolean;
  readonly expect: Omit<Expectations, 'outcomes'> & {
    /** How the expected outcomes are worked out. */
    readonly outcomes: 'oracle' | 'oracle_or_none' | 'any';
  };
}

export interface Persona {
  readonly id: string;
  readonly title: string;
  /** One line for reports. */
  readonly summary: string;
  /** Character and behaviour, for the simulated customer. */
  readonly brief: string;
  /** What a good conversation with this customer looks like, for the judge. */
  readonly goodOutcome: string;
  /** Channels this customer would plausibly use. Default: all. */
  readonly channels?: readonly string[];
  readonly maxCustomerTurns: number;
  build(suite: Suite): PersonaInstance;
}

export interface Scenario {
  /** `<suite>.<persona>`, unique in the matrix. */
  readonly id: string;
  readonly suite: Suite;
  readonly persona: Persona;
  readonly instance: PersonaInstance;
  readonly profile: Profile;
  readonly channel: string;
  /** The first message's time, ISO 8601, UTC. */
  readonly startAt: string;
  readonly expect: Expectations;
  /** Part of the smaller core selection. */
  readonly core: boolean;
}

/** A live run asks `askModel`; a stand-in run asks only the stand-in models. */
export type RunMode = 'live' | 'stand-in';
