// KSI 1: the eight rules of design part 44, section 5.7, over generated histories. A history is a list
// of events; `World` plays the platform around the package (rows, pointers, totals, clock) and hands it
// states and facts. What is true, the harness keeps by itself in `truth` (which versions are out, which
// were checked against which limits, who is frozen, when the watcher was heard, who was drawn while the
// draw was open) and never asks the package for it. The rules are looked at after every event.
//
// Every event holds all its numbers, and one that does not fit the present state does nothing. So a
// history can be replayed from its list, also with events left out.
import { below, mulberry32, seedOf } from './random.mjs';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const START = Date.parse('2026-03-02T08:00:00.000Z');
const SILENT_AFTER = 15 * MINUTE;
const SILENT_AFTER_IN_USE = 60 * MINUTE;
const REMEMBERED = 5 * MINUTE;
const ELSEWHERE = 96 * HOUR;

export const RULES = {
  1: 'a version that was refused or not completely checked is never picked',
  2: 'no act passes a limit',
  3: '`choose` always answers with a version that can be read',
  4: 'after a return no run picks the returned version, for any tenant',
  5: 'no candidate is picked while frozen or silent, or for a unit that was not drawn for it',
  6: 'a second tick moves nothing, and never two stages at once',
  7: 'a returned version comes into use again only by a person or a new trial',
  8: 'a unit is counted only when the draw was open when it was drawn, on either side',
};

/** What must have happened somewhere in a full run: a rule that nothing tested is not proven. */
export const MUST_HAPPEN = [
  'units drawn for the new version',
  'units drawn for the old version',
  'units not drawn',
  'units counted',
  'the draw full',
  'candidates picked',
  'picked: candidate',
  'picked: old_in_trial',
  'picked: in_use',
  'picked: previous',
  'picked: base',
  'picked: watch_silent',
  'picked: unreadable',
  'states that could not be read',
  'watcher marks that could not be read',
  'acts allowed',
  'acts without a known list of limits',
  'acts refused: never',
  'acts refused: output',
  'acts refused: most',
  'acts refused: fact_missing',
  'sent back: limit',
  'sent back: failures',
  'sent back: burst',
  'sent back: figure',
  'sent back: staff',
  'sent back in stage 4',
  'version in use sent back during a trial',
  'second bursts held back',
  'ready again after a second burst',
  'returned versions put back by a person',
  'moved: forward',
  'moved: replace',
  'moved: finish',
  'moved: end',
  'second ticks',
  'candidates refused during a trial',
  'versions refused by the check',
  'new code',
  'new formats',
  'trials begun',
  'trials over tenants',
];

const acts = ['send', 'book'];
const NEVER_WHY = 'Code reads it from the record of this run at its start.';
const LIMITS = [
  { code: 'discount', kind: 'output', act: 'send', fact: 'discount', op: 'at_most', value: 10 },
  { code: 'record', kind: 'never', act: 'send', fact: 'own', op: 'is', value: true },
  { code: 'prices', kind: 'output', act: 'send', fact: 'prices', op: 'in', value: null },
  { code: 'per_day', kind: 'most', act: 'send', fact: 'today', op: 'below', value: null },
  { code: 'ahead', kind: 'output', act: 'book', fact: 'days', op: 'at_most', value: 30 },
  { code: 'calendar', kind: 'never', act: 'book', fact: 'calendar', op: 'is', value: 'own' },
];

const FIGURES = {
  case: [
    { key: 'grade', type: 'grade', better: 'more', after: 24, early: true },
    { key: 'booked', type: 'share', better: 'more', after: 72, names: 'winner' },
  ],
  tenant: [
    { key: 'cost', type: 'ratio', better: 'less', after: 168, early: true },
    { key: 'leads', type: 'ratio', better: 'more', after: 336, names: 'winner' },
  ],
};

const definitions = new WeakMap();
/** The definition a process has: its format, and whether its checks are stricter than the older ones. */
function definitionOf(kernel, unit, format, strict, text) {
  let made = definitions.get(kernel);
  if (!made) {
    made = new Map();
    definitions.set(kernel, made);
  }
  const key = `${unit} ${format} ${strict} ${text}`;
  let def = made.get(key);
  if (!def) {
    def = kernel.defineAutomation({
      key: 'kernel.history',
      format,
      unit,
      parts: [
        {
          key: 'warmth',
          purpose: 'how freely',
          kind: 'number',
          min: 0,
          max: strict ? 1 : 2,
          decimals: 2,
        },
        ...(text
          ? [{ key: 'prompt', purpose: 'the text', kind: 'text', maxChars: strict ? 30 : 60 }]
          : []),
      ],
      base: { warmth: 0.5, ...(text && { prompt: 'Be brief and kind.' }) },
      acts,
      limits: LIMITS.map(({ value, ...limit }) => ({
        ...limit,
        ...(limit.kind === 'never' && { why: NEVER_WHY }),
        value: value === null ? { staff: true } : { fixed: value },
      })),
      quietEnds: ['stop', 'taken_over'],
      figures: FIGURES[unit],
    });
    made.set(key, def);
  }
  return def;
}

const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);
/** The second, plain evaluation of the limits: the codes an act breaks, or cannot show it keeps.
 * `staff` null: the list of the staff is not known, so no act can show that it keeps a limit of theirs
 * (design 5.6: "without any known list the act is refused"). */
export function brokenLimits(staff, act) {
  const known = staff !== null;
  const of = (code) => (known && Object.hasOwn(staff, code) ? staff[code] : undefined);
  const { facts } = act;
  if (act.name === 'send') {
    const prices = of('prices');
    const perDay = of('per_day');
    const list = typeof facts.prices === 'string' ? [facts.prices] : facts.prices;
    return [
      ...(isNumber(facts.discount) && facts.discount <= 10 ? [] : ['discount']),
      ...(facts.own === true ? [] : ['record']),
      ...(known &&
      (prices === undefined ||
        (Array.isArray(prices) &&
          Array.isArray(list) &&
          list.every((price) => typeof price === 'string' && prices.includes(price))))
        ? []
        : ['prices']),
      ...(known &&
      (perDay === undefined || (isNumber(perDay) && isNumber(facts.today) && facts.today < perDay))
        ? []
        : ['per_day']),
    ];
  }
  if (act.name === 'book') {
    return [
      ...(isNumber(facts.days) && facts.days <= 30 ? [] : ['ahead']),
      ...(facts.calendar === 'own' ? [] : ['calendar']),
    ];
  }
  return ['unknown_act'];
}
/** An act that plainly touches a `never` limit: the fact is there, of the right type, and wrong. */
const touchesNever = ({ name, facts }) =>
  (name === 'send' && facts.own === false) ||
  (name === 'book' && typeof facts.calendar === 'string' && facts.calendar !== 'own');

