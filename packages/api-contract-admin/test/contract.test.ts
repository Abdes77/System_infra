// The staff contract: its groups, `contractToJson`, and the rule that every procedure names
// `admin.core` and one permission of the seeded roles.
import { oc } from '@orpc/contract';
import { describe, expect, it } from 'vitest';
import {
  adminContract,
  contractToJson,
  permissionProblems,
  procedurePaths,
  ROLE_VOCABULARY,
  STAFF_PERMISSIONS,
  STAFF_ROLES,
} from '../src/index.ts';

describe('staff contract', () => {
  it('has the groups staff, staffRoles, staffUsers, tenants, templates, upgrades, tenantConfig, overrides, support, audit and usage', () => {
    expect(Object.keys(adminContract).sort()).toEqual(
      [
        'audit',
        'overrides',
        'staff',
        'staffRoles',
        'staffUsers',
        'support',
        'templates',
        'tenantConfig',
        'tenants',
        'upgrades',
        'usage',
      ].sort(),
    );
    expect(procedurePaths(adminContract)).toContain('staff.me');
    expect(procedurePaths(adminContract)).toEqual(
      expect.arrayContaining(['staffRoles.list', 'staffRoles.save', 'staffRoles.remove']),
    );
    expect(procedurePaths(adminContract)).toEqual(
      expect.arrayContaining([
        'staffUsers.list',
        'staffUsers.add',
        'staffUsers.setRole',
        'staffUsers.setDisabled',
      ]),
    );
  });

  it('contractToJson describes every procedure with its meta, and is stable', () => {
    const json = contractToJson(adminContract);
    expect(json.format).toBe(1);
    expect(json.procedures.length).toBe(procedurePaths(adminContract).length);
    for (const p of json.procedures) {
      expect(p.meta).toEqual({ feature: 'admin.core', permission: expect.any(String) });
    }
    expect(JSON.stringify(contractToJson(adminContract))).toBe(JSON.stringify(json));
  });

  it('the staffUsers procedures all need staff.manage', () => {
    const json = contractToJson(adminContract);
    const users = json.procedures.filter((p) => p.path.startsWith('staffUsers.'));
    expect(users.map((p) => p.path).sort()).toEqual([
      'staffUsers.add',
      'staffUsers.list',
      'staffUsers.setDisabled',
      'staffUsers.setRole',
    ]);
    for (const p of users) expect(p.meta, p.path).toMatchObject({ permission: 'staff.manage' });
  });

  it('every procedure names admin.core and a permission of the seeded roles', () => {
    expect(permissionProblems(adminContract)).toEqual([]);
  });

  it('fails on a procedure without a permission', () => {
    const broken = {
      ...adminContract,
      extra: { run: oc.$meta({ feature: 'admin.core' }) },
    };
    expect(permissionProblems(broken)).toEqual(['extra.run: names no permission']);
  });

  it("fails on a permission no seeded role holds and on a feature other than 'admin.core'", () => {
    const broken = {
      a: oc.$meta({ feature: 'admin.core', permission: 'nothing.write' }),
      b: oc.$meta({ feature: 'core', permission: 'tenants.read' }),
    };
    expect(permissionProblems(broken)).toEqual([
      'a: permission nothing.write is held by no seeded role',
      'b: the feature is not admin.core',
    ]);
  });
});

describe('staff roles', () => {
  it('owner holds every permission and support the list of the architecture', () => {
    expect([...STAFF_ROLES.owner].sort()).toEqual([...STAFF_PERMISSIONS].sort());
    expect([...STAFF_ROLES.support].sort()).toEqual(
      [
        'audit.read',
        'billing.override',
        'support.signin',
        'templates.read',
        'tenants.read',
        'usage.read',
      ].sort(),
    );
    expect(ROLE_VOCABULARY.size).toBe(STAFF_PERMISSIONS.length);
  });
});
