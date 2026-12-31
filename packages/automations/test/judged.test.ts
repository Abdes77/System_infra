// @vitest-environment node
// A content is judged once: `choose` takes the very object `checkContent` made for the very same
// definition, and nothing else. The judging is counted by the texts that are looked at.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  AutomationDef,
  AutomationState,
  ChooseInput,
  Content,
  PartDef,
  VersionRow,
} from '../src/index.ts';
import { checkContent, choose, defineAutomation } from '../src/index.ts';
import { load } from './cases/load.ts';

const looked = vi.hoisted(() => ({ texts: 0 }));
vi.mock('../src/text.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/text.ts')>();
  return {
    ...real,
    textProblems: (...args: Parameters<typeof real.textProblems>) => {
      looked.texts += 1;
      return real.textProblems(...args);
    },
  };
});

/** One part of every kind: text, texts, number, choice, switch. */
const raw = () => load('starts.json').definitions.reply as AutomationDef;
const def = defineAutomation(raw());
const GOOD: Content = {
  prompt: 'Greet {company}.',
  examples: ['Thank you.', 'See you.'],
  warmth: 0.5,
  tone: 'formal',
  emoji: true,
};
/** The texts of `GOOD`: one judging looks at each once. */
const ONCE = 3;
const BAD = { ...GOOD, prompt: 'See www.firma.' };

function judged(by: AutomationDef, content: unknown = GOOD): Content {
  const checked = checkContent(by, content);
  if (!checked.ok) throw new Error(JSON.stringify(checked.problems));
  return checked.content;
}

const row = (number: number, content: unknown, format = def.format): VersionRow => ({
  number,
  origin: 'staff',
  sha256: 'the same for every row',
  format,
  content: content as Content,
  state: 'in_use',
  limitsRev: 0,
});
const stateOf = (inUse: VersionRow, previous: VersionRow | null = null): AutomationState => ({
  inUse,
  previous,
  trial: null,
  freeze: false,
  base: false,
  returnedBases: [],
  now: '2026-12-24T08:00:00.000Z',
});
const INPUT: ChooseInput = {
  takesPart: false,
  limitsRev: 0,
  baseSha256: 'base',
  arm: null,
  remembered: null,
};
const run = (by: AutomationDef, content: unknown) =>
  choose(by, stateOf(row(2, content, by.format)), INPUT);
const refused = (by: AutomationDef) => ({
  number: 0,
  content: by.base,
  why: 'unreadable',
  counted: false,
});

beforeEach(() => {
  looked.texts = 0;
});

describe('what checkContent made', () => {
  it('cannot be changed afterwards, whatever the kind of the part', () => {
    const examples = ['Thank you.', 'See you.'];
    const given: Record<string, unknown> = { ...GOOD, examples };
    const content = judged(def, given) as Record<string, unknown>;
    expect(def.parts.map((part) => part.kind).sort()).toEqual([
      'choice',
      'number',
      'switch',
      'text',
      'texts',
    ]);
    const others: Record<PartDef['kind'], unknown> = {
      text: 'www.firma',
      texts: ['www.firma'],
      number: 99,
      choice: 'rude',
      switch: 'yes',
    };
    for (const { key, kind } of def.parts) {
      const value = others[kind];
      expect(() => {
        content[key] = value;
      }).toThrow(TypeError);
      expect(() => Object.defineProperty(content, key, { value })).toThrow(TypeError);
      expect(() => Object.defineProperty(content, key, { get: () => value })).toThrow(TypeError);
      expect(() => delete content[key]).toThrow(TypeError);
    }
    expect(() => {
      content.more = 1;
    }).toThrow(TypeError);
    expect(() => Object.setPrototypeOf(content, { more: 1 })).toThrow(TypeError);
    const list = content.examples as string[];
    for (const change of [
      () => list.push('www.firma'),
      () => list.pop(),
      () => list.sort(),
      () => list.splice(0, 1, 'www.firma'),
      () => {
        list[0] = 'www.firma';
      },
      () => {
        list.length = 0;
      },
      () => Object.defineProperty(list, 0, { value: 'www.firma' }),
      () => Object.setPrototypeOf(list, null),
    ]) {
      expect(change).toThrow(TypeError);
    }
    // The object it was made from is another one, down to its lists.
    given.prompt = 'www.firma';
    examples[0] = 'www.firma';
    expect(content).toStrictEqual(GOOD);
  });

  it('is a new object in every call, also for one it made', () => {
    const first = judged(def);
    expect(judged(def, first)).not.toBe(first);
    expect(looked.texts).toBe(2 * ONCE);
  });
});