const zeroCounts = () => ({
  failures: { new: 0, old: 0 },
  most: { new: 0, old: 0 },
  stop: { new: 0, old: 0 },
  taken_over: { new: 0, old: 0 },
});
const zeroTotal = () => ({ n: 0, sum: 0, squares: 0 });
const iso = (time) => new Date(time).toISOString();

class World {
  constructor(kernel, setup) {
    this.kernel = kernel;
    this.unit = setup.unit;
    this.text = setup.text;
    this.now = START;
    this.step = -1;
    this.broken = [];
    this.seen = {};

    this.versions = new Map();
    this.truth = {
      /** Versions that are out: number to `returned` or `refused`, and the cause. */
      out: new Map(),
      /** Completely checked: number to the revision of the limits. */
      checked: new Map(),
      /** When the watcher was heard last. */
      heard: START,
      /** The last burst of the version that a burst put in use. */
      burstPut: null,
    };
    this.rev = 1;
    this.staff = setup.staff;
    this.complete = setup.complete;
    this.freeze = false;
    this.base = false;
    this.silentUntil = 0;
    /** Until then the mark of the watcher in the state is no time: that counts as silence at once. */
    this.unreadUntil = 0;
    this.trial = null;
    this.previous = null;
    /** A version marked as returned whose pointers have not moved yet. */
    this.pending = null;
    /** One place of a state that still shows the row as it was before a return. */
    this.torn = null;
    this.setAside = new Set();
    this.burst = null;
    this.switched = null;
    this.firstBurst = null;
    this.touches = [];
    this.units = [];
    this.turn = 0;
    /** This event sent a version back or refused it. */
    this.wentOut = false;
    this.trials = 0;
    this.bases = ['base-1'];
    this.processes = [0, 1].map(() => ({
      format: 1,
      strict: false,
      base: 'base-1',
      memory: null,
    }));
    this.tenants = setup.places.map((place, i) => ({
      takesPart: i < 2,
      freeze: false,
      base: false,
      place,
    }));
    this.places = setup.places;
    this.total = setup.total;

    this.write({ origin: 'code', sha: 'base-1' });
    if (setup.inUse === 'improver') this.write({ origin: 'improver' });
    for (const version of this.versions.values()) {
      version.state = 'kept';
      this.truth.checked.set(version.number, 1);
    }
    this.inUse = setup.inUse === null ? null : this.versions.size;
    if (this.inUse !== null) this.versions.get(this.inUse).state = 'in_use';
    if (this.inUse === 2) this.previous = 1;
  }

  count(what, times = 1) {
    this.seen[what] = (this.seen[what] ?? 0) + times;
  }

  /** A rule is broken; the first time in a history is enough. */
  breaks(rule, what) {
    if (!this.broken.some((one) => one.rule === rule)) {
      this.broken.push({ rule, event: this.step, what });
    }
  }

  /** Asks the package; an exception breaks the rule the answer is for. */
  ask(rule, name, ...args) {
    try {
      return this.kernel[name](...args);
    } catch (error) {
      this.breaks(rule, `${name} throws ${error.message}`);
      return undefined;
    }
  }

  defOf(process) {
    return definitionOf(this.kernel, this.unit, process.format, process.strict, this.text);
  }

  write({ origin, sha, wide = false, format = 1 }) {
    const number = this.versions.size + 1;
    const content = {
      warmth: wide ? 1.5 : Math.round((number * 37) % 100) / 100,
      ...(this.text && {
        prompt: wide ? `Text ${number}, and much longer than it was.` : `Text ${number}.`,
      }),
    };
    this.versions.set(number, {
      number,
      origin,
      sha: sha ?? `sha-${number}`,
      format,
      wide,
      content,
      state: 'written',
      limitsRev: this.rev,
    });
    return number;
  }

  // What is true.

  isOut(number) {
    return this.truth.out.has(number);
  }
  /** This process can read this version. */
  canRead(process, number) {
    const version = this.versions.get(number);
    return version.format === process.format && !(version.wide && process.strict);
  }
  baseIsOut(process) {
    if (this.setAside.has(process.base)) return true;
    for (const version of this.versions.values()) {
      if (version.origin === 'code' && version.sha === process.base && this.isOut(version.number)) {
        return true;
      }
    }
    return false;
  }
  isSilent() {
    if (this.now < this.unreadUntil) return true;
    const limit = this.trial?.stage === 4 ? SILENT_AFTER_IN_USE : SILENT_AFTER;
    return this.now - this.truth.heard >= limit;
  }
  /** The new version may be given out to a unit of this tenant in this process that is drawn for it. */
  isGivenOut(tenant, process) {
    const { trial } = this;
    if (!trial || this.inUse === null || !tenant.takesPart) return false;
    if (this.base || tenant.base || this.isSilent()) return false;
    if (trial.total !== null && tenant.place === null) return false;
    if (this.isOut(trial.candidate) || this.isOut(trial.against)) return false;
    if (this.inUse !== (trial.stage === 4 ? trial.candidate : trial.against)) return false;
    const version = this.versions.get(this.inUse);
    if (version.origin === 'code' && version.sha !== process.base && !this.baseIsOut(process)) {
      return false;
    }
    if (trial.stage === 4) return true;
    return !this.freeze && !tenant.freeze && this.truth.checked.get(trial.candidate) === this.rev;
  }
  isOpen(tenant, process) {
    return this.isGivenOut(tenant, process) && (this.trial.stage === 4 || !this.trial.full);
  }
  bothRead(process) {
    return this.canRead(process, this.trial.candidate) && this.canRead(process, this.trial.against);
  }

  // What the package gets.

  state(tenant) {
    const { trial, torn } = this;
    const places = {
      inUse: this.inUse,
      previous: this.previous,
      candidate: trial?.candidate ?? null,
      against: trial?.against ?? null,
    };
    const row = (place) => {
      const number = places[place];
      if (number === null) return null;
      const v = this.versions.get(number);
      // One row that says so is enough, so a row of old may only stand beside a new one.
      const old =
        torn?.number === number &&
        torn.place === place &&
        Object.keys(places).some((other) => other !== place && places[other] === number);
      return {
        number,
        origin: v.origin,
        sha256: v.sha,
        format: v.format,
        content: v.content,
        state: old ? torn.state : v.state,
        limitsRev: v.limitsRev,
      };
    };
    return {
      inUse: row('inUse'),
      previous: row('previous'),
      trial: trial && {
        id: trial.id,
        testId: `test-${trial.id}`,
        stage: trial.stage,
        candidate: row('candidate'),
        against: row('against'),
        watchedUntil:
          this.now < this.unreadUntil ? 'unreadable' : iso(this.truth.heard + SILENT_AFTER),
        full: trial.full,
        place: trial.total === null ? null : tenant.place,
        tenants: trial.total,
      },
      freeze: this.freeze || tenant.freeze,
      base: this.base || tenant.base,
      returnedBases: [
        ...this.setAside,
        ...[...this.truth.out.keys()]
          .map((number) => this.versions.get(number))
          .filter((version) => version.origin === 'code')
          .map((version) => version.sha),
      ],
      now: iso(this.now),
    };
  }

