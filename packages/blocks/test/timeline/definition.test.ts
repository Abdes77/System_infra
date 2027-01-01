// The timeline block's definition: a standard block behind `records.comments`, its settings with
// their defaults and labels, no data or print, the events of version 2, and a component that loads only when shown.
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
  it('is a standard block of the feature records.comments, for members, version 2', () => {
    const registry = createRegistry();
    registerStandardBlocks(registry);
    expect(registry.get('timeline')).toBe(timelineBlock);
    expect(defineBlock(timelineBlock)).toBe(timelineBlock);
    expect(timelineBlock).toMatchObject({ version: 2, feature: 'records.comments' });
    expect(blockAudiences(timelineBlock)).toEqual(['members']);
    expect(timelineBlock.events).toEqual(['openRelated', 'add']);
    for (const member of ['data', 'print', 'slots']) {
      expect(timelineBlock).not.toHaveProperty(member);
    }
  });

  it('fills the defaults, for a stored node too', () => {
    expect(timelineBlock.settings.parse(minimal)).toEqual({ ...minimal, ...defaults });
    const node = { id: RECORD, type: 'timeline', v: 1, settings: minimal };
    expect(migrateNode(timelineBlock, node)).toMatchObject({ v: 2 });
    expect(migrateNode(timelineBlock, node).settings).toEqual({ ...minimal, ...defaults });
    expect(timelineBlock.migrate?.(minimal, 1)).toEqual({ ...minimal, ...defaults });
    const full = {
      typeId: DEAL,
      recordId: { value: RECORD },
      title: { en: 'Activity' },
      comments: false,
      changes: false,
      events: false,
      compose: false,
      pageSize: 5,
      related: [{ typeId: DEAL, fieldId: RECORD, dateFieldId: RECORD, titleFieldId: RECORD }],
      add: [{ label: { en: 'Log a call' }, typeId: DEAL, value: 'call' }],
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
    { related: Array(6).fill({ typeId: DEAL, fieldId: RECORD, dateFieldId: RECORD }) },
    { related: [{ typeId: DEAL, fieldId: RECORD }] },
    { related: [{ typeId: 'x_deal', fieldId: RECORD, dateFieldId: RECORD }] },
    // A system field: no source could ever show it.
    {
      related: [{ typeId: DEAL, fieldId: RECORD, dateFieldId: RECORD, titleFieldId: 'createdAt' }],
    },
    { add: Array(6).fill({ label: { en: 'Add' }, typeId: DEAL }) },
    { add: [{ typeId: DEAL }] },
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
      'related',
      'add',
    ]);
    expect(properties.typeId).toMatchObject({ 'x-widget': 'recordType' });
    expect(properties.recordId).toMatchObject({ 'x-widget': 'operand' });
    expect(properties.pageSize).toMatchObject({ minimum: 5, maximum: 50, default: 25 });
  });

  it('is loaded without its component', () => {
    const source = readFileSync('packages/blocks/src/blocks/timeline/definition.ts', 'utf8');
    expect(source).not.toMatch(
      /from '[^']*(Component|Entry|entries|body|related|RelatedChain|AddButtons)/,
    );
    expect(source).toContain("component: () => import('./Component.tsx')");
  });
});
