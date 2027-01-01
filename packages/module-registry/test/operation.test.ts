// @vitest-environment node
// Operations (design part 60, 4.1; autobuild/SPEC.md Q60.7): what a good one becomes, its input,
// every refusal.
import { f, MODULE_PATTERN } from '@erp/settings-registry';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { KEY_PATTERN } from '../../config/src/contract.ts';
import {
  defineOperation,
  type ModuleOperationSpec,
  ModulePartError,
  type PartValues,
} from '../src/index.ts';
import { readAgain, removeMember } from './fixtures.ts';

const arg = (field: unknown, more: object = {}) => ({ field, labelKey: 'demo:args.a', ...more });
const good = {
  module: 'demo',
  name: 'send',
  procedure: 'demo.send',
  labelKey: 'demo:operations.send',
  args: { id: { field: f.text(), labelKey: 'demo:args.id' } },
  refresh: [],
  doneKey: 'demo:done.sent',
};
const confirm = { titleKey: 'demo:confirm.title', textKey: 'demo:confirm.text' };
/** Declares `good` with some members replaced by ones the types would not let through. */
const declare =
  (change: object): (() => ModuleOperationSpec) =>
  () =>
    defineOperation({ ...good, ...change } as never);

describe('a good operation', () => {
  it('keeps every member and gets its full name from code', () => {
    const { toInput, args, ...rest } = removeMember;
    expect(rest).toEqual({
      module: 'members',
      name: 'remove',
      fullName: 'members.remove',
      procedure: 'members.remove',
      labelKey: 'members:operations.remove',
      helpKey: 'members:operations.remove_help',
      row: { idArg: 'userId', version: true },
      batchArg: 'ids',
      commandId: true,
      confirm: {
        titleKey: 'members:confirm.title',
        textKey: 'members:confirm.text',
        tone: 'danger',
        typed: true,
        preview: 'members.seats',
      },
      refresh: ['members.all', 'records:contact', 'records:x_job'],
      doneKey: 'members:done.removed',
      errors: { last_admin: 'members:errors.last_admin' },
      result: 'redirect',
      redirectHosts: ['checkout.stripe.com', 'xn--bcher-kva.example'],
      retired: true,
    });
    expect(Object.keys(args)).toEqual(['userId', 'ids', 'reason']);
    expect(args.ids.helpKey).toBe('members:args.users_help');
    expect(toInput).toBeTypeOf('function');
    expect(readAgain).toMatchObject({ quiet: true, result: 'row', ownInput: true });
  });

  it.each(['person', 'role', 'invitation'])(
    'an arg may say that its id is that of a %s',
    (names) => {
      for (const field of [f.text(), f.nullable(f.list(f.text()), 'demo:none')]) {
        expect(declare({ args: { id: arg(field, { names }) } })().args.id).toMatchObject({ names });
      }
    },
  );

  it('leaves out what was not declared', () => {
    expect(Object.keys(declare({})()).sort()).toEqual(
      [...Object.keys(good), 'fullName', 'toInput'].sort(),
    );
  });

  it('may ask to type its label: typed without row', () => {
    const joins = declare({ args: {}, confirm: { ...confirm, typed: true } })();
    expect(joins.confirm?.typed).toBe(true);
    expect(joins.row).toBeUndefined();
  });

  it('batchArg takes an optional list and a multiple choice too', () => {
    const options = [{ value: 'a', labelKey: 'demo:a' }];
    for (const field of [
      f.nullable(f.list(f.text()), 'demo:none'),
      f.choice(options, { multiple: true }),
    ]) {
      expect(declare({ args: { ids: arg(field) }, batchArg: 'ids' })().batchArg).toBe('ids');
    }
    const one = { args: { id: arg(f.choice(options)) }, row: { idArg: 'id' } };
    expect(declare(one)().row).toEqual({ idArg: 'id' });
  });

  it.each(['none', 'secret', 'file', 'row'])('result %s needs no host', (result) => {
    expect(declare({ result })().result).toBe(result);
  });

  it('is frozen, and a later change of what was given does not reach it', () => {
    for (const part of [
      removeMember,
      removeMember.args,
      removeMember.args.userId,
      removeMember.row,
      removeMember.confirm,
      removeMember.refresh,
      removeMember.errors,
      removeMember.redirectHosts,
    ]) {
      expect(Object.isFrozen(part)).toBe(true);
    }
    const redirectHosts = ['a.example'];
    const goes = declare({ result: 'redirect', redirectHosts })();
    redirectHosts.push('b.example');
    expect(goes.redirectHosts).toEqual(['a.example']);
  });

  it('the key of a record type has the shape of a module name', () => {
    expect(String(MODULE_PATTERN)).toBe(String(KEY_PATTERN));
  });
});