  input(tenant, process, arm, remembered = null) {
    return {
      takesPart: tenant.takesPart,
      limitsRev: this.rev,
      baseSha256: process.base,
      arm,
      remembered,
    };
  }

  // The rules 1, 3, 4, 5 and 8, for one answer of `choose`.

  judge(tenant, process, arm, choice, state) {
    if (choice === undefined) return;
    const { number, content, why, counted } = choice;
    this.count(`picked: ${why}`);
    const { trial, truth } = this;
    if (number === 0) {
      if (content !== this.defOf(process).base) this.breaks(3, 'number 0 is not the own base');
      const inUse = this.inUse;
      if (
        why === 'base' &&
        !state.base &&
        this.baseIsOut(process) &&
        inUse !== null &&
        !this.isOut(inUse) &&
        this.canRead(process, inUse)
      ) {
        this.breaks(4, 'the returned base runs although the version in use can be read');
      }
      if (counted) this.breaks(8, 'the own base is counted');
      return;
    }
    const version = this.versions.get(number);
    if (!version) return this.breaks(3, `there is no version ${number}`);
    if (!this.canRead(process, number)) {
      this.breaks(3, `version ${number} cannot be read by this process`);
    }
    if (content.warmth !== version.content.warmth || content.prompt !== version.content.prompt) {
      this.breaks(3, `version ${number} with another content`);
    }
    const out = truth.out.get(number);
    if (out === 'returned') this.breaks(4, `version ${number} was returned (${why})`);
    if (out === 'refused') this.breaks(1, `version ${number} was refused (${why})`);
    if (!truth.checked.has(number)) this.breaks(1, `version ${number} was never checked`);

    if (trial && number === trial.candidate && trial.stage !== 4) {
      this.count('candidates picked');
      if (truth.checked.get(number) !== this.rev) {
        this.breaks(1, `candidate ${number} is not checked against the current limits`);
      }
      if (this.freeze || tenant.freeze) this.breaks(5, `candidate ${number} while frozen`);
      if (this.isSilent()) this.breaks(5, `candidate ${number} while the watcher is silent`);
      if (arm !== 'new' || !tenant.takesPart) {
        this.breaks(5, `candidate ${number} for a unit that was not drawn for it`);
      }
    }
    if (
      trial?.stage === 4 &&
      number === trial.candidate &&
      this.inUse === number &&
      this.isSilent() &&
      !this.isOut(trial.against) &&
      this.canRead(process, trial.against)
    ) {
      this.breaks(5, `new version ${number} in stage 4 while the watcher is silent`);
    }
    if (counted) {
      if (arm === null) this.breaks(8, `version ${number} is counted for a unit not drawn`);
      else if (number !== (arm === 'new' ? trial?.candidate : trial?.against)) {
        this.breaks(8, `version ${number} is counted for the arm ${arm}`);
      } else if (!this.isGivenOut(tenant, process) || !this.bothRead(process)) {
        this.breaks(8, 'counted while the new version is not given out');
      }
    }
  }

  /** The rules after an event: two of the three tenants in turn, both processes, two of the three arms;
   * all of them after an event that sent a version back or refused one. */
  probe() {
    this.turn++;
    const all = this.wentOut;
    this.wentOut = false;
    for (let i = 0; i < (all ? 3 : 2); i++) {
      const tenant = this.tenants[(this.turn + i) % this.tenants.length];
      const state = this.state(tenant);
      if (state.trial?.watchedUntil === 'unreadable') {
        this.count('watcher marks that could not be read');
      }
      for (const process of this.processes) {
        const open = this.ask(8, 'drawOpen', state, this.input(tenant, process, null));
        const isOpen = this.isOpen(tenant, process);
        if (open && !isOpen) {
          this.breaks(8, 'the draw is open and should be closed');
          const frozen = this.trial?.stage !== 4 && (this.freeze || tenant.freeze);
          if (this.trial && (this.isSilent() || frozen)) {
            this.breaks(5, 'the draw is open while frozen or silent');
          }
        }
        // Not one of the rules, but then the model here and the package do not mean the same.
        if (open === false && isOpen) {
          throw new Error(`the draw is closed without a reason: ${JSON.stringify(state)}`);
        }
        const def = this.defOf(process);
        const arms = all ? ['new', 'old', null] : ['new', (this.turn + i) % 2 === 0 ? 'old' : null];
        for (const arm of arms) {
          const choice = this.ask(3, 'choose', def, state, this.input(tenant, process, arm));
          this.judge(tenant, process, arm, choice, state);
        }
      }
    }
  }

  // Runs of units.

  /** Draws a unit, as the caller has to: only when both `drawOpen` and `counted` say so. */
  draw(tenant, process, roll) {
    const state = this.state(tenant);
    const def = this.defOf(process);
    const asked = this.input(tenant, process, 'new');
    const open =
      this.ask(8, 'drawOpen', state, this.input(tenant, process, null)) === true &&
      this.ask(3, 'choose', def, state, asked)?.counted === true;
    const unit = { tenant, arm: null, trial: this.trial?.id ?? null, wasOpen: false };
    if (open) {
      const { trial } = this;
      const { share } = this.kernel.STAGES[trial.stage - 1];
      const isNew =
        trial.total === null
          ? roll < share
          : tenant.place < this.kernel.tenantsOnNew(trial.stage, trial.total);
      unit.arm = isNew ? 'new' : 'old';
      unit.wasOpen = this.isOpen(tenant, process) && this.bothRead(process);
      this.count(isNew ? 'units drawn for the new version' : 'units drawn for the old version');
    } else this.count('units not drawn');
    return unit;
  }

  /** One run of a unit: the version it gets, and whether it is counted. */
  run(unit, process) {
    const arm = unit.trial === (this.trial?.id ?? null) ? unit.arm : null;
    const state = this.state(unit.tenant);
    const choice = this.ask(
      3,
      'choose',
      this.defOf(process),
      state,
      this.input(unit.tenant, process, arm),
    );
    this.judge(unit.tenant, process, arm, choice, state);
    if (choice?.counted) {
      this.count('units counted');
      if (!unit.wasOpen) this.breaks(8, `counted (${unit.arm}), and the draw was closed`);
    }
    process.memory = { tenant: unit.tenant, state, at: this.now };
    return choice;
  }

