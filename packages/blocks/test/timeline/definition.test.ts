// The timeline block's definition: a standard block behind `records.comments`, its settings with
// their defaults and labels, no data, print or events, and a component that loads only when shown.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  blockAudiences,
  createRegistry,
  defineBlock,
  migrateNode,
  registerStandardBlocks,
  settingsJsonSchema,
} from '../../src';
import { timelineBlock } from '../../src/blocks/timeline/definition.ts';
import { DEAL, RECORD } from './helpers.tsx';

const minimal = { typeId: DEAL, recordId: { var: 'page.deal' } };
const defaults = { comments: true, changes: true, events: true, compose: true, pageSize: 25 };

describe('timeline block definition', () => {
  it('is a standard block of the feature records.comments, for members, version 1', () => {
    const registry = createRegistry();
    registerStandardBlocks(registry);
    expect(registry.get('timeline')).toBe(timelineBlock);
    expect(defineBlock(timelineBlock)).toBe(timelineBlock);
    expect(timelineBlock).toMatchObject({ version: 1, feature: 'records.comments' });
    expect(blockAudiences(timelineBlock)).toEqual(['members']);
    for (const member of ['data', 'print', 'events', 'slots']) {
      expect(timelineBlock).not.toHaveProperty(member);
    }
  });

  it('fills the defaults, for a stored node too', () => {
    expect(timelineBlock.settings.parse(minimal)).toEqual({ ...minimal, ...defaults });
    const node = { id: RECORD, type: 'timeline', v: 1, settings: minimal };
    expect(migrateNode(timelineBlock, node).settings).toEqual({ ...minimal, ...defaults });
    const full = {
      typeId: DEAL,
      recordId: { value: RECORD },
      title: { en: 'Activity' },
      comments: false,
      changes: false,
      events: false,
      compose: false,
      pageSize: 5,
    };
    expect(timelineBlock.settings.parse(full)).toEqual(full);
  });

  it.each([
    { typeId: 'x_deal' },
    { typeId: undefined },
    { recordId: undefined },
    { recordId: RECORD },
    { recordId: { field: 'id' } },
    { pageSize: 4 },
    { pageSize: 51 },
    { pageSize: 5.5 },
    { comments: 'yes' },
    { title: 'Activity' },
  ])('refuses %j', (wrong) => {
    expect(timelineBlock.settings.safeParse({ ...minimal, ...wrong }).success).toBe(false);
  });

  it('offers each setting with its picker', () => {
    const { properties } = settingsJsonSchema(timelineBlock) as {
      properties: Record<string, Record<string, unknown>>;
    };
    expect(Object.keys(properties)).toEqual([
      'typeId',
      'recordId',
      'title',
      'comments',
      'changes',
      'events',
      'compose',
      'pageSize',
    ]);
    expect(properties.typeId).toMatchObject({ 'x-widget': 'recordType' });
    expect(properties.recordId).toMatchObject({ 'x-widget': 'operand' });
    expect(properties.pageSize).toMatchObject({ minimum: 5, maximum: 50, default: 25 });
  });

  it('is loaded without its component', () => {
    const source = readFileSync('packages/blocks/src/blocks/timeline/definition.ts', 'utf8');
    expect(source).not.toMatch(/from '[^']*(Component|Entry|entries|body)/);
    expect(source).toContain("component: () => import('./Component.tsx')");
  });
});
