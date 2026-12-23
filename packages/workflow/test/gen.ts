// Seeded generators of valid workflow bodies and of outcomes for them (step T08BS05). A body is a
// tree: each step after the first hangs on a free member slot of an earlier step. No built-in
// random source is used: the same seed gives the same body on every machine.
import {
  type SimulatedOutcome,
  type Step,
  type Trigger,
  WORKFLOW_EVENTS,
  type WorkflowBody,
} from '../src/index.ts';

type Rng = () => number;
type Json = Record<string, unknown>;

/** mulberry32: a small 32-bit generator; `[0, 1)`. */
export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A generator of the seeds' own; `salt` keeps `genBody` and `genOutcomes` apart. */
const rngOf = (seed: number, salt: number): Rng => mulberry32(Math.imul(seed, 0x9e3779b1) ^ salt);

const int = (r: Rng, from: number, to: number): number => from + Math.floor(r() * (to - from + 1));
const pick = <T>(r: Rng, list: readonly T[]): T => list[int(r, 0, list.length - 1)] as T;
const chance = (r: Rng, p: number): boolean => r() < p;
const many = <T>(r: Rng, min: number, max: number, make: (i: number) => T): T[] =>
  Array.from({ length: int(r, min, max) }, (_, i) => make(i));

export const STEP_TYPES = [
  'condition',
  'createRecord',
  'updateRecord',
  'email',
  'notify',
  'approval',
  'wait',
  'callConnector',
  'ai',
] as const;
type StepType = (typeof STEP_TYPES)[number];

/** A lower-case UUID from the generator. */
function uuid(r: Rng, used: Set<string>): string {
  for (;;) {
    const h = Array.from({ length: 32 }, () => int(r, 0, 15).toString(16)).join('');
    const id = `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20)}`;
    if (!used.has(id)) {
      used.add(id);
      return id;
    }
  }
}

const f = (formula: string) => ({ formula });
const FORMULAS = ['amount > 100', 'owner', 'title', '1 + 2', 'status = "open"', 'due_date'];
const NAMES = ['Check the amount', 'Ask the manager', 'Send mail', 'Notify the team', 'Wait'];
const AUTHOR = [
  '{record} was changed',
  '{actor} changed {record}',
  '{count} records need a look',
  'Please check {record}',
  'Plain text',
];
const ZONES = ['UTC', 'Europe/Berlin', 'America/New_York', 'Asia/Tokyo', 'Australia/Sydney'];

/** A language map with `en` and sometimes `de`; `make` gives the text of a language. */
function texts(r: Rng, make: (lang: string) => string): Record<string, string> {
  return chance(r, 0.3) ? { en: make('en'), de: make('de') } : { en: make('en') };
}

/** A template: text with at most 20 closed placeholders. */
const template = (r: Rng) =>
  texts(r, (lang) => {
    const n = chance(r, 0.1) ? 20 : int(r, 0, 3);
    const placeholders = Array.from({ length: n }, (_, i) => `{{ ${pick(r, FORMULAS)} }} #${i}`);
    return [lang === 'de' ? 'Hallo' : 'Hello', ...placeholders].join(' ');
  });
const author = (r: Rng) => texts(r, () => pick(r, AUTHOR));
const values = (r: Rng, used: Set<string>) =>
  Object.fromEntries(many(r, 0, 3, () => [uuid(r, used), f(pick(r, FORMULAS))] as const));
const recipients = (r: Rng, used: Set<string>) => ({
  ...(chance(r, 0.6) ? { users: many(r, 0, 3, () => uuid(r, used)) } : {}),
  ...(chance(r, 0.6) ? { roles: many(r, 0, 3, () => uuid(r, used)) } : {}),
  ...(chance(r, 0.4) ? { userFields: many(r, 0, 2, () => f('owner')) } : {}),
});

