import { describe, expect, it } from 'vitest';
import { checkPack, type IndustryPack, type ModuleRef, type PackIssue } from '../src/index.ts';
import { sampleModules, samplePack } from '../src/testing.ts';

const [UNIT, WORK] = sampleModules() as [ModuleRef, ModuleRef];
const ROLE = 'roleSets[0].roles[0]';
const ON = 'fields[3].on';

const withRole = (role: string): IndustryPack => {
  const pack = samplePack();
  return { ...pack, roleSets: pack.roleSets.map((set) => ({ ...set, roles: [role] })) };
};
const withOn = (on: string): IndustryPack => {
  const pack = samplePack();
  return { ...pack, fields: pack.fields.map((f, i) => (i === 3 ? { ...f, on } : f)) };
};
const said = (pack: unknown, ...modules: readonly ModuleRef[]): PackIssue[] =>
  checkPack(pack, undefined, { modules });

describe('a pack with the modules it is given', () => {
  it('refs: the sample fits its modules, in any order', () => {
    expect(said(samplePack(), UNIT, WORK)).toEqual([]);
    expect(said(samplePack(), WORK, UNIT)).toEqual([]);
  });

  it('refs: unknown_role at the role', () => {
    expect(said(withRole('unit.boss'), UNIT, WORK)).toEqual([{ path: ROLE, code: 'unknown_role' }]);
    expect(said(withRole('unit.constructor'), UNIT)).toEqual([
      { path: ROLE, code: 'unknown_role' },
    ]);
  });

  it('refs: a role of a module that is not given is not judged', () => {
    expect(said(withRole('sales.boss'), UNIT, WORK)).toEqual([]);
    expect(said(withRole('crm.boss'), UNIT, WORK)).toEqual([]);
  });

  it('refs: unknown_type at on when every module of the pack is given', () => {
    expect(said(withOn('parcel'), UNIT, WORK)).toEqual([{ path: ON, code: 'unknown_type' }]);
    expect(said(withOn('constructor'), UNIT, WORK)).toEqual([{ path: ON, code: 'unknown_type' }]);
    // The id of a type is not its key.
    const id = Object.keys(WORK.types)[0] as string;
    expect(said(withOn(id), UNIT, WORK).map((issue) => issue.code)).toEqual(['format']);
  });

  it('refs: with a module missing no type is unknown, and one without fields is still refused', () => {
    expect(said(withOn('parcel'), UNIT)).toEqual([]);
    const closed = { ...UNIT, types: { a: 'parcel' }, extensible: {} };
    expect(said(withOn('parcel'), closed)).toEqual([{ path: ON, code: 'not_extensible' }]);
    expect(said(samplePack())).toEqual([]);
  });

  it('refs: a list of modules that cannot be read makes no type unknown', () => {
    const broken = { ...withOn('parcel'), modules: ['unit', 7] };
    expect(said(broken, UNIT, WORK)).toEqual([{ path: 'modules[1]', code: 'format' }]);
  });

  it('refs: not_extensible by the first given module that has the type', () => {
    const closed = { ...WORK, extensible: {} };
    expect(said(samplePack(), UNIT, closed, WORK)).toEqual([{ path: ON, code: 'not_extensible' }]);
    expect(said(samplePack(), UNIT, WORK, closed)).toEqual([]);
    const inherited = { ...WORK, types: { a: 'constructor' }, extensible: {} };
    expect(said(withOn('constructor'), UNIT, inherited)).toEqual([
      { path: ON, code: 'not_extensible' },
    ]);
  });

  it('refs: the base has the key crm, and its types and roles count like the others', () => {
    const base = {
      key: 'crm',
      types: { a: 'person' },
      extensible: { person: { class: null } },
      roles: ['sales'],
    };
    expect(said(withRole('crm.sales'), UNIT, WORK, base)).toEqual([]);
    expect(said(withRole('crm.boss'), UNIT, WORK, base)).toEqual([
      { path: ROLE, code: 'unknown_role' },
    ]);
    expect(said(withOn('person'), UNIT, WORK, base)).toEqual([]);
  });

  it('refs: without them nothing is said about roles and types', () => {
    expect(checkPack(withRole('unit.boss'))).toEqual([]);
    expect(checkPack(withOn('parcel'), undefined, undefined)).toEqual([]);
  });

  const REFUSED: readonly (readonly [string, unknown])[] = [
    ['null', null],
    ['modules that are no list', { modules: {} }],
    ['no modules', {}],
    ['a list', [UNIT]],
    ['a module that is null', { modules: [UNIT, null] }],
    [
      'a module without a key',
      { modules: [{ ...UNIT, key: undefined }].map(({ key: _key, ...m }) => m) },
    ],
    ['types that hold a number', { modules: [{ ...UNIT, types: { a: 1 } }] }],
    ['extensible without class', { modules: [{ ...UNIT, extensible: { unit: {} } }] }],
    ['a class that is a number', { modules: [{ ...UNIT, extensible: { unit: { class: 1 } } }] }],
    ['roles that hold null', { modules: [{ ...UNIT, roles: [null] }] }],
  ];
  for (const [title, refs] of REFUSED) {
    it(`refs: ${title} is format at @refs, and nothing about roles and types is said`, () => {
      const pack = { ...withRole('unit.boss'), format: 2 };
      expect(checkPack(pack, undefined, refs as never)).toEqual([
        { path: '@refs', code: 'format' },
        { path: 'format', code: 'format' },
      ]);
    });
  }

  it('refs: further members of a module are passed over', () => {
    const more = { ...UNIT, name: 'x', extensible: { unit: { class: 'class', more: 1 } } };
    expect(checkPack(samplePack(), undefined, { modules: [more, WORK], at: 1 } as never)).toEqual(
      [],
    );
  });
});
