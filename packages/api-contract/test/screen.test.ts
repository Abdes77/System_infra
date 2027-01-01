// The shape of a screen (`@erp/api-contract/screen`): the limits, the strict nodes, documents built
// to break a parser, and issues that give nothing back of what the writer wrote.
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { contractToJson, procedure, schemas } from '../src/index.ts';
import {
  SCREEN_BLOCKS,
  SCREEN_LIMITS,
  screenDraftSchema,
  screenSchema,
} from '../src/schemas/screen.ts';

interface Node {
  [member: string]: unknown;
  children?: Node[];
  slots?: Record<string, Node[]>;
}

let made = 0;
const uuid = () => `00000000-0000-7000-8000-${String(++made).padStart(12, '0')}`;
const node = (type = 'text', more: Node = {}): Node => ({
  id: uuid(),
  type,
  v: 1,
  settings: {},
  ...more,
});
const doc = (root: Node, more: object = {}) => ({ format: 1, title: 'Orders', root, ...more });
/** `depth` nodes, each in the one before it. */
const chain = (depth: number, wrap: (n: Node) => Node): Node => {
  let n = node();
  for (let i = 1; i < depth; i++) n = node('tabs', wrap(n));
  return n;
};
const inChildren = (n: Node): Node => ({ children: [n] });
const inSlot = (n: Node): Node => ({ slots: { tab1: [n] } });
/** `[path, message]` of every issue; `[]`: accepted. Every issue is a custom one, bare. */
const issues = (input: unknown, schema: z.ZodType = screenSchema) =>
  (schema.safeParse(input).error?.issues ?? []).map((i) => {
    expect(Object.keys(i).sort()).toEqual(['code', 'message', 'path']);
    expect(i.code).toBe('custom');
    return [i.path.join('.'), i.message];
  });

/** All eight types, in four levels, with children and slots. */
const full = () =>
  doc(
    node('tabs', {
      settings: { tabs: [{ id: 'tab1', label: { en: 'One' } }], variable: 'tab' },
      slots: {
        tab1: [
          node('text', { children: [node('figure', { children: [node('chart')] }), node('list')] }),
          node('board'),
        ],
        tab2: [node('calendar'), node('detail')],
      },
    }),
  );
const bytesOf = (x: unknown) => Buffer.byteLength(JSON.stringify(x));

