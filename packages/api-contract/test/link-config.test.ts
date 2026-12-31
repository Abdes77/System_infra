// What a public link's configuration may hold (`packages/config/src/link-config.ts`; permissions.md
// §5.9) against what an answer of `portal.config` can carry. The lists name every part, as kept or as
// left out; one that joins the schema and not them fails here by its name.
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  LINK_ACTIONS,
  LINK_CONFIG,
  LINK_FIELD,
  LINK_INITIAL,
  LINK_NODE,
  LINK_PAGE,
  LINK_PARAM,
  LINK_TYPE,
  LINK_VARIABLE,
} from '../../config/src/link-config.ts';
import {
  actionKindSchema,
  actionSchema,
  paramTypeSchema,
  resolvedConfigSchema,
} from '../src/schemas/config.ts';

/** The schema inside an optional, a lazy one or a list. */
function inner(schema: unknown): unknown {
  if (schema instanceof z.ZodOptional) return inner(schema.unwrap());
  if (schema instanceof z.ZodLazy) return inner(schema.unwrap());
  if (schema instanceof z.ZodArray) return inner(schema.element);
  return schema;
}
/** The schemas of the members of an object, or of every form of a union of objects. */
function membersOf(schema: unknown): Record<string, unknown> {
  const at = inner(schema);
  if (at instanceof z.ZodObject) return at.shape;
  if (at instanceof z.ZodUnion) {
    return Object.assign({}, ...at.options.map((form: unknown) => membersOf(form)));
  }
  throw new Error('no object, nor a union of objects');
}
const member = (schema: unknown, ...path: string[]): unknown =>
  path.reduce((at, name) => {
    const members = membersOf(at);
    if (!(name in members)) throw new Error(`no member "${name}"`);
    return members[name];
  }, schema);

const page = member(resolvedConfigSchema, 'pages');
const type = member(resolvedConfigSchema, 'recordTypes');
const field = member(type, 'fields');
const access = member(type, 'access');

type List = Readonly<Record<string, unknown>>;
const PARTS: [string, List, unknown][] = [
  ['the configuration', LINK_CONFIG, resolvedConfigSchema],
  ['a page', LINK_PAGE, page],
  ['a parameter', LINK_PARAM, member(page, 'params')],
  ['a variable', LINK_VARIABLE, member(page, 'vars')],
  ['a block node', LINK_NODE, member(page, 'root')],
  ['a record type', LINK_TYPE, type],
  ['the access of a record type', LINK_TYPE.access, access],
  ...Object.entries(LINK_TYPE.access).map(([action, list]): [string, List, unknown] => [
    `the access "${action}"`,
    list,
    member(access, action),
  ]),
  ['a field', LINK_FIELD, field],
  ['an option', LINK_FIELD.options, member(field, 'options')],
  ['an automatic number', LINK_FIELD.autoNumber, member(field, 'autoNumber')],
  ['a computed value', LINK_FIELD.computed, member(field, 'computed')],
  ['a show-when condition', LINK_FIELD.showWhen, member(field, 'showWhen')],
];
const same = (what: string, list: List, names: readonly string[]) =>
  expect(
    {
      notInTheList: names.filter((name) => !Object.hasOwn(list, name)),
      onlyInTheList: Object.keys(list).filter((name) => !names.includes(name)),
    },
    `${what}: say in packages/config/src/link-config.ts whether a public link is told of each part`,
  ).toEqual({ notInTheList: [], onlyInTheList: [] });

describe('the configuration of a public link', () => {
  it('every part of a configuration is named in the list of a link', () => {
    for (const [what, list, schema] of PARTS) same(what, list, Object.keys(membersOf(schema)));
    same('the types of a variable', LINK_INITIAL, paramTypeSchema.options);
    same('the actions', LINK_ACTIONS, actionKindSchema.options);
    const setVariable = actionSchema.options.find((form) => form.shape.do.value === 'setVariable');
    same('the action setVariable', LINK_ACTIONS.setVariable, Object.keys(membersOf(setVariable)));
  });

  it('an operation is left out of a link; any other answer keeps every member of it', () => {
    expect(LINK_ACTIONS.runOperation).toBe('left out');
    const action = {
      do: 'runOperation',
      operation: 'members.invite',
      args: { email: { value: 'x' } },
      ask: ['roleIds'],
      // biome-ignore lint/suspicious/noThenProperty: `then` is the member of the format that names what follows an operation (part-60 4.4)
      then: { do: 'openDrawer', pageId: 'p', params: { id: { field: 'id' } } },
    };
    expect(actionSchema.parse(action)).toEqual(action);
    const then = { do: 'runWorkflow', workflowId: 'w' };
    expect(actionSchema.safeParse({ ...action, then }).success).toBe(false);
  });

  it('a part the list does not know fails by its name', () => {
    const more = (inner(field) as z.ZodObject).extend({ helpText: z.string().optional() });
    expect(() => same('a field', LINK_FIELD, Object.keys(membersOf(more)))).toThrow(/helpText/);
    // A part that is kept as an object has its members named too, so that it cannot grow unseen.
    const condition = (inner(member(field, 'showWhen')) as z.ZodObject).extend({
      note: z.string(),
    });
    expect(() =>
      same('a show-when condition', LINK_FIELD.showWhen, Object.keys(membersOf(condition))),
    ).toThrow(/note/);
  });
});
