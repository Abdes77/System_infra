// The member `personal` of `config.resolved` (configuration.md §5.14; track TUP5S05): its whole
// form, what it refuses, and that an answer without it is the one of before.
import type { PersonalOp } from '@erp/config';
import { GRANT_KEYS } from '@erp/permissions';
import { describe, expect, expectTypeOf, it } from 'vitest';
import type { z } from 'zod';
import { contract, type PersonalAnswer, personalSchema, publicPaths } from '../src/index.ts';
import {
  PERSONAL_ID_MAX,
  PERSONAL_OPS_MAX,
  type personalOpSchema,
  personalOpsSchema,
  personalTargetSchema,
} from '../src/schemas/personal.ts';

const ID = '0190f412-0000-7000-8000-00000000000';
const whole: PersonalAnswer = {
  can: { layout: true, fields: true, pages: false, share: 'users_and_teams' },
  layouts: {
    navigation: { root: { order: [`${ID}1`, `${ID}2`], hidden: [] } },
    [`${ID}3`]: { [`${ID}4`]: { order: [], hidden: [`${ID}5`] } },
  },
  keep: [`${ID}1`],
  fields: [
    {
      ...{ id: `${ID}6`, typeId: `${ID}7`, label: 'My mark', type: 'choice', position: 2 },
      options: [{ id: `${ID}8`, label: { en: 'Later' } }],
    },
  ],
  pages: [{ id: `${ID}9`, title: 'My week', position: 1 }],
};

describe('the schema of personal', () => {
  it('personal schema: the whole answer goes through as it is, and nothing beside it', () => {
    expect(personalSchema.parse(whole)).toEqual(whole);
    const [field, page] = [whole.fields[0], whole.pages[0]];
    const more = {
      ...{ ...whole, userId: ID, can: { ...whole.can, admin: true } },
      ...{ fields: [{ ...field, userId: ID }], pages: [{ ...page, screen: {} }] },
    };
    expect(personalSchema.parse(more)).toEqual(whole);
  });

  it('personal schema: a missing member, another mode of sharing and another field type are refused', () => {
    for (const key of Object.keys(whole)) {
      const { [key as keyof PersonalAnswer]: _, ...rest } = whole;
      expect(personalSchema.safeParse(rest).success, key).toBe(false);
    }
    const field = { ...whole.fields[0] };
    for (const [name, more] of Object.entries({
      share: { can: { ...whole.can, share: 'everyone' } },
      mark: { can: { ...whole.can, layout: 'yes' } },
      type: { fields: [{ ...field, type: 'colour' }] },
      options: { fields: [{ ...field, options: ['Later'] }] },
      layout: { layouts: { navigation: { root: { order: [] } } } },
      keep: { keep: [1] },
    })) {
      expect(personalSchema.safeParse({ ...whole, ...more }).success, name).toBe(false);
    }
  });

  it('personal schema: optional beside the configuration, never in it, and not public', () => {
    const { outputSchema } = (
      contract.config.resolved as unknown as {
        '~orpc': { outputSchema: { parse(v: unknown): Record<string, unknown> } };
      }
    )['~orpc'];
    const config = {
      ...{ recordTypes: [], navigation: [], pages: [], roles: [], heldRoleIds: [] },
      grants: Object.fromEntries(GRANT_KEYS.map((key) => [key, false])),
    };
    const before = { version: 3, config };
    expect(outputSchema.parse(before)).toEqual(before);
    expect('personal' in outputSchema.parse(before)).toBe(false);
    expect(outputSchema.parse({ ...before, personal: whole })).toEqual({
      ...before,
      personal: whole,
    });
    const inside = { ...before, config: { ...config, personal: whole } };
    expect(outputSchema.parse(inside)).toEqual(before);
    expect(publicPaths(contract)).not.toContain('config.resolved');
  });
});

describe('the schema of an operation on a layout', () => {
  const hide = (id: string) => ({ op: 'hide', container: 'root', id });
  const place = (id: string, after: string | null) => ({ ...hide(id), op: 'place', after });
  const passes = (ops: unknown) => personalOpsSchema.safeParse(ops).success;

  it('personal ops: the shape is that of the configuration, in both directions', () => {
    expectTypeOf<z.input<typeof personalOpSchema>>().toEqualTypeOf<PersonalOp>();
    expectTypeOf<z.output<typeof personalOpSchema>>().toEqualTypeOf<PersonalOp>();
  });

  it('personal ops: one to fifty, each with all its members and no others', () => {
    const many = Array.from({ length: PERSONAL_OPS_MAX }, () => hide('a'));
    expect(PERSONAL_OPS_MAX).toBe(50);
    expect([passes(many), passes([...many, hide('a')]), passes([])]).toEqual([true, false, false]);
    expect(personalOpsSchema.parse([{ ...hide('a'), after: 'b', userId: ID }])).toEqual([
      hide('a'),
    ]);
    const { after: _, ...without } = place('a', 'b');
    for (const wrong of [without, { ...hide('a'), op: 'remove' }, { op: 'show', id: 'a' }]) {
      expect(passes([wrong]), JSON.stringify(wrong)).toBe(false);
    }
  });

  it('personal ops: nothing stands behind an id that a later one places', () => {
    expect(passes([place('a', 'b'), place('b', null)])).toBe(false);
    expect(passes([place('b', null), place('a', 'b')])).toBe(true);
  });

  it('personal ops: an id and a target have one to 200 characters, all of which can be stored', () => {
    const longest = 'x'.repeat(PERSONAL_ID_MAX);
    expect(PERSONAL_ID_MAX).toBe(200);
    for (const [text, right] of [
      ...([
        ['navigation', true],
        [longest, true],
        ['\u{1f600}', true],
      ] as const),
      ...([
        ['', false],
        [`${longest}x`, false],
        ['a\u0000', false],
        ['\ud83d', false],
      ] as const),
    ] as const) {
      const said = JSON.stringify(text).slice(0, 20);
      expect(personalTargetSchema.safeParse(text).success, said).toBe(right);
      expect(passes([hide(text)]), said).toBe(right);
      expect(passes([{ ...hide('a'), container: text }]), said).toBe(right);
      expect(passes([place('a', text)]), said).toBe(right);
    }
  });
});