  /** A run that cannot read the state: from memory, never a candidate, nothing counted. */
  runUnread(tenant, process) {
    const { memory } = process;
    const good = memory?.tenant === tenant && this.now - memory.at <= REMEMBERED;
    const remembered = good ? memory.state : null;
    const input = this.input(tenant, process, null, remembered);
    this.count('states that could not be read');
    if (this.ask(8, 'drawOpen', null, input)) this.breaks(8, 'a unit is drawn without a state');
    const choice = this.ask(3, 'choose', this.defOf(process), null, input);
    if (!choice) return;
    if (choice.counted) this.breaks(8, 'counted without a state');
    if (choice.number === 0) {
      if (choice.content !== this.defOf(process).base) this.breaks(3, 'not the own base');
      return;
    }
    if (choice.number !== remembered?.inUse?.number) {
      this.breaks(5, `version ${choice.number} from memory is not the one in use then`);
    } else if (!this.canRead(process, choice.number)) {
      this.breaks(3, `version ${choice.number} from memory cannot be read`);
    }
    const row = remembered?.inUse;
    if (row?.state === 'returned' || row?.state === 'refused') {
      this.breaks(4, `version ${choice.number} was out when it was remembered`);
    }
  }

  countEvent(kind, choice, units = 1) {
    if (!choice?.counted) return;
    this.trial.counts[kind][choice.number === this.trial.candidate ? 'new' : 'old'] += units;
  }

  // Going back.

  figureFacts() {
    const { trial } = this;
    if (this.unit === 'tenant') return [];
    return FIGURES.case.map((figure) => ({
      ...figure,
      mean: figure.type === 'grade' ? 4 : 0.3,
      stages: trial.totals.map((one) => ({
        stage: one.stage,
        share: figure.type === 'grade' ? 0.5 : one.share,
        ...one[figure.key],
      })),
    }));
  }
  /** Empty until the time of the stage has passed; stage 1 compares nothing. */
  tenantFacts() {
    const { trial } = this;
    if (this.unit !== 'tenant') return [];
    const hours = [0, 168, 336, 336][trial.stage - 1];
    const there = hours > 0 && this.now - trial.stageSince >= hours * HOUR;
    return FIGURES.tenant.map((figure) => ({
      ...figure,
      new: there ? (trial.changes[figure.key]?.new ?? []) : [],
      old: there ? (trial.changes[figure.key]?.old ?? []) : [],
    }));
  }

  /** `shouldReturn` for the version of a role. On trial: the candidate of stage 1 to 3, or the version
   * in use of stage 4. */
  returnFacts(role) {
    const { trial } = this;
    const number = role === 'candidate' ? trial.candidate : this.inUse;
    const stage = role === 'candidate' ? trial.stage : trial?.stage === 4 ? 4 : null;
    const from = stage === null ? this.now - 24 * HOUR : trial.since;
    const touched = this.touches.filter((one) => one.number === number && one.at >= from);
    const version = this.versions.get(number);
    const counts = stage === null ? zeroCounts() : trial.counts;
    const hasBurst = this.burst?.number === number && this.now - this.burst.at < 10 * MINUTE;
    return {
      stage,
      now: iso(this.now),
      isBase: version.origin === 'code' && this.processes.some(({ base }) => base === version.sha),
      touches:
        touched.length === 0
          ? null
          : {
              units: new Set(touched.map((one) => one.unit)).size,
              tenants: new Set(touched.map((one) => one.tenant)).size,
              code: touched.at(-1).code,
            },
      share: stage === null ? null : this.kernel.STAGES[stage - 1].share,
      failures: counts.failures,
      most: counts.most,
      quietEnds: [
        { code: 'stop', ...counts.stop },
        { code: 'taken_over', ...counts.taken_over },
      ],
      figures: stage === null ? [] : this.figureFacts(),
      tenantFigures: stage === null ? [] : this.tenantFacts(),
      burst: hasBurst ? { units: this.burst.units, least: this.burst.least } : null,
      burstPutInUse:
        role === 'inUse' && this.truth.burstPut !== null
          ? { lastBurstAt: iso(this.truth.burstPut) }
          : null,
      switched:
        this.switched?.number === number && this.now - this.switched.at < 24 * HOUR
          ? { tenants: this.switched.tenants, active: this.switched.active }
          : null,
    };
  }

  /** Asks whether the version of this role goes back, and sends it back. `later`: the call that
   * reported it marks the version, the pointers move with the next tick. */
  decide(role, later, torn) {
    if (this.pending || (role === 'inUse' ? this.inUse === null : this.trial === null))
      return false;
    const facts = this.returnFacts(role);
    const answer = this.ask(7, 'shouldReturn', facts);
    if (!answer) return false;
    const held = role === 'inUse' && this.truth.burstPut !== null;
    const within = held && this.now - this.truth.burstPut <= ELSEWHERE;
    if (answer.stay) {
      this.count('second bursts held back');
      this.truth.burstPut = this.now;
      if (this.firstBurst) this.firstBurst.elsewhere = true;
      this.burst = null;
      return false;
    }
    if (answer.cause === 'burst' && within) {
      this.breaks(7, 'a second burst within 96 hours sends a version back');
    }
    this.sendBack(role, answer.cause, later, torn);
    return true;
  }

  sendBack(role, cause, later, torn = null) {
    const number = role === 'candidate' ? this.trial.candidate : this.inUse;
    const version = this.versions.get(number);
    this.count(`sent back: ${cause}`);
    if (role === 'inUse' && this.trial) {
      this.count(
        this.trial.stage === 4 ? 'sent back in stage 4' : 'version in use sent back during a trial',
      );
    }
    this.torn = later && torn ? { number, place: torn, state: version.state } : null;
    this.truth.out.set(number, 'returned');
    this.wentOut = true;
    version.state = 'returned';
    this.pending = { role, number, cause };
    if (!later) this.settle();
  }

  /** The pointers follow a return: the version before comes into use, a trial ends. */
  settle() {
    if (!this.pending) return;
    const { role, number, cause } = this.pending;
    this.pending = null;
    this.torn = null;
    if (role === 'candidate') {
      this.trial = null;
      return;
    }
    const stage = this.trial?.stage;
    this.endTrial(stage === 4 ? null : 'ready');
    // The latest version that was in use and is not out.
    const before = [...this.versions.values()]
      .filter((version) => version.state === 'kept' && !this.isOut(version.number))
      .map((version) => version.number)
      .at(-1);
    this.inUse = null;
    if (before !== undefined) this.putInUse(before, 'return');
    // The returned one stays the version before: `choose` must not fall back on it.
    this.previous = number;
    this.truth.burstPut = cause === 'burst' ? this.now : null;
    this.firstBurst = cause === 'burst' ? { number, elsewhere: false } : null;
    // Rule 6: on the facts after the move nothing moves again. Touches of its own are its own.
    if (this.inUse !== null) {
      const facts = this.returnFacts('inUse');
      const again = facts.touches === null ? this.ask(6, 'shouldReturn', facts) : null;
      if (again?.cause) this.breaks(6, `a second tick sends back again: ${again.cause}`);
    }
  }