describe('toInput', () => {
  const context = { version: 3, commandId: 'c1' };
  const args = { id: 'a' };

  it('gives the args as they are', () => {
    expect(declare({})().toInput(args, context)).toEqual({ id: 'a' });
    expect(declare({ row: { idArg: 'id' } })().toInput(args, context)).toEqual({ id: 'a' });
  });

  it('adds version and commandId where they are declared', () => {
    const row = { idArg: 'id', version: true };
    expect(declare({ row })().toInput(args, context)).toEqual({ id: 'a', version: 3 });
    expect(declare({ commandId: true })().toInput(args, context)).toEqual({
      id: 'a',
      commandId: 'c1',
    });
    expect(declare({ row, commandId: true })().toInput(args, context)).toEqual({
      id: 'a',
      ...context,
    });
    expect(args).toEqual({ id: 'a' });
  });

  it('is the own one where it is declared', () => {
    expect(readAgain.toInput({ page: 1 }, context)).toEqual({ page: 2, key: 'c1' });
    const own = { toInput: () => 'mine', commandId: true, args: { commandId: arg(f.text()) } };
    expect(declare(own)().toInput({ commandId: 'x' }, context)).toBe('mine');
  });
});

describe('types', () => {
  it('infers the args', () => {
    type Values = PartValues<typeof removeMember.args>;
    expectTypeOf<Values['userId']>().toEqualTypeOf<string>();
    expectTypeOf<Values['ids']>().toEqualTypeOf<string[]>();
    expectTypeOf<Values['reason']>().toEqualTypeOf<string | null>();
    expectTypeOf(readAgain.toInput).parameter(0).toEqualTypeOf<{ readonly page: number }>();
    expectTypeOf(removeMember).toExtend<ModuleOperationSpec>();
    expect(() =>
      // @ts-expect-error the arg of a row is one of the args
      defineOperation({ ...good, row: { idArg: 'ids' } }),
    ).toThrow(ModulePartError);
    expect(() =>
      // @ts-expect-error so is the arg that takes many
      defineOperation({ ...good, batchArg: 'ids' }),
    ).toThrow(ModulePartError);
  });
});