describe('a judged content', () => {
  it('is not judged again, wherever it stands and however often it is picked', () => {
    const content = judged(def);
    expect(looked.texts).toBe(ONCE);
    for (let i = 0; i < 100; i++) {
      expect(run(def, content)).toStrictEqual({
        number: 2,
        content: GOOD,
        why: 'in_use',
        counted: false,
      });
    }
    const candidate = row(3, content);
    const inUse = row(2, content);
    const trial: AutomationState = {
      ...stateOf(inUse),
      trial: {
        id: 'trial',
        testId: 'test',
        stage: 1,
        candidate: { ...candidate, state: 'trial' },
        against: inUse,
        watchedUntil: '2026-12-24T08:10:00.000Z',
        full: false,
        place: null,
        tenants: null,
      },
    };
    const input: ChooseInput = { ...INPUT, takesPart: true, arm: 'new' };
    expect(choose(def, trial, input)).toMatchObject({ number: 3, why: 'candidate', counted: true });
    // The version before the one in use, and a remembered state.
    const older = stateOf(row(2, content, def.format + 1), row(1, content));
    expect(choose(def, older, INPUT)).toMatchObject({ number: 1, why: 'previous' });
    const remembered = { ...INPUT, remembered: stateOf(inUse) };
    expect(choose(def, null, remembered)).toMatchObject({ number: 2, why: 'in_use' });
    expect(looked.texts).toBe(ONCE);
  });

  it('still runs only with its format, and when it is neither refused nor returned', () => {
    const content = judged(def);
    const other = stateOf(row(2, content, def.format + 1));
    expect(choose(def, other, INPUT)).toEqual(refused(def));
    for (const state of ['refused', 'returned'] as const) {
      const out = stateOf({ ...row(2, content), state });
      expect(choose(def, out, INPUT)).toEqual(refused(def));
    }
  });

  it('is judged when it is a copy, and refused when one part of the copy is another', () => {
    const content = judged(def);
    const copies = [{ ...content }, structuredClone(content), JSON.parse(JSON.stringify(content))];
    for (const copy of [...copies, Object.freeze({ ...content }), new Proxy(content, {})]) {
      looked.texts = 0;
      expect(run(def, copy)).toMatchObject({ number: 2, why: 'in_use' });
      expect(looked.texts).toBe(ONCE);
    }
    for (const change of [
      { prompt: 'See www.firma.' },
      { examples: ['Thank you.', 'See www.firma.'] },
      { warmth: 2 },
      { tone: 'rude' },
      { emoji: 1 },
      { more: 'part' },
    ]) {
      expect(run(def, { ...content, ...change })).toEqual(refused(def));
      expect(run(def, Object.freeze({ ...content, ...change }))).toEqual(refused(def));
    }
    // It inherits from a judged one, and is none.
    expect(run(def, Object.create(content))).toEqual(refused(def));
  });
});

