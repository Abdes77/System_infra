// For whom each block is made (spec Q20.26; design part 20, 2.15): the portal app registers the
// blocks whose audiences hold `portal`, and a block that names no audience stays members-only.
import { PORTAL_BLOCK_FEATURES } from '@erp/config';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  type AnyBlockDefinition,
  BlockDefinitionError,
  blockAudiences,
  createRegistry,
  defineBlock,
  registerStandardBlocks,
} from '../src';

const PORTAL = [
  'board',
  'button',
  'chart',
  'detail',
  'figure',
  'form',
  'list',
  'tabs',
  'text',
] as const;

const registry = createRegistry();
registerStandardBlocks(registry);
const forPortal = registry.list().filter((b) => blockAudiences(b).includes('portal'));

const definition = (audiences?: unknown): AnyBlockDefinition =>
  ({
    type: 'sample',
    version: 1,
    feature: 'core',
    settings: z.object({}),
    migrate: (s: unknown) => s,
    component: () => Promise.resolve({ default: () => null }),
    ...(audiences === undefined ? {} : { audiences }),
  }) as AnyBlockDefinition;

describe('block audiences', () => {
  it('gives the portal exactly the nine standard blocks', () => {
    expect(forPortal.map((b) => b.type)).toEqual([...PORTAL]);
    for (const block of forPortal) expect(blockAudiences(block)).toEqual(['members', 'portal']);
  });

  it('keeps the portal blocks and the features a portal reads in step', () => {
    expect(
      [...new Set(forPortal.map((b) => b.feature))].sort(),
      'the features of the portal blocks changed: change the `audiences` of the block and PORTAL_BLOCK_FEATURES (packages/config/src/portal.ts) together',
    ).toEqual([...PORTAL_BLOCK_FEATURES].sort());
  });

  it('leaves chat and calendar to members', () => {
    for (const type of ['chat', 'calendar']) {
      const block = registry.get(type) as AnyBlockDefinition;
      expect(block.audiences).toBeUndefined();
      expect(blockAudiences(block)).toEqual(['members']);
    }
  });

  it('takes a definition without audiences as members-only', () => {
    expect(blockAudiences(defineBlock(definition()))).toEqual(['members']);
  });

  it('accepts each name once', () => {
    for (const audiences of [['members'], ['portal'], ['portal', 'members']]) {
      expect(blockAudiences(defineBlock(definition(audiences)))).toEqual(audiences);
    }
  });

  it.each([
    ['an empty list', []],
    ['an unknown name', ['members', 'public']],
    ['a repeated name', ['portal', 'portal']],
    ['a string instead of a list', 'portal'],
    ['a value that is no string', [1]],
    ['null', null],
  ])('refuses %s', (_name, audiences) => {
    expect(() => defineBlock(definition(audiences))).toThrow(BlockDefinitionError);
  });
});
