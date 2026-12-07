import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  type BlockDefinition,
  BlockDefinitionError,
  createRegistry,
  defineBlock,
  settingsJsonSchema,
} from '../../src';
import { greetingBlock } from './helpers.tsx';

const refused = (def: unknown, pattern: RegExp) =>
  expect(() => defineBlock(def as BlockDefinition<unknown>)).toThrow(pattern);

describe('defineBlock', () => {
  it('returns a valid definition unchanged', () => {
    const def = greetingBlock({ events: ['click', 'saved'], slots: ['main', 'side'] });
    expect(defineBlock(def)).toBe(def);
  });

  it('refuses a missing feature key', () => {
    const { feature: _feature, ...rest } = greetingBlock();
    refused(rest, /names no feature key/);
    refused({ ...rest, feature: '' }, /names no feature key/);
  });

  it('refuses a feature key that is not in FEATURES', () => {
    refused(greetingBlock({ feature: 'no.such.feature' as never }), /not in FEATURES/);
    expect(() => defineBlock(greetingBlock({ feature: 'nope' as never }))).toThrow(
      BlockDefinitionError,
    );
  });

  it('refuses a version below 1 or not an integer', () => {
    refused(greetingBlock({ version: 0 }), /version/);
    refused(greetingBlock({ version: 1.5 }), /version/);
  });

  it('refuses events listed twice or badly named', () => {
    refused(greetingBlock({ events: ['click', 'click'] }), /"click" is listed twice/);
    refused(greetingBlock({ events: ['Click'] }), /invalid event name/);
  });

  it('refuses an invalid type, slots listed twice, a non-Zod schema and a missing component', () => {
    refused(greetingBlock({ type: 'Bad type' }), /type/);
    refused(greetingBlock({ slots: ['a', 'a'] }), /"a" is listed twice/);
    refused({ ...greetingBlock(), settings: { parse() {} } }, /Zod schema/);
    refused({ ...greetingBlock(), component: undefined }, /component must be a function/);
  });
});

describe('createRegistry', () => {
  it('registers, gets and lists by type', () => {
    const registry = createRegistry();
    registry.register(greetingBlock({ type: 'zeta' }));
    registry.register(greetingBlock({ type: 'alpha' }));
    expect(registry.get('zeta')?.type).toBe('zeta');
    expect(registry.get('missing')).toBeUndefined();
    expect(registry.list().map((d) => d.type)).toEqual(['alpha', 'zeta']);
  });

  it('refuses a type registered twice and an invalid definition', () => {
    const registry = createRegistry();
    registry.register(greetingBlock());
    expect(() => registry.register(greetingBlock())).toThrow(/registered twice/);
    expect(() => registry.register(greetingBlock({ type: 'x', feature: 'nope' as never }))).toThrow(
      /not in FEATURES/,
    );
  });
});

describe('settingsJsonSchema', () => {
  it('gives the JSON Schema of the settings with their metadata', () => {
    const settings = z.object({
      typeId: z.string().meta({ title: 'Record type', 'x-widget': 'recordType' }),
      limit: z.number().int().optional(),
    });
    const schema = settingsJsonSchema(
      greetingBlock({ settings: settings as never, migrate: (s) => s as never }),
    );
    expect(schema.type).toBe('object');
    expect(schema.required).toEqual(['typeId']);
    const props = schema.properties as Record<string, Record<string, unknown>>;
    expect(props.typeId).toMatchObject({
      type: 'string',
      title: 'Record type',
      'x-widget': 'recordType',
    });
    expect(props.limit).toMatchObject({ type: 'integer' });
  });
});
