// The views of the staff contract (design part 60, 4.2; autobuild/SPEC.md Q60.26): what
// `staffViewProcedure` gives, the metas of all other procedures, which are what they were before
// there were views, and the three sets: the names of `STAFF_MODULE_PARTS`, the contract's group
// `views` and the server's handlers are one.
import { contract, viewProcedure } from '@erp/api-contract';
import { MODULE_PARTS } from '@erp/module-registry';
import { type AnyContractRouter, isContractProcedure } from '@orpc/contract';
import { describe, expect, it } from 'vitest';
import { views as servedViews } from '../../server-admin/src/procedures/views/index.ts';
import {
  ADMIN_ERRORS,
  type AdminMeta,
  adminContract,
  adminProcedure,
  contractToJson,
  procedurePaths,
  staffViewProcedure,
} from '../src/index.ts';
import { plansAll, STAFF_MODULE_PARTS, tenantsAll } from '../src/modules/index.ts';
import { METAS_BEFORE_VIEWS } from './metas.ts';

const metas = new Map(
  contractToJson(adminContract).procedures.map((p) => [p.path, p.meta as unknown as AdminMeta]),
);

describe('the metas of the staff procedures', () => {
  it('that are no views are what they were: the path, the feature, the permission, no effect', () => {
    const before = Object.entries(METAS_BEFORE_VIEWS).flatMap(([permission, paths]) =>
      paths.map((path) => [path, { feature: 'admin.core', permission }] as const),
    );
    expect(before).toHaveLength(183);
    expect(new Set(before.map(([path]) => path)).size).toBe(183);
    for (const [path, meta] of before) expect(metas.get(path), path).toEqual(meta);
  });

  it('name an effect in a view alone', () => {
    const withEffect = [...metas].filter(([, meta]) => 'effect' in meta).map(([path]) => path);
    expect(withEffect.sort()).toEqual(
      [...metas.keys()].filter((path) => path.startsWith('views.')).sort(),
    );
    expect(adminProcedure('tenants.read')['~orpc'].meta).toEqual({
      feature: 'admin.core',
      permission: 'tenants.read',
    });
  });
});

describe('staffViewProcedure', () => {
  const view = staffViewProcedure('credits.manage', plansAll);

  it('reads, with the permission it is given and the errors of the staff API', () => {
    expect(view['~orpc'].meta).toEqual({
      feature: 'admin.core',
      permission: 'credits.manage',
      effect: 'read',
    });
    expect(view['~orpc'].errorMap).toEqual(ADMIN_ERRORS);
  });

  it('has the input and output of a view of the tenant’s API', () => {
    for (const spec of [plansAll, tenantsAll]) {
      const shape = (procedure: AnyContractRouter) => {
        const [json] = contractToJson({ procedure }).procedures;
        return [json?.input, json?.output];
      };
      expect(shape(staffViewProcedure('tenants.read', spec))).toEqual(
        shape(viewProcedure({ feature: 'core' }, spec)),
      );
    }
  });

  it('cannot be changed afterwards, and serves no name but its own', () => {
    expect(isContractProcedure(view)).toBe(true);
    for (const method of ['meta', '$meta', 'input', 'output', 'errors', 'route']) {
      expect(method in view, method).toBe(false);
    }
    expect(() =>
      staffViewProcedure('tenants.read', { ...plansAll, procedure: 'plans.list' }),
    ).toThrow(/views\.<module>\.<name>/);
  });
});

describe('the three sets', () => {
  const specs = STAFF_MODULE_PARTS.flatMap((part) => part.views);
  const names = specs.map((spec) => spec.fullName).sort();

  it('are one: every name has its procedure and its handler, and none has more', () => {
    expect(names).toEqual(['plans.all', 'tenants.all']);
    expect(procedurePaths(adminContract.views).sort()).toEqual(names);
    expect(procedurePaths(servedViews as AnyContractRouter).sort()).toEqual(names);
    for (const { module, name } of specs) {
      const at = (router: unknown) =>
        (router as Record<string, Record<string, { '~orpc': Record<string, unknown> }>>)[module]?.[
          name
        ]?.['~orpc'];
      expect(at(servedViews)?.inputSchema, name).toBe(at(adminContract.views)?.inputSchema);
      expect(at(servedViews)?.handler, name).toBeTypeOf('function');
    }
  });

  it('have the permission of the procedure each stands for', () => {
    const twins = { 'views.tenants.all': 'tenants.list', 'views.plans.all': 'plans.list' };
    for (const [view, twin] of Object.entries(twins)) {
      expect(metas.get(view), view).toEqual({ ...metas.get(twin), effect: 'read' });
    }
  });

  it('are of the staff alone: the tenant’s API and its catalogue know none of them', () => {
    const ofTenants = new Set([
      ...MODULE_PARTS.flatMap((part) => part.views).map((view) => view.fullName),
      ...procedurePaths(contract.views),
    ]);
    expect(names.filter((name) => ofTenants.has(name))).toEqual([]);
  });
});