/** A trigger of the kinds in turn and its record type (the type a trigger record has, if any). */
function genTrigger(r: Rng, used: Set<string>): { trigger: Trigger; recordType: boolean } {
  switch (pick(r, ['record', 'schedule', 'button', 'webhook', 'event'] as const)) {
    case 'record': {
      const on = pick(r, [
        ['created'],
        ['updated'],
        ['deleted'],
        ['created', 'updated'],
        ['updated', 'created'],
      ] as const);
      return {
        trigger: {
          kind: 'record',
          typeId: uuid(r, used),
          on: [...on],
          ...(chance(r, 0.5) ? { fields: many(r, 0, 3, () => uuid(r, used)) } : {}),
          ...(chance(r, 0.5) ? { when: f(pick(r, FORMULAS)) } : {}),
        },
        recordType: !(on.length === 1 && on[0] === 'deleted'),
      };
    }
    case 'schedule': {
      const every = pick(r, ['hour', 'day', 'week', 'month'] as const);
      return {
        trigger: {
          kind: 'schedule',
          every,
          minute: int(r, 0, 59),
          ...(every === 'hour' ? {} : { hour: int(r, 0, 23) }),
          ...(every === 'week' ? { weekday: pick(r, [1, 2, 3, 4, 5, 6, 7] as const) } : {}),
          ...(every === 'month' ? { monthDay: int(r, 1, 28) } : {}),
          timeZone: pick(r, ZONES),
        },
        recordType: false,
      };
    }
    case 'button': {
      const typed = chance(r, 0.5);
      return {
        trigger: {
          kind: 'button',
          ...(typed ? { typeId: uuid(r, used) } : {}),
          ...(chance(r, 0.5) ? { roles: many(r, 0, 3, () => uuid(r, used)) } : {}),
        },
        recordType: typed,
      };
    }
    case 'event': {
      const event = pick(r, WORKFLOW_EVENTS);
      const named = event.inputs.filter(() => chance(r, 0.4));
      return {
        trigger: {
          kind: 'event',
          topic: event.topic,
          ...(named.length > 0
            ? {
                where: Object.fromEntries(
                  named.map((i) => [i.name, many(r, 1, 20, (n) => `value ${n}`)]),
                ),
              }
            : {}),
        },
        recordType: false,
      };
    }
    default:
      return {
        trigger: {
          kind: 'webhook',
          inputs: many(r, 0, 4, (i) => ({
            name: `in${i}`,
            type: pick(r, ['text', 'number', 'boolean', 'date'] as const),
          })),
        },
        recordType: false,
      };
  }
}

/** A member of a step that can name the next step; `records` are the saved records above it. */
type Slot = { parent: Json | null; member: string; records: string[] };

/** The members of a step that name steps. */
const membersOf = (type: StepType): string[] =>
  type === 'condition'
    ? ['then', 'else']
    : type === 'approval'
      ? ['approved', 'rejected']
      : ['next'];

/**
 * One valid workflow body of one to 100 steps (about one seed in ten exactly 100): every step
 * type and trigger kind occurs across seeds, every limit of the shape holds and `treeIssues`
 * finds nothing.
 */
