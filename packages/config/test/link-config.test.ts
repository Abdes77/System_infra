// The lists of `packages/config/src/link-config.ts` (permissions.md §5.9, "The configuration") as
// `linkConfig` applies them: a member no list names takes along what holds it, wherever it stands, for
// it may be what narrows it (a condition, a feature). The stored format refuses such members today;
// this is what keeps one closed that a later format lets in. What the
// lists name is held to the API schema and to the blocks by
// `packages/api-contract/test/link-config.test.ts` and `packages/blocks/test/link-config.test.ts`.
import { describe, expect, it } from 'vitest';
import type { ResolvedConfig } from '../src/contract.ts';
import { linkConfig } from '../src/link-config.ts';

const id = (n: number) => `0190f520-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [TYPE, TITLE, STATE, OPTION, PAGE, ROOT, CHILD, LAST] = [1, 2, 3, 4, 5, 6, 7, 8].map(id);
const en = (text: string) => ({ en: text });
const SECRET = 'not for a link';
const more = { note: SECRET };

const no = { allow: false };
const field = (fieldId: string, key: string, type: string, rest = {}) => ({
  ...{ id: fieldId, key, typeId: TYPE, type, name: en(key), order: 1, readonly: true },
  ...rest,
});
const say = (blockId: string | undefined, text: string, rest = {}) => ({
  ...{ id: blockId, type: 'text', v: 1, settings: { text: en(text) } },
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
          say(LAST, 'Last'),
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

/** What a link is told of `config`; `written`: its page as stored, where the resolution took of it. */
const ask = (config: unknown, written?: unknown) => {
  const given = config as ResolvedConfig;
  const stored = ((written ?? config) as ResolvedConfig).pages[0];
  if (!stored) throw new Error('no page');
  const conditional = new Set([TITLE as string]);
  const namesMember = (_field: unknown, formula: string) => formula.includes('owner');
  return linkConfig(given, PAGE, { stored, features: ['core'], conditional, namesMember });
};
/** `told` with an unknown member in the object at `path`, which must be there. */
function grownAt(path: string): unknown {
  const given = structuredClone(told) as unknown;
  const steps = path === '' ? [] : path.split('.');
  const at = steps.reduce((x, step) => (x as Record<string, unknown>)[step], given);
  Object.assign(at as object, more);
  return given;
}
const [page] = told.pages;
/** `told` with these blocks under the root of its page, and these variables. */
const paged = (children: unknown[], vars: unknown[] = []) => ({
  ...told,
  pages: [{ ...page, vars, root: { ...page?.root, children } }],
});

describe('the lists of a public link', () => {
  it('the premise: a configuration of listed parts only comes out as it went in', () => {
    expect(ask(told)).toStrictEqual(told);
  });

  const noType = { ...told, recordTypes: [] };
  const noButton = paged([say(LAST, 'Last')], page?.vars);
  const node = 'pages.0.root';
  it.each([
    // Only the parts of a configuration that something on the page names could narrow it, and what
    // names a part the link is not told of goes itself.
    ['the configuration', '', told],
    ['the page', 'pages.0', null],
    ['a parameter', 'pages.0.params.0', null],
    ['a variable', 'pages.0.vars.0', null],
    ['the root', node, null],
    ['the settings of the root', `${node}.settings`, null],
    ['a block', `${node}.children.0`, noButton],
    ['the settings of a block', `${node}.children.0.settings`, noButton],
    // The action goes, and with it the button, which does nothing without one.
    ['an action', `${node}.children.0.on.click`, noButton],
    ['a record type', 'recordTypes.0', noType],
    ['its access', 'recordTypes.0.access', noType],
    ['a rule of its access', 'recordTypes.0.access.read', noType],
    ['a field', 'recordTypes.0.fields.0', noType],
    ['a show-when condition', 'recordTypes.0.fields.0.showWhen', noType],
    ['an option', 'recordTypes.0.fields.1.options.0', noType],
  ])('a member no list names in %s takes along what holds it', (_what, path, left) => {
    expect(ask(grownAt(path))).toStrictEqual(left);
  });

  it('a part in another form than its list knows takes along what holds it', () => {
    const [type] = told.recordTypes;
    expect(
      ask({ ...told, recordTypes: [{ ...type, access: { ...type?.access, update: SECRET } }] }),
    ).toStrictEqual(noType);
    expect(ask({ ...told, pages: [{ ...page, vars: SECRET }] })).toBeNull();
  });

  it('a form does not show a field whose show-when condition the link is not told', () => {
    const settings = { typeId: TYPE, recordId: { var: 'page.record' } };
    const form = (n: number, ...sections: (string | undefined)[][]) => ({
      ...{ id: id(n), type: 'form', v: 1 },
      settings: { ...settings, sections: sections.map((fields) => ({ fields })) },
    });
    // A detail shows a field whatever its condition says.
    const detail = { ...form(33, [TITLE]), type: 'detail' };
    const blocks = [
      form(30, [TITLE, STATE]),
      form(31, [TITLE], [STATE]),
      form(32, [TITLE]),
      detail,
    ];
    const children = (config: unknown) => ask(config)?.pages[0]?.root.children;
    const given = paged(blocks);
    // The premise: with its condition told, the forms show the field.
    expect(children(given)).toStrictEqual(blocks);
    const [type] = told.recordTypes;
    const [title, state] = type?.fields ?? [];
    const { showWhen: _taken, ...bare } = title as { showWhen?: unknown };
    for (const its of [
      { ...title, showWhen: { formula: 'TEXT(owner) = x_state' } },
      { ...title, showWhen: { formula: `x_state = "${id(99)}"` } },
      // Taken out before, by the portal resolution.
      bare,
    ]) {
      const recordTypes = [{ ...type, fields: [its, state] }];
      const left = [form(30, [STATE]), form(31, [STATE]), detail];
      expect(children({ ...given, recordTypes })).toStrictEqual(left);
    }
  });

  it('what reads a variable goes when a link is not told its first value', () => {
    // An empty variable makes `ne` and `not` true (records.md §4.5): more would be shown.
    const not = (name: string) => ({
      v: 1,
      root: { op: 'ne', left: { var: `vars.${name}` }, right: { value: 'x' } },
    });
    const vars = [
      { name: 'who', type: 'id', initial: 'x' },
      { name: 'whom', type: 'text', initial: id(99) },
      { name: 'picked', type: 'id' },
      { name: 'open', type: 'text', initial: 'x' },
    ];
    const reads = (n: number, name: string) => say(id(n), name, { visibleWhen: not(name) });
    const sets = {
      ...{ id: id(20), type: 'button', v: 1, settings: { label: en('Set') } },
      on: { click: { ...setTab, name: 'open', value: { var: 'vars.who' } } },
    };
    const stay = [reads(12, 'picked'), reads(13, 'open')];
    const given = paged([reads(10, 'who'), reads(11, 'whom'), sets, ...stay], vars);
    const shown = ask(given)?.pages[0];
    expect(shown?.root.children).toStrictEqual(stay);
    expect(shown?.vars).toStrictEqual([
      { name: 'who', type: 'id' },
      { name: 'whom', type: 'text' },
      { name: 'picked', type: 'id' },
      { name: 'open', type: 'text', initial: 'x' },
    ]);
  });

  it('what reads a variable goes when the portal resolution took the variable out', () => {
    // A first value that names a hidden field takes its variable out of the resolved page
    // (`pageHead`); the block that reads it stays there, and would read it as empty.
    const empty = (name: string) => ({ v: 1, root: { op: 'empty', arg: { var: `vars.${name}` } } });
    const reads = (n: number, name: string) => say(id(n), name, { visibleWhen: empty(name) });
    const [gone, bare, kept] = [
      { name: 'gone', type: 'text', initial: id(98) },
      { name: 'bare', type: 'text' },
      { name: 'kept', type: 'text', initial: 'x' },
    ];
    const blocks = [reads(10, 'gone'), reads(11, 'bare'), reads(12, 'kept')];
    const resolved = paged(blocks, [bare, kept]);
    // The premise: of a page stored with these variables alone, every block stays.
    expect(ask(resolved)?.pages[0]?.root.children).toStrictEqual(blocks);
    const shown = ask(resolved, paged(blocks, [gone, bare, kept]))?.pages[0];
    expect(shown?.root.children).toStrictEqual(blocks.slice(1));
    expect(shown?.vars).toStrictEqual([bare, kept]);
  });

  it('tabs stored with one id twice go, also when the portal resolution took one of the two out', () => {
    // The tab that went named a feature; the one that is left would show the blocks of both.
    const tab = (label: string, more = {}) => ({ id: 'two', label: en(label), ...more });
    const tabs = (...list: unknown[]) => ({
      ...{ id: id(40), type: 'tabs', v: 1, settings: { variable: 'tab', tabs: list } },
      slots: { two: [say(id(41), 'Of a feature that is off')] },
    });
    const resolved = paged([tabs(tab('Open')), say(LAST, 'Last')], page?.vars);
    // The premise: stored with that one tab, the block stays with its slot.
    expect(ask(resolved)).toStrictEqual(resolved);
    const written = paged([tabs(tab('Gated', { feature: 'x.off' }), tab('Open'))], page?.vars);
    expect(ask(resolved, written)).toStrictEqual(paged([say(LAST, 'Last')], page?.vars));
  });
});