describe('a content that only looks judged', () => {
  it('is refused when it is frozen with everything in it', () => {
    const frozen = Object.freeze({ ...BAD, examples: Object.freeze(['Thank you.']) });
    for (let i = 0; i < 3; i++) expect(run(def, frozen)).toEqual(refused(def));
  });

  it('is judged in every run when a getter or a proxy answers for it', () => {
    let prompt = 'Greet {company}.';
    const getter = Object.freeze({
      ...GOOD,
      get prompt() {
        return prompt;
      },
    });
    const proxy = new Proxy(
      { ...GOOD },
      { get: (target, key) => (key === 'prompt' ? prompt : Reflect.get(target, key)) },
    );
    for (const content of [getter, proxy]) {
      prompt = 'Greet {company}.';
      expect(run(def, content)).toMatchObject({ number: 2, content: GOOD });
      prompt = 'See www.firma.';
      expect(run(def, content)).toEqual(refused(def));
    }
  });

  it('is not given out when its row answers with a judged one first', () => {
    const answers: unknown[] = [judged(def), BAD];
    const inUse = {
      ...row(2, null),
      get content() {
        return (answers.length > 1 ? answers.shift() : answers[0]) as Content;
      },
    };
    expect(choose(def, stateOf(inUse), INPUT)).toMatchObject({ number: 2, content: GOOD });
    expect(choose(def, stateOf(inUse), INPUT)).toEqual(refused(def));
  });

  it('is refused in the second and the hundredth run as in the first', () => {
    expect(checkContent(def, BAD).ok).toBe(false);
    looked.texts = 0;
    for (let i = 1; i <= 100; i++) {
      expect(run(def, BAD)).toEqual(refused(def));
      expect(looked.texts).toBe(i * ONCE);
    }
  });
});

