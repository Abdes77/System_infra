// @vitest-environment node
// Holds `tenantsOnNew`, the arm that follows from it, and `harmOfTenants` against `numbers.json`.
import { describe, expect, it } from 'vitest';
import { harmOfTenants, tenantsOnNew } from '../../src/index.ts';
import { numbersOf } from './load.ts';

const onNew = numbersOf('tenantsOnNew');
const arms = numbersOf('armOfTenant');
const changes = numbersOf('harmOfTenants');

describe('tenants as units against the cases', () => {
  it('has cases for each function', () => {
    for (const cases of [onNew, arms, changes]) expect(cases.length).toBeGreaterThan(0);
  });

  for (const c of onNew) {
    it(`${c.id} · ${c.clause} · ${c.say}`, () => {
      const call = () => tenantsOnNew(c.in.args.stage, c.in.args.total);
      if (c.out === 'throws') expect(call).toThrow(TypeError);
      else expect(call()).toEqual(c.out);
    });
  }

  for (const c of arms) {
    it(`${c.id} · ${c.clause} · ${c.say}`, () => {
      const { place, stage, tenants } = c.in.args;
      const call = () => (place < tenantsOnNew(stage, tenants) ? 'new' : 'old');
      if (c.out === 'throws') expect(call).toThrow(TypeError);
      else expect(call()).toEqual(c.out);
    });
  }

  for (const c of changes) {
    it(`${c.id} · ${c.clause} · ${c.say}`, () => {
      const call = () => harmOfTenants(c.in.args.changes, c.in.args.better);
      if (c.out === 'throws') expect(call).toThrow(TypeError);
      else expect(call()).toEqual(c.out);
    });
  }
});