describe('screenSchema', () => {
  it('takes a full screen of all eight types and gives it back unchanged', () => {
    const screen = full();
    const before = structuredClone(screen);
    const used = new Set(JSON.stringify(screen).match(/(?<="type":")[a-z]+/g));
    expect([...used].sort()).toEqual([...SCREEN_BLOCKS].sort());
    expect(screenSchema.parse(screen)).toEqual(before);
    expect(screenDraftSchema.parse(screen)).toEqual(before);
    expect(schemas.screenSchema).toBe(screenSchema);
  });

  it('takes a type that is not offered, and refuses what is no type', () => {
    expect(issues(doc(node('form')))).toEqual([]);
    expect(issues(doc(node('No type')))).toEqual([['root.type', 'shape']]);
  });

  it.each(['on', 'visibleWhen', 'roles', 'invented', '__proto__'])(
    'refuses the member %s at the document, the root and in a slot',
    (member) => {
      // `defineProperty`, because assigning `__proto__` would set the prototype.
      const withMember = <T extends object>(x: T): T =>
        Object.defineProperty(x, member, { value: {}, enumerable: true });
      expect(issues(withMember(doc(node())))).toEqual([['', 'shape']]);
      expect(issues(doc(withMember(node())))).toEqual([['root', 'shape']]);
      expect(issues(doc(node('tabs', inSlot(withMember(node())))))).toEqual([
        ['root.slots', 'shape'],
      ]);
      expect(issues(doc(node('text', { children: [withMember(node())] })))).toEqual([
        ['root.children.0', 'shape'],
      ]);
      expect(issues(withMember(doc(node())), screenDraftSchema)).toEqual([['', 'shape']]);
    },
  );

  it('refuses a member that is missing or of the wrong kind', () => {
    for (const member of ['id', 'type', 'v', 'settings']) {
      const { [member]: _, ...rest } = node();
      expect(issues(doc(rest)), member).toEqual([[`root.${member}`, 'shape']]);
    }
    expect(issues(doc(node(), { format: 2 }))).toEqual([['format', 'shape']]);
    expect(issues(doc(node('text', { id: 'ABC' })))).toEqual([['root.id', 'shape']]);
    expect(issues(doc(node('text', { v: 0 })))).toEqual([['root.v', 'shape']]);
    expect(issues(doc(node('text', { settings: [] })))).toEqual([['root.settings', 'shape']]);
    expect(issues(doc(node('text', { children: {} as Node[] })))).toEqual([
      ['root.children', 'shape'],
    ]);
    for (const input of [undefined, null, 'x', 1, [], () => 1]) {
      expect(issues(input)).toEqual([['', 'shape']]);
    }
  });

  it('takes 12 blocks and refuses 13, wherever they are', () => {
    const some = (n: number) => Array.from({ length: n }, () => node());
    expect(issues(doc(node('text', { children: some(11) })))).toEqual([]);
    expect(issues(doc(node('text', { children: some(12) })))).toEqual([['', 'too_many_blocks']]);
    const mixed = (n: number) =>
      node('tabs', { slots: { tab1: some(5), tab2: [node('text', { children: some(n) })] } });
    expect(issues(doc(mixed(5)))).toEqual([]);
    expect(issues(doc(mixed(6)))).toEqual([['', 'too_many_blocks']]);
  });

  it('takes depth 4 and refuses depth 5, through children and through slots', () => {
    expect(issues(doc(chain(4, inChildren)))).toEqual([]);
    expect(issues(doc(chain(4, inSlot)))).toEqual([]);
    expect(issues(doc(chain(5, inChildren)))).toEqual([
      ['root.children.0.children.0.children.0.children', 'too_deep'],
    ]);
    expect(issues(doc(chain(5, inSlot)))).toEqual([['root.slots', 'too_deep']]);
  });

  it('counts the size in bytes of UTF-8', () => {
    const sized = (bytes: number) => {
      const screen = doc(node('text', { settings: { text: { en: '' } } }));
      const left = bytes - bytesOf(screen);
      // Three bytes each, one character: far below the limit when counted as characters.
      const text = '€'.repeat(Math.floor(left / 3)) + 'x'.repeat(left % 3);
      (screen.root.settings as { text: { en: string } }).text.en = text;
      expect(bytesOf(screen)).toBe(bytes);
      expect(JSON.stringify(screen).length).toBeLessThan(SCREEN_LIMITS.bytes / 2);
      return screen;
    };
    expect(issues(sized(32_768))).toEqual([]);
    expect(issues(sized(32_769))).toEqual([['', 'too_large']]);
    expect(issues(sized(32_769), screenDraftSchema)).toEqual([['', 'too_large']]);
  });

  it('takes an empty title and one of 120 characters, and refuses 121', () => {
    expect(issues(doc(node(), { title: '' }))).toEqual([]);
    expect(issues(doc(node(), { title: 'x'.repeat(120) }))).toEqual([]);
    expect(issues(doc(node(), { title: 'x'.repeat(121) }))).toEqual([['title', 'shape']]);
  });

  it('refuses documents built to break a parser, without a throw', () => {
    const levels = 100_000;
    const nested = (wrap: (n: unknown) => unknown) => {
      let x: unknown = node();
      for (let i = 0; i < levels; i++) x = wrap(x);
      return x;
    };
    const cycle: Record<string, unknown> = {};
    cycle.self = cycle;
    const loop = node();
    loop.children = [loop];
    const deep: Record<string, unknown> = {
      children: doc(nested((n) => ({ ...node(), children: [n] })) as Node),
      slots: doc(nested((n) => ({ ...node(), slots: { tab1: [n] } })) as Node),
      'settings objects': doc(node('text', { settings: nested((n) => ({ a: n })) })),
      'settings lists': doc(node('text', { settings: { a: nested((n) => [n]) } })),
    };
    const other: Record<string, unknown> = {
      cycle: doc(node('text', { settings: cycle })),
      'node cycle': doc(loop),
      bigint: doc(node('text', { settings: { a: 1n } })),
    };
    const large: Record<string, unknown> = {
      '5 MB of text': doc(node('text', { settings: { a: 'x'.repeat(5_000_000) } })),
      '5 MB of nodes': doc(node('text', { children: Array(60_000).fill(node()) })),
      '5 MB of faults': doc(node('text', { children: Array(2_500_000).fill(0) })),
    };
    for (const schema of [screenSchema, screenDraftSchema]) {
      // Whether the stack or the size gives out first is the engine's choice.
      for (const [name, input] of Object.entries(deep)) {
        const found = issues(input, schema);
        expect(found, name).toHaveLength(1);
        expect(['too_deep', 'too_large'], name).toContain(found[0]?.[1]);
      }
      for (const [name, input] of Object.entries(other)) {
        expect(issues(input, schema), name).toEqual([['', 'shape']]);
      }
      for (const [name, input] of Object.entries(large)) {
        expect(issues(input, schema), name).toEqual([['', 'too_large']]);
      }
    }
  });

  it('gives back no name and no value of the writer, and at most 20 issues', () => {
    const marker = 'zqMarker';
    const marked = (faults: number) =>
      doc(
        node('tabs', {
          [marker]: marker,
          id: marker,
          slots: {
            [marker]: [node('text', { [marker]: 1, id: marker }), marker as unknown as Node],
            [`${marker} is no slot name`]: [],
          },
          children: Array.from({ length: faults }, () => node(`${marker} is no type`)),
        }),
        { [marker]: marker, title: marker.repeat(20) },
      );
    for (const schema of [screenSchema, screenDraftSchema]) {
      const result = z.object({ screen: schema }).safeParse({ screen: marked(2) });
      expect(JSON.stringify(result.error?.issues)).not.toContain(marker);
      expect(result.error?.issues.every((i) => i.path[0] === 'screen')).toBe(true);
      expect(issues(marked(2), schema).sort()).toEqual([
        ['', 'shape'],
        ['root', 'shape'],
        ['root.children.0.type', 'shape'],
        ['root.children.1.type', 'shape'],
        ['root.id', 'shape'],
        ['root.slots', 'shape'],
        ['title', 'shape'],
      ]);
      expect(issues(marked(40), schema)).toHaveLength(20);
    }
  });

  it('refuses a slot whose name zod passes over', () => {
    const slots = JSON.parse(`{"__proto__": [${JSON.stringify(node())}]}`);
    expect(issues(doc(node('tabs', { slots })))).toEqual([['root', 'shape']]);
  });

  it('takes a draft without format, ids and versions, and a stored screen not', () => {
    const draft = {
      title: 'Orders',
      root: {
        type: 'tabs',
        settings: {},
        slots: {
          tab1: [{ type: 'text', settings: {}, children: [{ type: 'list', settings: {} }] }],
        },
      },
    };
    expect(issues(draft, screenDraftSchema)).toEqual([]);
    expect(issues(draft)).toEqual([
      ['format', 'shape'],
      ['root.id', 'shape'],
      ['root.v', 'shape'],
      ['root.slots', 'shape'],
    ]);
    const { title: _, ...untitled } = draft;
    expect(issues(untitled, screenDraftSchema)).toEqual([['title', 'shape']]);
  });

  it('is described by contractToJson, and is required where a contract names it', () => {
    const input = z.object({ screen: screenSchema });
    const router = {
      check: procedure({ feature: 'core', scope: 'tenant' })
        .input(input)
        .output(z.object({ screen: screenSchema.nullable() })),
    };
    const [described] = contractToJson(router).procedures;
    expect(described?.input).toMatchObject({
      properties: {
        screen: {
          type: 'object',
          additionalProperties: false,
          required: ['format', 'root', 'title'],
          properties: { root: { required: ['id', 'settings', 'type', 'v'] } },
        },
      },
      required: ['screen'],
    });
    expect(JSON.stringify(described?.output)).toContain('"maxLength":120');
    expect(input.safeParse({}).success).toBe(false);
  });
});