export function genBody(seed: number): WorkflowBody {
  const r = rngOf(seed, 0x5eed);
  const used = new Set<string>();
  const { trigger, recordType } = genTrigger(r, used);
  const count = chance(r, 0.1) ? 100 : int(r, 1, 99);
  const steps: Json[] = [];
  let saved = 0;
  let start: string | undefined;
  const free: Slot[] = [{ parent: null, member: 'start', records: [] }];

  for (let n = 0; n < count; n++) {
    // The slot: often the newest one (long chains), else any free one (wide trees).
    const at = chance(r, 0.5) ? free.length - 1 : int(r, 0, free.length - 1);
    const slot = free.splice(at, 1)[0] as Slot;
    const id = uuid(r, used);
    const type = pick(r, STEP_TYPES);
    const step: Json = { id, type, ...(chance(r, 0.3) ? { name: { en: pick(r, NAMES) } } : {}) };
    let records = slot.records;
    switch (type) {
      case 'condition':
        step.when = f(pick(r, FORMULAS));
        break;
      case 'createRecord':
        step.typeId = uuid(r, used);
        step.values = values(r, used);
        if (chance(r, 0.6)) {
          saved += 1;
          step.saveAs = `rec${saved}`;
          records = [...records, step.saveAs as string];
        }
        break;
      case 'updateRecord': {
        const targets: Json[] = [{ kind: 'formula', typeId: uuid(r, used), id: f('owner') }];
        if (recordType) targets.push({ kind: 'trigger' });
        if (records.length > 0) targets.push({ kind: 'var', name: pick(r, records) });
        step.target = pick(r, targets);
        step.values = values(r, used);
        break;
      }
      case 'email':
        step.to = many(r, 0, chance(r, 0.1) ? 20 : 3, () => f('owner'));
        step.subject = template(r);
        step.body = template(r);
        break;
      case 'notify': {
        step.to = recipients(r, used);
        step.title = author(r);
        if (chance(r, 0.5)) step.body = author(r);
        const named: (string | { var: string })[] = [];
        if (recordType) named.push('trigger');
        for (const name of records) named.push({ var: name });
        if (named.length > 0 && chance(r, 0.7)) step.record = pick(r, named);
        break;
      }
      case 'approval':
        step.approvers = recipients(r, used);
        step.mode = pick(r, ['any', 'all'] as const);
        step.title = author(r);
        if (chance(r, 0.5)) step.dueHours = int(r, 1, 2160);
        if (chance(r, 0.4)) step.escalateTo = recipients(r, used);
        break;
      case 'wait':
        if (chance(r, 0.5)) step.hours = int(r, 1, 8760);
        else step.until = f('due_date');
        break;
      case 'callConnector': {
        step.connectionId = uuid(r, used);
        step.operation = `op${int(r, 0, 9)}`;
        step.input = Object.fromEntries(
          many(r, 0, 3, (i) => [`key${i}`, chance(r, 0.5) ? f(pick(r, FORMULAS)) : template(r)]),
        );
        if (chance(r, 0.6)) {
          step.outputs = many(r, 0, 3, (i) => ({
            name: `out${i}`,
            pointer: pick(r, ['', '/a', '/a/b', '/items/0/id']),
            type: pick(r, ['text', 'number', 'boolean', 'date'] as const),
          }));
        }
        if (chance(r, 0.6)) {
          saved += 1;
          step.saveAs = `call${saved}`;
        }
        break;
      }
      case 'ai': {
        step.instruction = template(r);
        const kind = pick(r, ['text', 'choice', 'number'] as const);
        if (kind === 'choice') {
          step.output = {
            kind,
            options: many(r, 1, chance(r, 0.1) ? 19 : 4, (i) => `Option ${i}`).concat(
              chance(r, 0.1) ? ['x'.repeat(80)] : [],
            ),
          };
        } else if (kind === 'text' && chance(r, 0.5)) {
          step.output = { kind, maxChars: int(r, 1, 4000) };
        } else step.output = { kind };
        saved += 1;
        step.saveAs = `ai${saved}`;
        break;
      }
    }
    if (slot.parent === null) start = id;
    else slot.parent[slot.member] = id;
    steps.push(step);
    for (const member of membersOf(type)) free.push({ parent: step, member, records });
  }

  return {
    name: { en: `Workflow ${seed}` },
    ...(chance(r, 0.5) ? { description: { en: 'A generated workflow.' } } : {}),
    enabled: chance(r, 0.5),
    trigger,
    runAs: chance(r, 0.7) ? { kind: 'trigger' } : { kind: 'role', roleId: uuid(r, used) },
    ...(start === undefined ? {} : { start }),
    steps: steps as Step[],
  };
}

/**
 * An outcome for most steps of `body`: one of the outcomes of the step's type or `fail`; some
 * steps are left out (the walk then takes the default outcome).
 */
export function genOutcomes(seed: number, body: WorkflowBody): Record<string, SimulatedOutcome> {
  const r = rngOf(seed, 0x0c0de);
  const out: Record<string, SimulatedOutcome> = {};
  for (const step of body.steps) {
    if (chance(r, 0.3)) continue;
    out[step.id] = chance(r, 0.08)
      ? 'fail'
      : pick(r, membersOf(step.type) as ('next' | 'then' | 'else' | 'approved' | 'rejected')[]);
  }
  return out;
}
