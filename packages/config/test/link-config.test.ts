// The lists of `packages/config/src/link-config.ts` (permissions.md §5.7, "The configuration") as
// `linkConfig` applies them: a member no list names goes alone, wherever it stands. The stored format
// refuses such members today; this is what keeps one closed that a later format lets in. What the
// lists name is held to the API schema and to the blocks by
// `packages/api-contract/test/link-config.test.ts` and `packages/blocks/test/link-config.test.ts`.
import { describe, expect, it } from 'vitest';
import type { ResolvedConfig } from '../src/contract.ts';
import { linkConfig } from '../src/link-config.ts';

const id = (n: number) => `0190f520-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [TYPE, TITLE, STATE, OPTION, PAGE, ROOT, CHILD] = [1, 2, 3, 4, 5, 6, 7].map(id);
const en = (text: string) => ({ en: text });
const SECRET = 'not for a link';
const more = { note: SECRET };

const no = { allow: false };
const field = (fieldId: string, key: string, type: string, rest = {}) => ({
  ...{ id: fieldId, key, typeId: TYPE, type, name: en(key), order: 1, readonly: true },
  ...rest,
});
const setTab = { do: 'setVariable', name: 'tab', value: { value: 'one' } };
const told = {
  recordTypes: [
    {
      ...{ id: TYPE, key: 'x_type', name: en('Type'), pluralName: en('Types'), storage: 'json' },
      fields: [
        field(TITLE, 'x_title', 'text', { showWhen: { formula: `x_state = "${OPTION}"` } }),
        field(STATE, 'x_state', 'choice', { options: [{ id: OPTION, label: en('Open') }] }),
      ],
      access: { read: { allow: true, opaque: true }, create: no, update: no, delete: no },
    },
  ],
  pages: [
    {
      id: PAGE,
      key: 'x_page',
      title: en('Page'),
      params: [{ name: 'record', type: 'id', required: true }],
      vars: [{ name: 'tab', type: 'text', initial: 'one' }],
      root: {
        ...{ id: ROOT, type: 'text', v: 1, settings: { text: en('Root') } },
        children: [
          {
            ...{ id: CHILD, type: 'button', v: 1, settings: { label: en('Show') } },
            on: { click: setTab },
          },
        ],
      },
    },
  ],
  navigation: [],
  roles: [],
  heldRoleIds: [],
  grants: {
    customize: false,
    manageMembers: false,
    'config.edit.pages': false,
    'config.edit.data': false,
    'config.edit.workflows': false,
    'config.edit.roles': false,
    'config.publish': false,
  },
};

const ask = (config: unknown) => {
  const given = config as ResolvedConfig;
  const root = given.pages[0]?.root;
  if (!root) throw new Error('no page');
  return linkConfig(given, PAGE, root, () => false);
};

describe('the lists of a public link', () => {
  it('the premise: a configuration of listed parts only comes out as it went in', () => {
    expect(ask(told)).toStrictEqual(told);
  });

  it('a member no list names goes alone, wherever it stands', () => {
    // Language maps, expressions and operands are one part each: only a language is added to them.
    const whole = new Set<unknown>();
    const mark = (value: unknown, name?: string): void => {
      if (value === null || typeof value !== 'object') return;
      const isWhole = ['name', 'pluralName', 'label', 'title', 'text', 'value'].includes(
        name ?? '',
      );
      if (isWhole) whole.add(value);
      else for (const [member, x] of Object.entries(value)) mark(x, member);
    };
    mark(told);
    const grown = (value: unknown): unknown => {
      if (Array.isArray(value)) return value.map(grown);
      if (value === null || typeof value !== 'object' || whole.has(value)) return value;
      const members = Object.entries(value).map(([name, x]) => [name, grown(x)]);
      return { ...Object.fromEntries(members), ...more };
    };
    const given = grown(told);
    // The premise: the member stands in every object the lists judge, a show-when condition included.
    expect(JSON.stringify(given).split(SECRET).length).toBeGreaterThan(15);
    expect(ask(given)).toStrictEqual(told);
    expect(JSON.stringify(ask(given))).not.toContain(SECRET);
  });

  it('a member a show-when condition gains later is not told', () => {
    const [type] = told.recordTypes;
    const [title, state] = type?.fields ?? [];
    const showWhen = { formula: `x_state = "${OPTION}"`, otherwise: SECRET };
    const given = { ...told, recordTypes: [{ ...type, fields: [{ ...title, showWhen }, state] }] };
    expect(ask(given)?.recordTypes[0]?.fields[0]?.showWhen).toStrictEqual({
      formula: showWhen.formula,
    });
  });
});