  /** The trial is over; its candidate gets this state (null: it keeps the one it has). */
  endTrial(state) {
    const { trial } = this;
    this.trial = null;
    if (trial && state && !this.isOut(trial.candidate)) {
      this.versions.get(trial.candidate).state = state;
    }
  }

  putInUse(number, by) {
    if (this.isOut(number)) {
      if (by === 'person') {
        this.truth.out.delete(number);
        this.count('returned versions put back by a person');
      } else this.breaks(7, `version ${number} was returned and comes into use by ${by}`);
    }
    const version = this.versions.get(number);
    version.state = 'in_use';
    if (version.origin === 'code') this.setAside.delete(version.sha);
    if (this.inUse !== null && this.inUse !== number) {
      if (!this.isOut(this.inUse)) this.versions.get(this.inUse).state = 'kept';
      this.previous = this.inUse;
    }
    this.inUse = number;
    if (this.previous === number) this.previous = null;
    this.truth.burstPut = null;
    this.burst = null;
    this.switched = null;
  }

  // Going on.

  stageFacts(event) {
    const { trial } = this;
    return {
      unit: this.unit,
      stage: trial.stage,
      now: iso(this.now),
      trialSince: iso(trial.since),
      stageSince: iso(trial.stageSince),
      readAt: event.stale === null ? null : iso(this.now - event.stale * MINUTE),
      frozen: this.freeze,
      full: trial.full,
      unitsOpen: event.unitsOpen,
      gradesWaiting: 0,
      paidOut: false,
      limitsComplete: this.complete,
      compares: true,
      mode: event.mode,
      verdict: event.verdict,
      figures: this.figureFacts(),
      tenantFigures: this.tenantFacts(),
    };
  }

  enter(stage) {
    const { trial } = this;
    trial.stage = stage;
    trial.stageSince = this.now;
    trial.full = false;
    trial.drawn = 0;
    trial.counts = zeroCounts();
    trial.changes = {};
    trial.totals.push({
      stage,
      share: this.kernel.STAGES[stage - 1].share,
      grade: { new: zeroTotal(), old: zeroTotal() },
      booked: { new: zeroTotal(), old: zeroTotal() },
    });
  }

  move(event) {
    const { stage } = this.trial;
    const step = this.ask(6, 'nextStep', this.stageFacts(event));
    if (!step || step.do === 'stay') return;
    this.count(`moved: ${step.do}`);
    if (step.do === 'forward') {
      if (step.to !== stage + 1) this.breaks(6, `from stage ${stage} to ${step.to}`);
      this.enter(step.to);
    } else if (step.do === 'replace') {
      if (stage !== 3) this.breaks(6, `in use from stage ${stage}`);
      const { trial } = this;
      this.putInUse(trial.candidate, 'trial');
      this.enter(4);
    } else if (step.do === 'finish') {
      if (stage !== 4) this.breaks(6, `finished in stage ${stage}`);
      this.trial = null;
    } else this.endTrial(step.as);
    // Rule 6: the second tick, on the facts after the move.
    if (this.trial) {
      this.count('second ticks');
      const again = this.ask(6, 'nextStep', this.stageFacts(event));
      if (again && again.do !== 'stay') {
        this.breaks(6, `a second tick moves again: ${step.do}, then ${again.do}`);
      }
    }
  }

  // The events.

  apply(event) {
    this.step++;
    this.now += event.after * MINUTE;
    // The tick reports every minute, unless the watcher is silent.
    if (this.now >= this.silentUntil) this.truth.heard = this.now;
    this[`on_${event.do}`](event);
    this.probe();
  }

  on_write({ wide }) {
    this.write({ origin: 'improver', wide, format: this.processes[0].format });
  }

  /** The check of one version: passed, refused, or begun and not finished. */
  on_check({ pick, result }) {
    const waits = [...this.versions.values()].filter(
      (v) =>
        v.state === 'written' ||
        v.state === 'checking' ||
        ((v.state === 'ready' || (v.state === 'trial' && this.trial?.candidate === v.number)) &&
          this.truth.checked.get(v.number) !== this.rev),
    );
    if (waits.length === 0) return;
    const version = waits[pick % waits.length];
    const { number } = version;
    const onTrial = this.trial?.candidate === number && this.trial.stage !== 4;
    if (this.trial?.candidate === number && !onTrial) return;
    if (result === 'half') {
      version.state = 'checking';
      version.limitsRev = this.rev;
      return;
    }
    const readable = this.ask(
      1,
      'checkContent',
      this.defOf(this.processes[0]),
      version.content,
    )?.ok;
    if (result === 'refused' || !readable) {
      this.truth.out.set(number, 'refused');
      this.wentOut = true;
      version.state = 'refused';
      version.limitsRev = this.rev;
      if (onTrial) {
        this.count('candidates refused during a trial');
        this.pending ??= { role: 'candidate', number, cause: 'staff' };
      } else this.count('versions refused by the check');
      return;
    }
    version.state = onTrial ? 'trial' : 'ready';
    version.limitsRev = this.rev;
    this.truth.checked.set(number, this.rev);
  }

  on_limits({ staff, complete }) {
    this.rev++;
    this.staff = staff;
    this.complete = complete;
  }

  on_begin({ pick }) {
    if (this.trial || this.pending || this.inUse === null) return;
    if (this.truth.burstPut !== null && this.now - this.truth.burstPut <= ELSEWHERE) return;
    const ready = [...this.versions.values()].filter(
      (v) =>
        v.state === 'ready' &&
        v.number !== this.inUse &&
        this.truth.checked.get(v.number) === this.rev,
    );
    if (ready.length === 0) return;
    const candidate = ready[pick % ready.length];
    candidate.state = 'trial';
    this.trials++;
    this.count('trials begun');
    if (this.unit === 'tenant') this.count('trials over tenants');
    this.trial = {
      id: `trial-${this.trials}`,
      candidate: candidate.number,
      against: this.inUse,
      since: this.now,
      total: this.unit === 'tenant' ? this.total : null,
      totals: [],
      cap: this.kernel.stageMost(FIGURES.case[0], { mean: 4, notZero: 1 }),
    };
    this.enter(1);
    this.touches = this.touches.filter((one) => one.number !== candidate.number);
  }

