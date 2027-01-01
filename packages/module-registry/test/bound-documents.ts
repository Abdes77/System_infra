// Random answers of the procedures of the modules that keep their settings themselves, for the tests of
// their declarations here, in packages/server and in packages/runtime. The same seed gives the same
// documents, so a failure can be repeated. Every document is one the procedure can answer: the
// server's test runs what is stored through the module's own code and holds the rest to the contract.

export type Doc = Record<string, unknown>;
export const BOUND_NAMES = ['device', 'email', 'schedule'] as const;
export type BoundName = (typeof BOUND_NAMES)[number];

export const WEEKDAYS = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
] as const;

/** Names `Intl` knows beside those it lists, in the spellings it takes. */
const OTHER_ZONES = [
  'UTC',
  'utc',
  'GMT',
  'Etc/GMT+12',
  'Etc/GMT-14',
  'US/Pacific',
  'europe/berlin',
];
const ZONES = [...Intl.supportedValuesOf('timeZone'), ...OTHER_ZONES];
/** What may stand in an address before and after its `@`: no space, `<`, `>` or control character. */
const ADDRESS_PARTS = [...'aZ09.-_+!#$%&\'*/=?^`{|}~"(),:;[]\\', 'ü', 'ß', 'Ж', 'ا', '例', '😀'];

const clock = (minutes: number): string =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** Mulberry32 and the documents made with it. */
export function documents(seed: number) {
  let state = seed;
  const random = (): number => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const between = (low: number, high: number) => low + Math.floor(random() * (high - low + 1));
  const oneOf = <T>(list: readonly T[]) => list[between(0, list.length - 1)] as T;
  const many = <T>(count: number, make: (at: number) => T) =>
    Array.from({ length: count }, (_, at) => make(at));
  /** A whole number of `step` from `low` to `high`; the limits themselves often. */
  const whole = (low: number, high: number, step = 1) =>
    oneOf([low, high, between(low / step, high / step) * step]);

  const text = (length: number): string => {
    let made = '';
    while (made.length < length) {
      const part = oneOf(ADDRESS_PARTS);
      if (made.length + part.length <= length) made += part;
      else made += 'x';
    }
    return made;
  };
  /** One `@` with text on both sides, at most 254 characters; often without a dot after it. */
  const address = (): string => {
    const before = oneOf([1, 8, between(1, 200)]);
    const after = oneOf([1, 12, between(1, 253 - before), 253 - before]);
    return oneOf(['Ada@Example.test', 'a@b', `${text(before)}@${text(after)}`]);
  };

  /** Up to four spans that do not overlap, in any order; one may begin where another ends. */
  const spans = (): Doc[] => {
    const count = between(0, 4);
    const times = new Set<number>();
    while (times.size < count * 2) times.add(oneOf([between(0, 1439), between(0, 95) * 15]));
    const at = [...times].sort((a, b) => a - b);
    const made = many(count, (i) => ({
      open: clock(i > 0 && random() < 0.3 ? (at[i * 2 - 1] as number) : (at[i * 2] as number)),
      close: clock(at[i * 2 + 1] as number),
    }));
    return random() < 0.3 ? made.reverse() : made;
  };
  const rules = (): Doc => ({
    timeZone: oneOf(ZONES),
    weekly: Object.fromEntries(WEEKDAYS.map((day) => [day, spans()])),
    meetingMinutes: whole(10, 480, 5),
    slotStepMinutes: whole(5, 240, 5),
    bufferBeforeMinutes: whole(0, 240, 5),
    bufferAfterMinutes: whole(0, 240, 5),
    minLeadHours: whole(0, 720),
    maxDaysAhead: whole(1, 180),
    maxPerDay: oneOf([null, whole(1, 50)]),
  });
  const count = () => oneOf([0, between(0, 5000)]);
  const time = () =>
    new Date(Date.UTC(2026, 0, between(1, 365), 0, between(0, 1439))).toISOString();

  const answers: Record<BoundName, () => Doc> = {
    device: () => ({ mode: oneOf(['device', 'memory']) }),
    email: () => ({
      replyTo: oneOf([null, address()]),
      alertEmail: oneOf([null, address()]),
      paused: oneOf([
        null,
        { at: time(), reason: oneOf(['bounce_rate', 'complaint_rate', 'staff']) },
      ]),
      today: { external: count(), limit: count() },
      held30d: count(),
      limited30d: count(),
      version: count(),
    }),
    schedule: () => ({
      rules: rules(),
      version: count(),
      binding: {
        bound: random() < 0.5,
        issues: many(between(0, 2), (i) => ({ code: 'schedule_field_missing', key: `field_${i}` })),
      },
      calendly: {
        connected: random() < 0.5,
        connectionId: null,
        syncedAt: oneOf([null, time()]),
        errorCode: null,
      },
    }),
  };

  /** Members a newer server may have added to an object. */
  const added = (): Doc =>
    Object.fromEntries(
      many(between(0, 3), (i) => [
        `later${i}`,
        oneOf<unknown>([null, between(0, 9), 'ü', [], false, { deep: [{ x: between(0, 9) }] }]),
      ]),
    );
  /** `answer` with such members in every object of it. */
  const newer = <T>(answer: T): T => {
    if (Array.isArray(answer)) return answer.map(newer) as T;
    if (typeof answer !== 'object' || answer === null) return answer;
    const members = Object.entries(answer).map(([name, value]) => [name, newer(value)]);
    return { ...Object.fromEntries(members), ...added() } as T;
  };

  return { random, between, oneOf, many, address, rules, answers, added, newer };
}

/** `count` answers of a module. */
export const answersOf = (name: BoundName, count: number, seed: number): Doc[] => {
  const made = documents(seed);
  return made.many(count, made.answers[name]);
};

/** What the writing procedure gets when nothing of `answer` was changed. */
export const unchanged = (name: BoundName, answer: Doc): Doc => {
  if (name === 'device') return answer;
  const { replyTo, alertEmail, rules, version } = answer;
  if (name === 'schedule') return { rules, expectedVersion: version };
  return { replyTo, alertEmail, expectedVersion: version };
};

/** So that a declaration that changes what it was given is caught. */
export function freeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}
