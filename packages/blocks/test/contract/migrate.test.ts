import type { BlockNode } from '@erp/config';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { type BlockDefinition, BlockMigrationError, defineBlock, migrateNode } from '../../src';

// Version 1 stored `{ text }`; version 2 renamed it to `title` and added `size`.
const settings = z.object({ title: z.string().min(1), size: z.enum(['s', 'm', 'l']) });
type Settings = z.infer<typeof settings>;
const calls: number[] = [];
const heading: BlockDefinition<Settings> = defineBlock({
  type: 'heading',
  version: 2,
  feature: 'core',
  settings,
  migrate(old, fromVersion) {
    calls.push(fromVersion);
    if (fromVersion === 1) {
      const { text } = old as { text: string };
      return { title: text, size: 'm' };
    }
    throw new Error(`unknown version ${fromVersion}`);
  },
  component: async () => ({ default: () => null }),
});

const node = (v: number, s: Record<string, unknown>): BlockNode =>
  ({ id: '0190a2c4-0000-7000-8000-000000000001', type: 'heading', v, settings: s }) as BlockNode;

describe('migrateNode', () => {
  it('upgrades settings of an older version and leaves the stored node unchanged', () => {
    calls.length = 0;
    const stored = node(1, { text: 'Hello' });
    const before = structuredClone(stored);
    const migrated = migrateNode(heading, stored);
    expect(migrated).toEqual({ ...stored, v: 2, settings: { title: 'Hello', size: 'm' } });
    expect(calls).toEqual([1]);
    expect(stored).toEqual(before);
  });

  it('validates current settings without migrating them', () => {
    calls.length = 0;
    const migrated = migrateNode(heading, node(2, { title: 'Now', size: 'l' }));
    expect(migrated.settings).toEqual({ title: 'Now', size: 'l' });
    expect(calls).toEqual([]);
  });

  it('refuses current settings the schema does not accept', () => {
    expect(() => migrateNode(heading, node(2, { title: '', size: 'm' }))).toThrow(
      expect.objectContaining({ name: 'BlockMigrationError', reason: 'invalid' }),
    );
  });

  it('refuses a migration that throws or produces invalid settings', () => {
    const broken = { ...heading, migrate: () => ({ title: 42 }) as never };
    expect(() => migrateNode(broken, node(1, { text: 'x' }))).toThrow(
      expect.objectContaining({ reason: 'invalid' }),
    );
    const throwing = {
      ...heading,
      migrate: () => {
        throw new Error('boom');
      },
    };
    expect(() => migrateNode(throwing, node(1, { text: 'x' }))).toThrow(BlockMigrationError);
    expect(() => migrateNode(throwing, node(1, { text: 'x' }))).toThrow(
      expect.objectContaining({ reason: 'migrate' }),
    );
  });

  it('refuses settings of a version newer than the block', () => {
    expect(() => migrateNode(heading, node(3, { title: 'x', size: 'm' }))).toThrow(
      expect.objectContaining({ reason: 'newer' }),
    );
  });
});