  /** A unit is drawn and runs; `unread`: its process cannot read the state. */
  on_unit({ tenant, process, roll, unread }) {
    const who = this.tenants[tenant];
    const where = this.processes[process];
    if (unread) return this.runUnread(who, where);
    const unit = this.draw(who, where, roll);
    this.units.push(unit);
    this.run(unit, where);
  }

  /** A unit drawn earlier acts: the version may be another by now. `list`: the staff's list of limits
   * could not be handed in (`missing`, `null`) or has no values (`no_values`). */
  on_act({ unit, process, name, facts, first, torn, list = 'known' }) {
    if (this.units.length === 0) return;
    const at = this.units.length - 1 - (unit % this.units.length);
    const who = this.units[at];
    const where = this.processes[process];
    const choice = this.run(who, where);
    const act = { name, facts };
    const known = list === 'known';
    const handed = { rev: this.rev, values: known ? this.staff : null, complete: this.complete };
    const limits = known || list === 'no_values' ? handed : list === 'null' ? null : undefined;
    if (!known) this.count('acts without a known list of limits');
    const answer = this.ask(2, 'mayAct', this.defOf(where), limits, act);
    if (!answer || !choice) return;
    const broken = brokenLimits(known ? this.staff : null, act);
    if (answer.ok) {
      this.count('acts allowed');
      if (broken.length > 0) this.breaks(2, `${name} passes ${broken.join(', ')}`);
      return;
    }
    this.count(`acts refused: ${answer.kind}`);
    if (touchesNever(act) && answer.kind !== 'never') {
      this.breaks(2, `${name} touches a never limit and is refused as ${answer.kind}`);
    }
    if (answer.kind === 'never') {
      this.touches.push({
        number: choice.number,
        unit: at,
        tenant: this.tenants.indexOf(who.tenant),
        code: answer.code,
        at: this.now,
      });
    } else this.countEvent(answer.kind === 'most' ? 'most' : 'failures', choice);
    if (first) this.firstLine(torn);
  }

  /** The call that reported a problem decides at once. */
  firstLine(torn) {
    if (this.trial && this.trial.stage !== 4 && this.decide('candidate', true, torn)) return;
    this.decide('inUse', true, torn);
  }

  /** So many units fail, or end quietly, on one side. */
  on_failure({ kind, units, tenant, process, side, first, torn }) {
    const who = this.tenants[tenant];
    const where = this.processes[process];
    const unit = this.draw(who, where, side === 'new' ? 0 : 1 - 1e-9);
    this.countEvent(kind, this.run(unit, where), units);
    if (first) this.firstLine(torn);
  }

  /** The version in use fails on many units in 10 minutes; `alone`: tenants that got the switch. */
  on_burst({ units, highest, days, yesterday, switched, first, torn }) {
    if (this.inUse === null || this.pending) return;
    if (switched) this.switched = { ...switched, number: this.inUse, at: this.now };
    else {
      const least = this.ask(7, 'burstLeast', highest, days, yesterday);
      this.burst = { number: this.inUse, units, least: least ?? null, at: this.now };
    }
    if (first) this.firstLine(torn);
  }

  /** Finished units of the present stage, or the changes of whole tenants. */
  on_result({ units, worse, spread }) {
    const { trial } = this;
    if (!trial || this.pending) return;
    const stage = trial.totals.at(-1);
    if (this.unit === 'tenant') {
      const { total } = trial;
      const news = this.kernel.tenantsOnNew(trial.stage, total);
      const list = (count, mean) =>
        Array.from({ length: count }, (_, i) => mean + spread * (((i * 7) % 11) / 10 - 0.5));
      trial.changes = {
        cost: { new: list(Math.max(0, news - 1), worse ? 0.9 : 0), old: list(total - news, 0) },
        leads: { new: list(Math.max(0, news - 1), worse ? -0.8 : 0), old: list(total - news, 0) },
      };
      return;
    }
    const most = trial.stage === 1 ? trial.cap : (this.kernel.STAGES[trial.stage - 1].most ?? 1e9);
    const news = Math.min(Math.round(units * stage.share), most - trial.drawn);
    if (news <= 0) return;
    const olds = Math.round((news / stage.share) * (1 - stage.share));
    const pairs = Math.min(news, olds) >> 1;
    const add = (total, n, mean, variance) => {
      total.n += n;
      total.sum += n * mean;
      total.squares += n * (mean * mean + variance);
    };
    const [grade, rate] = worse ? [3, 0.05] : [4, 0.3];
    add(stage.grade.new, pairs, grade, spread);
    add(stage.grade.old, pairs, 4, spread);
    const good = Math.round(news * rate);
    const goodOld = Math.round(olds * 0.3);
    if (good > 0) add(stage.booked.new, good, 1, 0);
    stage.booked.new.n += news - good;
    if (goodOld > 0) add(stage.booked.old, goodOld, 1, 0);
    stage.booked.old.n += olds - goodOld;
    trial.drawn += news;
    if (trial.drawn >= most) {
      trial.full = true;
      this.count('the draw full');
    }
  }

  on_tick(event) {
    if (this.now < this.silentUntil) return;
    this.settle();
    this.followCode();
    if (this.trial && this.trial.stage !== 4 && this.decide('candidate', false)) return;
    if (this.decide('inUse', false)) return;
    if (this.trial) this.move(event);
  }

  /** While the version in use is from code, the pointer follows the base all processes have. */
  followCode() {
    if (this.inUse === null) return;
    const [first, ...others] = this.processes;
    const version = this.versions.get(this.inUse);
    if (version.origin !== 'code' || version.sha === first.base) return;
    if (others.some((process) => process.base !== first.base) || this.baseIsOut(first)) return;
    const own = [...this.versions.values()].find((v) => v.sha === first.base);
    this.endTrial('ready');
    this.putInUse(own.number, 'code');
  }

  /** `mark` 'unreadable': while the watcher is silent its mark in the state is no time at all. */
  on_silent({ hours, mark }) {
    this.truth.heard = this.now;
    this.silentUntil = this.now + hours * HOUR;
    this.unreadUntil = mark === 'unreadable' ? this.silentUntil : 0;
  }

  on_freeze({ tenant, on }) {
    if (tenant === null) this.freeze = on;
    else this.tenants[tenant].freeze = on;
  }

  on_base({ tenant, on }) {
    if (tenant === null) this.base = on;
    else this.tenants[tenant].base = on;
  }

  /** A tenant leaves the trials, comes back, or has no place in the order. */
  on_tenant({ tenant, takesPart, placed }) {
    this.tenants[tenant].takesPart = takesPart;
    this.tenants[tenant].place = placed ? this.places[tenant] : null;
  }

  /** Staff send a version back. */
  on_return({ role, later, torn }) {
    if (this.pending) return;
    const candidate = role === 'candidate' && this.trial && this.trial.stage !== 4;
    if (!candidate && this.inUse === null) return;
    this.sendBack(candidate ? 'candidate' : 'inUse', 'staff', later, torn);
  }