const label = 'must be a catalog key (namespace:dotted.path).';
const host = 'is not a plain lower-case host name.';
const goesTo = (...redirectHosts: unknown[]) => ({ result: 'redirect', redirectHosts });
const refused: [string, object, string][] = [
  ['a module outside the pattern', { module: 'demo.x' }, '"demo.x.send" is not the name of a part'],
  ['a name outside the pattern', { name: 'Send' }, '"demo.Send" is not the name of a part'],
  ['an empty procedure', { procedure: '' }, 'demo.send: procedure is empty.'],
  ['a blank procedure', { procedure: ' ' }, 'demo.send: procedure is empty.'],
  ['no procedure', { procedure: undefined }, 'demo.send: procedure is empty.'],
  ['no label', { labelKey: undefined }, `demo.send: labelKey ${label}`],
  ['a help text', { helpKey: 'Sends it' }, `demo.send: helpKey ${label}`],
  ['no done text', { doneKey: undefined }, `demo.send: doneKey ${label}`],
  ['a done text that is no key', { doneKey: 'Sent' }, `demo.send: doneKey ${label}`],
  [
    'an error text that is no key',
    { errors: { late: 'Too late' } },
    `demo.send: the text of error "late" ${label}`,
  ],
  ['commandId that is not true', { commandId: 'x' }, 'demo.send: commandId must be true.'],
  ['quiet that is not true', { quiet: false }, 'demo.send: quiet must be true.'],
  ['retired that is not true', { retired: 1 }, 'demo.send: retired must be true.'],
  [
    'an arg name outside the pattern',
    { args: { 'a.b': arg(f.text()) } },
    'demo.send: "a.b" cannot name a param or an arg.',
  ],
  [
    'a bare field as arg',
    { args: { a: f.text() } },
    'demo.send: the field of arg "a" must come from a builder of f.',
  ],
  [
    'an arg without a label',
    { args: { a: { field: f.text() } } },
    `demo.send: labelKey of arg "a" ${label}`,
  ],
  [
    'an arg with a help text',
    { args: { a: arg(f.text(), { helpKey: 'Help' }) } },
    `demo.send: helpKey of arg "a" ${label}`,
  ],
  [
    'an arg that names an unknown thing',
    { args: { a: arg(f.text(), { names: 'company' }) } },
    'demo.send: names of arg "a" must be "person" or "role" or "invitation".',
  ],
  [
    'a required arg after an optional one',
    { args: { a: arg(f.nullable(f.text(), 'demo:none')), b: arg(f.text()) } },
    'demo.send: the required arg "b" stands after the optional "a".',
  ],
  [
    'row on no arg',
    { row: { idArg: 'userId' } },
    'demo.send: idArg of row names "userId", which is not an arg.',
  ],
  [
    'row on a name every object has',
    { row: { idArg: 'toString' } },
    'demo.send: idArg of row names "toString", which is not an arg.',
  ],
  [
    'a version that is not true',
    { row: { idArg: 'id', version: 2 } },
    'demo.send: version of row must be true.',
  ],
  [
    'row on an arg that takes many',
    { args: { ids: arg(f.list(f.text())) }, row: { idArg: 'ids' } },
    'demo.send: idArg of row names "ids", which takes many ids and not one.',
  ],
  [
    'batchArg on an arg that takes one',
    { batchArg: 'id' },
    'demo.send: batchArg names "id", which does not take many ids.',
  ],
  [
    'a misspelt member of an arg',
    { args: { a: arg(f.text(), { helpkey: 'Help' }) } },
    'demo.send: arg "a" has the unknown member "helpkey".',
  ],
  ['no args', { args: undefined }, 'demo.send: args must be an object.'],
  ['no refresh', { refresh: undefined }, 'demo.send: refresh must be a list.'],
  ['refresh as one name', { refresh: 'demo.all' }, 'demo.send: refresh must be a list.'],
  ['a toInput that is no function', { toInput: true }, 'demo.send: toInput must be a function.'],
  ['batchArg on no arg', { batchArg: 'ids' }, 'demo.send: batchArg names "ids", which is not an'],
  [
    'quiet with confirm',
    { quiet: true, confirm },
    'demo.send: quiet and confirm exclude each other.',
  ],
  [
    'confirm without a title',
    { confirm: { textKey: 'demo:confirm.text' } },
    `demo.send: titleKey of confirm ${label}`,
  ],
  [
    'confirm without a text',
    { confirm: { titleKey: 'demo:confirm.title' } },
    `demo.send: textKey of confirm ${label}`,
  ],
  [
    'an unknown tone',
    { confirm: { ...confirm, tone: 'warn' } },
    'demo.send: tone of confirm must be "danger".',
  ],
  [
    'typed that is not true',
    { confirm: { ...confirm, typed: 'yes' } },
    'demo.send: typed of confirm must be true.',
  ],
  [
    'a preview that is no part name',
    { confirm: { ...confirm, preview: 'seats' } },
    'demo.send: preview of confirm names "seats", which is not a view.',
  ],
  [
    'a preview of records',
    { confirm: { ...confirm, preview: 'records:contact' } },
    'demo.send: preview of confirm names "records:contact", which is not a view.',
  ],
  [
    'refresh of no part name',
    { refresh: ['demo.all', 'all'] },
    'demo.send: refresh names "all", which is neither a view nor records:<type key>.',
  ],
  [
    'refresh of records without a type',
    { refresh: ['records:'] },
    'demo.send: refresh names "records:", which is neither a view nor records:<type key>.',
  ],
  [
    'refresh of a type key in capitals',
    { refresh: ['records:Contact'] },
    'demo.send: refresh names "records:Contact", which is neither',
  ],
  [
    'an unknown result',
    { result: 'page' },
    'demo.send: result must be "none" or "secret" or "redirect" or "file" or "row".',
  ],
  [
    'redirect without hosts',
    { result: 'redirect' },
    'demo.send: result "redirect" needs redirectHosts.',
  ],
  ['redirect with no host', goesTo(), 'demo.send: result "redirect" needs redirectHosts.'],
  [
    'hosts with another result',
    { result: 'row', redirectHosts: ['a.example'] },
    'demo.send: redirectHosts needs result "redirect".',
  ],
  [
    'hosts without a result',
    { redirectHosts: ['a.example'] },
    'demo.send: redirectHosts needs result "redirect".',
  ],
  ...[
    'A.example',
    'https://a.example',
    'a.example/',
    'a.example:443',
    '*.example.com',
    ' a.example',
    'a.example.',
    '',
    undefined,
  ].map((bad): [string, object, string] => [
    `the host "${bad}"`,
    goesTo('a.example', bad),
    `demo.send: "${bad}" ${host}`,
  ]),
  [
    'an arg the version would replace',
    { args: { version: arg(f.text()) }, row: { idArg: 'version', version: true } },
    'demo.send: the arg "version" would be replaced by the version the input gets.',
  ],
  [
    'an arg the command id would replace',
    { args: { commandId: arg(f.text()) }, commandId: true },
    'demo.send: the arg "commandId" would be replaced by the commandId the input gets.',
  ],
];

describe('an operation that is refused', () => {
  it('the example the cases change is good', () => {
    expect(declare({})).not.toThrow();
    expect(declare({ confirm })).not.toThrow();
    expect(declare(goesTo('a.example'))).not.toThrow();
  });

  it.each(refused)('%s', (_what, change, message) => {
    expect(declare(change)).toThrow(ModulePartError);
    expect(declare(change)).toThrow(message);
  });
});
