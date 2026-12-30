// @vitest-environment node
// The parts of a module and the lists of modules (design part 60, 4.1; autobuild/SPEC.md Q60.7).
import { describe, expect, it } from 'vitest';
import { STAFF_MODULE_PARTS } from '../../api-contract-admin/src/modules/index.ts';
import {
  defineModuleList,
  defineModuleParts,
  defineView,
  MODULE_PARTS,
  ModulePartError,
} from '../src/index.ts';
import { allMembers, readAgain, removeMember, seats } from './fixtures.ts';

const none = { views: [], operations: [] };

function refusal(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(ModulePartError);
    return (error as Error).message;
  }
  throw new Error('nothing was refused');
}

describe('defineModuleParts', () => {
  it('keeps the parts in their order, frozen', () => {
    const views = [seats, allMembers];
    const members = defineModuleParts('members', { views, operations: [removeMember, readAgain] });
    expect(members.module).toBe('members');
    expect(members.views).toEqual([seats, allMembers]);
    expect(members.operations).toEqual([removeMember, readAgain]);
    views.pop();
    expect(members.views).toHaveLength(2);
    for (const part of [members, members.views, members.operations]) {
      expect(Object.isFrozen(part)).toBe(true);
    }
  });

  it('refuses a part of another module', () => {
    expect(refusal(() => defineModuleParts('roles', { ...none, views: [seats] }))).toBe(
      'members.seats is not a part of module roles.',
    );
    expect(refusal(() => defineModuleParts('roles', { ...none, operations: [readAgain] }))).toBe(
      'members.readAgain is not a part of module roles.',
    );
  });

  it('refuses a name twice, also a view and an operation of one name', () => {
    expect(refusal(() => defineModuleParts('members', { ...none, views: [seats, seats] }))).toBe(
      'members.seats is declared twice.',
    );
    const remove = defineView({
      module: 'members',
      name: 'remove',
      kind: 'one',
      labelKey: 'members:views.remove',
      columns: { used: { type: 'number', labelKey: 'members:columns.used' } },
      title: 'used',
    });
    expect(
      refusal(() => defineModuleParts('members', { views: [remove], operations: [removeMember] })),
    ).toBe('members.remove is declared twice.');
  });

  it('refuses a module name outside the pattern, also without parts', () => {
    for (const bad of ['Members', 'a.b', '', undefined]) {
      expect(refusal(() => defineModuleParts(bad as string, none))).toBe(
        `"${bad}.any" is not the name of a part (<module>.<name>).`,
      );
    }
  });
});

describe('lists of modules', () => {
  it('refuses a module twice', () => {
    const [a, b] = [defineModuleParts('a', none), defineModuleParts('b', none)];
    expect(defineModuleList([b, a])).toEqual([b, a]);
    expect(refusal(() => defineModuleList([a, b, defineModuleParts('a', none)]))).toBe(
      'The module a is listed twice.',
    );
  });

  it('those of the tenant and of the staff app are lists of parts, frozen', () => {
    for (const list of [MODULE_PARTS, STAFF_MODULE_PARTS]) {
      expect(Array.isArray(list)).toBe(true);
      expect(Object.isFrozen(list)).toBe(true);
    }
  });
});