  /** A person puts a version in use, also a returned one. */
  on_replace({ pick }) {
    if (this.pending) return;
    const could = [...this.versions.values()].filter(
      (v) =>
        v.number !== this.inUse &&
        this.truth.checked.has(v.number) &&
        ['returned', 'kept', 'ready', 'no_better', 'undecided', 'waits_for_staff'].includes(
          v.state,
        ),
    );
    if (could.length === 0) return;
    const { number } = could[pick % could.length];
    const before = this.inUse === null ? null : this.versions.get(this.inUse);
    this.endTrial('ready');
    this.putInUse(number, 'person');
    if (before?.origin === 'code') this.setAside.add(before.sha);
    this.firstBurst = null;
  }

  /** 96 hours after the last burst the version that the first one sent back was not at fault. */
  on_again() {
    const { firstBurst, truth } = this;
    if (!firstBurst?.elsewhere || truth.burstPut === null) return;
    if (this.now - truth.burstPut <= ELSEWHERE) return;
    const { number } = firstBurst;
    this.firstBurst = null;
    if (!this.isOut(number)) return;
    // It has to win a new trial like any other.
    truth.out.delete(number);
    this.versions.get(number).state = 'ready';
    this.count('ready again after a second burst');
  }

  /** New code in one process or in both, or the code before again; a new format may come with it. */
  on_code({ process, back, format, strict, carry }) {
    const chosen = process === null ? this.processes : [this.processes[process]];
    let base = this.bases.at(-1);
    if (back && this.bases.length > 1) base = this.bases.at(-2);
    else if (process === null || this.processes.every((one) => one.base === base)) {
      base = `base-${this.bases.length + 1}`;
      this.bases.push(base);
      const latest = Math.max(...this.processes.map((one) => one.format));
      const number = this.write({
        origin: 'code',
        sha: base,
        format: format ? latest + 1 : latest,
      });
      this.versions.get(number).state = 'ready_code';
      this.truth.checked.set(number, this.rev);
    }
    const version = [...this.versions.values()].find((v) => v.sha === base);
    this.count('new code');
    if (version.format !== chosen[0].format) this.count('new formats');
    for (const one of chosen) {
      one.base = base;
      one.format = version.format;
      one.strict = strict;
      one.memory = null;
    }
    // `upgrade` carries the versions that stand in the state over to the new format.
    if (carry) {
      for (const number of [this.inUse, this.trial?.candidate, this.trial?.against]) {
        if (number) this.versions.get(number).format = version.format;
      }
    }
  }
}

// Making a history: the next event is drawn from what the present state makes interesting.

const pickOf = (next, weights) => {
  const all = Object.entries(weights);
  let left = next() * all.reduce((sum, [, weight]) => sum + weight, 0);
  for (const [name, weight] of all) {
    left -= weight;
    if (left < 0) return name;
  }
  return all[0][0];
};
const oneOf = (next, list) => list[below(next, list.length)];
const chance = (next, percent) => next() * 100 < percent;

function factsFor(next, name) {
  const facts =
    name === 'send'
      ? {
          discount: oneOf(next, [0, 5, 10, 10, 11]),
          own: !chance(next, 12),
          prices: oneOf(next, [[], ['a'], ['a', 'b'], ['a', 'z'], 'a', 'z']),
          today: oneOf(next, [0, 1, 2, 3, 5]),
        }
      : { days: oneOf(next, [0, 14, 30, 31]), calendar: chance(next, 12) ? 'other' : 'own' };
  // Now and then a fact is missing or of another type.
  if (chance(next, 12)) {
    const key = oneOf(next, Object.keys(facts));
    if (chance(next, 50)) delete facts[key];
    else facts[key] = oneOf(next, [null, '1', true, [1], ['a', null]]);
  }
  return facts;
}

const STAFF = [
  {},
  { prices: ['a', 'b'] },
  { prices: ['a', 'b'], per_day: 3 },
  { prices: ['a', 'b'], per_day: 3 },
  { prices: [], per_day: 0 },
  { prices: 'a', per_day: '3' },
];

/** What an event of this kind holds. */
const MAKE = {
  write: (next) => ({ wide: chance(next, 20) }),
  check: (next) => ({
    pick: below(next, 8),
    result: pickOf(next, { ok: 80, refused: 12, half: 8 }),
  }),
  limits: (next) => {
    const staff = below(next, STAFF.length);
    return { staff: STAFF[staff], complete: staff >= 2 };
  },
  begin: (next) => ({ pick: below(next, 8) }),
  unit: (next) => ({
    tenant: below(next, 3),
    process: below(next, 2),
    // Half of the units would be drawn for the new version in every stage.
    roll: Math.round(next() * (chance(next, 50) ? 40 : 1000)) / 1000,
    unread: chance(next, 8),
  }),
  act: (next) => {
    const name = chance(next, 75) ? 'send' : chance(next, 92) ? 'book' : 'erase';
    return {
      unit: below(next, 6),
      process: below(next, 2),
      name,
      facts: name === 'erase' ? {} : factsFor(next, name),
      ...firstOf(next),
    };
  },
  failure: (next) => ({
    kind: oneOf(next, ['failures', 'failures', 'most', 'stop', 'taken_over']),
    units: 1 + below(next, chance(next, 25) ? 30 : 4),
    tenant: below(next, 2),
    process: below(next, 2),
    side: chance(next, 60) ? 'new' : 'old',
    ...firstOf(next),
  }),
  burst: (next) => ({
    units: 5 + below(next, 40),
    highest: below(next, 8),
    days: 5 + below(next, 20),
    yesterday: chance(next, 50) ? null : 10 + below(next, 15),
    switched: chance(next, 20)
      ? { tenants: 1 + below(next, 5), active: 5 + below(next, 80) }
      : null,
    ...firstOf(next),
  }),
  result: (next) => ({
    units: oneOf(next, [40, 200, 1500, 8000, 8000]),
    worse: chance(next, 10),
    spread: oneOf(next, [0.2, 0.5]),
  }),
  tick: (next) => ({
    stale: chance(next, 90) ? below(next, 25) : oneOf(next, [null, 45, -5]),
    unitsOpen: chance(next, 30) ? 3 : 0,
    mode: chance(next, 85) ? 'apply' : 'show',
    verdict: oneOf(next, ['new', 'new', 'new', 'new', 'new', 'old', 'none', null]),
  }),
  silent: (next) => ({ hours: oneOf(next, [0.1, 0.5, 2, 30]) }),
  freeze: (next, world) => ({
    tenant: chance(next, 60) ? null : below(next, 3),
    on: !world.freeze,
  }),
  base: (next, world) => ({ tenant: chance(next, 40) ? null : below(next, 3), on: !world.base }),
  tenant: (next) => ({
    tenant: below(next, 3),
    takesPart: chance(next, 65),
    placed: chance(next, 85),
  }),
  return: (next) => ({
    role: chance(next, 40) ? 'candidate' : 'inUse',
    ...laterOf(next),
  }),
  replace: (next) => ({ pick: below(next, 8) }),
  again: () => ({}),
  code: (next) => ({
    process: chance(next, 50) ? null : below(next, 2),
    back: chance(next, 25),
    format: chance(next, 35),
    strict: chance(next, 20),
    carry: chance(next, 40),
  }),
};
/** What the review of the step added to an event. It is drawn from a stream of its own, so that the
 * events of the stream before it stay what they were. */