describe('the definition a content was judged by', () => {
  it('is the object, not its key: another one judges for itself', () => {
    const start = raw();
    const parts = start.parts.map((p) => (p.key === 'tone' ? { ...p, of: ['friendly'] } : p));
    // The same key and format; it does not know the tone of `GOOD`.
    const stricter = defineAutomation({ ...start, parts } as AutomationDef);
    expect([stricter.key, stricter.format]).toEqual([def.key, def.format]);
    const content = judged(def);
    expect(run(stricter, content)).toEqual(refused(stricter));
    expect(run(def, content)).toMatchObject({ number: 2 });

    // The same text defined twice accepts it as well, after a look of its own.
    const twin = defineAutomation(raw());
    looked.texts = 0;
    expect(run(twin, content)).toMatchObject({ number: 2, content: GOOD });
    expect(looked.texts).toBe(ONCE);
  });

  it('is trusted only while nothing in it can change', () => {
    const start = raw();
    const loose = start.parts.map((part) => ({ ...part }));
    const own = { ...def };
    const getter = Object.freeze({
      ...def,
      get parts() {
        return loose;
      },
    });
    const inherits = Object.freeze(Object.create({ ...def }));
    const shallow = Object.freeze({ ...start, parts: loose });
    for (const by of [own, getter, inherits, shallow] as AutomationDef[]) {
      const content = judged(by);
      looked.texts = 0;
      expect(run(by, content)).toMatchObject({ number: 2 });
      expect(looked.texts).toBe(ONCE);
    }
    const content = judged(shallow as AutomationDef);
    (loose.find((part) => part.key === 'prompt') as { maxChars: number }).maxChars = 3;
    expect(run(shallow as AutomationDef, content)).toEqual(refused(shallow as AutomationDef));
  });

  it('is not trusted when its frozen list of parts has an iterator of its own', () => {
    const strict = def.parts.map((p) => (p.key === 'tone' ? { ...p, of: ['friendly'] } : p));
    let now: readonly unknown[] = def.parts;
    const parts = [...def.parts];
    Object.defineProperty(parts, Symbol.iterator, { value: () => now[Symbol.iterator]() });
    const by = Object.freeze({ ...def, parts: Object.freeze(parts) });
    const content = judged(by);
    now = strict;
    expect(run(by, content)).toEqual(refused(by));
  });

  /** The verdict while the rule `on` is answered, then a run once it is not. */
  function afterTheRule(by: AutomationDef, content: Content, rule: { on: boolean }) {
    rule.on = true;
    const checked = checkContent(by, content);
    rule.on = false;
    return run(by, checked.ok ? checked.content : content);
  }

  it('is judged by the rules it holds: one that a proxy answered is gone in the next run', () => {
    const rule = { on: false };
    const answering = <T extends object>(target: T, name: string, on: unknown, off?: unknown): T =>
      new Proxy(Object.freeze(target), {
        get: (from, key) =>
          key === name && (rule.on || off !== undefined)
            ? rule.on
              ? on
              : off
            : Reflect.get(from, key),
      });
    const withPart = (key: string, change: (part: PartDef) => PartDef): AutomationDef =>
      Object.freeze({
        ...def,
        parts: Object.freeze(def.parts.map((part) => (part.key === key ? change(part) : part))),
      });
    const strict = withPart('tone', (p) => Object.freeze({ ...p, of: Object.freeze(['kind']) }));
    const { parts: _parts, ...noParts } = def;
    const { toolNames: _tools, ...noTools } = def;
    const cases: Record<string, readonly [AutomationDef, Content]> = {
      'the parts': [
        answering(noParts as AutomationDef, 'parts', def.parts, strict.parts) as AutomationDef,
        GOOD,
      ],
      'the tools': [
        answering(noTools as AutomationDef, 'toolNames', ['made_up_tool']),
        { ...GOOD, prompt: 'Use made_up_tool.' },
      ],
      'a member of a part': [
        withPart('prompt', (part) => {
          const { placeholders: _names, ...rest } = part as PartDef & { placeholders?: unknown };
          return answering(rest as PartDef, 'placeholders', ['company']);
        }),
        GOOD,
      ],
      'how a list is asked': [
        withPart('tone', (part) =>
          Object.freeze({ ...part, of: answering(['kind'], 'includes', () => true) } as PartDef),
        ),
        GOOD,
      ],
    };
    for (const [name, [by, content]] of Object.entries(cases)) {
      expect(afterTheRule(by, content, rule), name).toEqual(refused(by));
    }
  });

  it('is judged by the rules it holds: one that it inherits is gone in the next run', () => {
    const { toolNames: _tools, ...noTools } = def;
    const parts = def.parts.map((part) => {
      const { placeholders: _names, ...rest } = part as PartDef & { placeholders?: unknown };
      return Object.freeze(rest);
    });
    const by = Object.freeze({ ...noTools, parts: Object.freeze(parts) }) as AutomationDef;
    for (const [name, value, content] of [
      ['placeholders', ['company'], GOOD],
      ['toolNames', ['made_up_tool'], { ...GOOD, prompt: 'Use made_up_tool.' }],
    ] as const) {
      const rule = {
        set on(on: boolean) {
          if (on) Object.defineProperty(Object.prototype, name, { value, configurable: true });
          else Reflect.deleteProperty(Object.prototype, name);
        },
      };
      try {
        expect(afterTheRule(by, content, rule), name).toEqual(refused(by));
      } finally {
        rule.on = false;
      }
    }
  });

  it('is not trusted when it was changed and frozen while it judged', () => {
    const parts = [...def.parts];
    const by = { ...def, parts };
    const examples = new Proxy(['Thank you.'], {
      get(target, key) {
        // `prompt` was judged before; from here on it is too long.
        if (key === '0' && !Object.isFrozen(by)) {
          const at = parts.findIndex((part) => part.key === 'prompt');
          parts[at] = Object.freeze({ ...parts[at], maxChars: 3 } as PartDef);
          Object.freeze(parts);
          Object.freeze(by);
        }
        return Reflect.get(target, key);
      },
    });
    const content = judged(by, { ...GOOD, examples });
    expect(Object.isFrozen(by)).toBe(true);
    expect(run(by, content)).toEqual(refused(by));
  });
});
