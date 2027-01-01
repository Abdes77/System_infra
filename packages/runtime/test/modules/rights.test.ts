// The one rule of the browser for what the catalogue offers a person (`data/modules/rights.ts`), which
// the views and the settings both ask. It only says what is shown; the server decides.
import type { CatalogueRights } from '@erp/module-registry/catalogue';
import { expect, it } from 'vitest';
import { holds } from '../../src/data/modules/rights.ts';

/** A person whose grants are off, no boolean, or only on the prototype holds none of them. */
const grants = Object.assign(Object.create({ inherited: true }), {
  customize: true,
  manageMembers: false,
  text: 'true',
}) as Record<string, boolean>;
const person = { features: ['core'], grants };

it.each<[string, CatalogueRights, boolean]>([
  ['the feature alone', { feature: 'core' }, true],
  ['the feature and the grant', { feature: 'core', grant: 'customize' }, true],
  ['any of a list', { feature: 'core', grant: ['manageMembers', 'customize'] }, true],
  ['an empty list', { feature: 'core', grant: [] }, false],
  ['a list of which none is held', { feature: 'core', grant: ['manageMembers', 'no'] }, false],
  ['a grant that is off', { feature: 'core', grant: 'manageMembers' }, false],
  ['a grant nobody knows', { feature: 'core', grant: 'no' }, false],
  ['a grant that is no boolean', { feature: 'core', grant: 'text' }, false],
  ['a name every object has', { feature: 'core', grant: 'constructor' }, false],
  ['the prototype', { feature: 'core', grant: '__proto__' }, false],
  ['the grant without the feature', { feature: 'sold', grant: 'customize' }, false],
  ['a feature every object has', { feature: 'constructor', grant: 'customize' }, false],
  ['no feature, as of a retired entry', { grant: 'customize' }, false],
  ['nothing at all', {}, false],
])('%s', (_what, rights, held) => {
  expect(holds(person, rights)).toBe(held);
});

it('without the grants of `me` only what asks for none is held', () => {
  const unknown = { features: ['core'] };
  expect(holds(unknown, { feature: 'core' })).toBe(true);
  expect(holds(unknown, { feature: 'core', grant: 'customize' })).toBe(false);
  expect(holds(unknown, { feature: 'core', grant: ['customize'] })).toBe(false);
});