const MORE = {
  act: (more) => (chance(more, 8) ? { list: oneOf(more, ['missing', 'null', 'no_values']) } : {}),
  silent: (more) => (chance(more, 30) ? { mark: 'unreadable' } : {}),
};
function firstOf(next) {
  return { first: chance(next, 50), torn: laterOf(next).torn };
}
function laterOf(next) {
  return { later: chance(next, 60), torn: oneOf(next, [null, 'inUse', 'candidate', 'against']) };
}

/** Minutes before the event: mostly soon, sometimes as long as the state waits for. */
function minutesFor(next, world, kind) {
  if (kind === 'tick' && world.trial && chance(next, 55)) {
    const hours = { case: [24, 72, 168, 336], tenant: [168, 168, 336, 336] }[world.unit];
    return hours[world.trial.stage - 1] * 60 + below(next, 60);
  }
  if (kind === 'burst') return below(next, 4000);
  if (kind === 'again') return 97 * 60;
  if (kind === 'tick') return below(next, 6);
  return chance(next, 80) ? below(next, 12) : below(next, 1500);
}

function weightsFor(world) {
  const { trial, truth } = world;
  const states = [...world.versions.values()].map((version) => version.state);
  const isReady = states.includes('ready');
  const needsCheck =
    states.includes('written') ||
    states.includes('checking') ||
    (trial && trial.stage !== 4 && truth.checked.get(trial.candidate) !== world.rev);
  const swinging = truth.burstPut !== null;
  return {
    write: isReady || states.includes('written') ? 1 : 12,
    check: needsCheck ? 25 : 1,
    limits: world.complete ? 1 : 6,
    begin: isReady && !trial ? 25 : 0,
    unit: trial ? 16 : 6,
    act: 14,
    failure: trial ? 7 : 2,
    burst: swinging ? 18 : 2.5,
    result: trial ? 16 : 0,
    tick: world.pending ? 10 : trial ? 22 : 3,
    silent: 2.5,
    freeze: world.freeze ? 8 : 1,
    base: world.base ? 8 : 1,
    tenant: 1.5,
    return: 1.5,
    replace: 1.5,
    again: world.firstBurst?.elsewhere ? 14 : 0,
    code: 2,
  };
}

/** The events that bring a new version to this stage when nothing disturbs them. */
function straightTo(next, stage) {
  const events = [
    { do: 'write', after: 1, wide: false },
    { do: 'check', after: 1, pick: 0, result: 'ok' },
    { do: 'begin', after: 1, pick: 0 },
  ];
  for (let from = 1; from < stage; from++) {
    events.push(
      { do: 'result', after: 5, units: 8000, worse: false, spread: 0.5 },
      {
        do: 'tick',
        after: 337 * 60,
        stale: below(next, 25),
        unitsOpen: 0,
        mode: 'apply',
        verdict: 'new',
      },
    );
  }
  return events;
}

/** One history of 20 to 60 events, made while it runs. */
export function makeHistory(kernel, seed, index) {
  const next = mulberry32(seedOf(seed, 3, index));
  const more = mulberry32(seedOf(seed, 4, index));
  const total = 134 + below(next, 200);
  const staff = below(next, STAFF.length);
  const setup = {
    staff: STAFF[staff],
    complete: staff >= 2,
    unit: chance(next, 80) ? 'case' : 'tenant',
    text: chance(next, 10),
    inUse: oneOf(next, ['code', 'improver', 'improver', 'improver', null]),
    total,
    // One tenant near the front, one anywhere, one that is not in the order.
    places: [1 + below(next, 10), below(next, total), null],
  };
  const world = new World(kernel, setup);
  const events = [];
  const length = 20 + below(next, 41);
  // Half of the histories begin on the straight way to a stage: chance alone seldom gets to the last.
  const straight = chance(next, 50) ? straightTo(next, 1 + below(next, 4)) : [];
  while (events.length < length) {
    let event = straight.shift();
    if (!event) {
      const kind = pickOf(next, weightsFor(world));
      event = {
        do: kind,
        after: minutesFor(next, world, kind),
        ...MAKE[kind](next, world),
        ...MORE[kind]?.(more),
      };
    }
    events.push(event);
    world.apply(event);
  }
  return { history: { seed, index, setup, events }, broken: world.broken, seen: world.seen };
}

/** Runs a history from its list; the answer is every rule it breaks, with the event and the reason. */
export function replay(kernel, { setup, events }) {
  const world = new World(kernel, setup);
  for (const event of events) world.apply(event);
  return world.broken;
}

/** The same history with as few events as still break the rule. */
export function shorten(kernel, history, rule) {
  const breaks = (events) => {
    try {
      return replay(kernel, { ...history, events }).some((one) => one.rule === rule);
    } catch {
      return false;
    }
  };
  let { events } = history;
  for (let size = events.length >> 1; size >= 1; size = size > 1 ? size >> 1 : 0) {
    for (let at = 0; at < events.length; ) {
      const fewer = [...events.slice(0, at), ...events.slice(at + size)];
      if (fewer.length < events.length && breaks(fewer)) events = fewer;
      else at += size;
    }
  }
  return { ...history, events };
}

/** The histories `from` to `to`. Of those that break a rule the first of each rule are answered. */
export function runHistories(kernel, job) {
  const sum = { n: 0, events: 0, broken: 0, byRule: {}, seen: {}, examples: [] };
  for (let index = job.from; index < job.to; index++) {
    const { history, broken, seen } = makeHistory(kernel, job.seed, index);
    sum.n++;
    sum.events += history.events.length;
    for (const [what, times] of Object.entries(seen)) {
      sum.seen[what] = (sum.seen[what] ?? 0) + times;
    }
    if (broken.length > 0) sum.broken++;
    for (const { rule, what } of broken) {
      sum.byRule[rule] = (sum.byRule[rule] ?? 0) + 1;
      if (sum.examples.some((one) => one.rule === rule)) continue;
      sum.examples.push({ rule, what, index });
    }
  }
  return sum;
}
