// The one list of blocks a portal may draw (`registerPortalBlocks`, spec QU23.3) is what the
// `audiences` of the standard blocks say: a block made for the portal and missing in the list would
// be an unknown block there, and one in the list that is not made for it would be drawn.
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  type AnyBlockDefinition,
  blockAudiences,
  createRegistry,
  registerPortalBlocks,
  registerStandardBlocks,
} from '../src';

const registered = (register: (registry: ReturnType<typeof createRegistry>) => void) => {
  const registry = createRegistry();
  register(registry);
  return registry.list();
};

/** The types in which the list and the audiences of `standard` differ. */
function differences(list: AnyBlockDefinition[], standard: AnyBlockDefinition[]) {
  const made = standard.filter((b) => blockAudiences(b).includes('portal'));
  return {
    missing: made.filter((b) => !list.includes(b)).map((b) => b.type),
    tooMany: list.filter((b) => !made.includes(b)).map((b) => b.type),
  };
}

const list = registered(registerPortalBlocks);
const standard = registered(registerStandardBlocks);

const tenth: AnyBlockDefinition = {
  type: 'tenth',
  version: 1,
  feature: 'core',
  audiences: ['members', 'portal'],
  settings: z.object({}),
  migrate: (s: unknown) => s,
  component: () => Promise.resolve({ default: () => null }),
} as AnyBlockDefinition;

describe('the blocks of a portal', () => {
  it('are the standard blocks whose audiences hold `portal`, the same definitions', () => {
    expect(list).toHaveLength(9);
    expect(
      differences(list, standard),
      'change packages/blocks/src/portal.ts together with the `audiences` of a block',
    ).toEqual({ missing: [], tooMany: [] });
  });

  it('a tenth block with the audience `portal` that the list lacks is found', () => {
    expect(differences(list, [...standard, tenth])).toEqual({ missing: ['tenth'], tooMany: [] });
  });

  it('a block of the list that is not made for the portal is found', () => {
    const chat = standard.filter((b) => b.type === 'chat');
    expect(differences([...list, ...chat], standard)).toEqual({ missing: [], tooMany: ['chat'] });
  });
});
