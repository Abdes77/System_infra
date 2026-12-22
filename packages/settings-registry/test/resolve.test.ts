// Ported from the owner's repository (THIRD_PARTY.md): the cases of resolve.test.ts that still apply,
// against the fixture module and the layers default -> preset -> tenant.
import { describe, expect, it } from 'vitest';
import {
  hashValue,
  moduleView,
  resolveModule,
  resolveSetting,
  type SettingLayers,
  type StoredValue,
  summarizeProblems,
} from '../src/index.ts';
import {
  autoReply,
  channels,
  contacts,
  dailyLimit,
  demoModule,
  greeting,
  maxDiscount,
  replyDelay,
  tone,
} from './fixtures.ts';

const AT = '2026-11-11T18:30:00.000Z';

function row(
  key: string,
  value: unknown,
  version: number | null = 1,
  cleared?: boolean,
): StoredValue {
  return { key, value, version, updatedAt: AT, ...(cleared === undefined ? {} : { cleared }) };
}

const defaults = () => resolveModule(demoModule, {});
const settingValue = (resolved: ReturnType<typeof resolveModule>, key: string) =>
  resolved.settings[key]?.value;

describe('defaults', () => {
  it('resolves every setting to its default, with source default', () => {
    const resolved = defaults();
    expect(Object.keys(resolved.settings)).toEqual(demoModule.settings.map((s) => s.key));
    for (const declaration of demoModule.settings) {
      expect(resolved.settings[declaration.key]).toEqual({
        key: declaration.key,
        value: declaration.default,
        source: 'default',
        version: null,
        updatedAt: null,
      });
    }
    expect(resolved.module).toBe('demo');
    expect(resolved.issues).toEqual([]);
    expect(resolved.hash).toMatch(/^[0-9a-f]{16}$/);
    expect(resolved.hash).toBe(
      hashValue(Object.fromEntries(demoModule.settings.map((s) => [s.key, s.default]))),
    );
  });

  it('the snapshot cannot be edited, and editing it never reaches the declaration', () => {
    const resolved = resolveModule(demoModule, {
      tenant: [row('alerts.contacts', [{ name: 'Ann', email: 'ann@example.com' }])],
    });
    expect(Object.isFrozen(resolved)).toBe(true);
    expect(Object.isFrozen(resolved.settings)).toBe(true);
    expect(Object.isFrozen(resolved.issues)).toBe(true);
    expect(Object.isFrozen(resolved.settings['reply.delay'])).toBe(true);
    expect(() => {
      (resolved.settings as Record<string, unknown>)['reply.delay'] = 1;
    }).toThrow(TypeError);
    const list = settingValue(resolved, 'alerts.contacts') as { name: string }[];
    expect(() => list.push({ name: 'x' })).toThrow(TypeError);
    expect(() => {
      (list[0] as { name: string }).name = 'Bob';
    }).toThrow(TypeError);
    expect(contacts.default).toEqual([]);
  });

  it('the issues are frozen down to their problems, and the stored rows are left as given', () => {
    const stored = [{ name: 'Ann', email: 'ann@example.com' }];
    const resolved = resolveModule(demoModule, {
      tenant: [row('alerts.contacts', stored), row('reply.delay', 'x')],
    });
    const issue = resolved.issues[0];
    expect(issue?.problems).toEqual([{ path: [], code: 'invalid_type' }]);
    expect(Object.isFrozen(issue)).toBe(true);
    expect(Object.isFrozen(issue?.problems)).toBe(true);
    expect(Object.isFrozen(issue?.problems[0])).toBe(true);
    expect(Object.isFrozen(issue?.problems[0]?.path)).toBe(true);
    expect(Object.isFrozen(stored)).toBe(false);
    expect(Object.isFrozen(stored[0])).toBe(false);
  });
});

describe('precedence', () => {
  it('default < preset < tenant, per setting', () => {
    const resolved = resolveModule(demoModule, {
      preset: [
        row('reply.delay', 60, 3),
        row('reply.tone', 'formal', 1),
        row('limits.daily', 5, 2),
      ],
      tenant: [row('reply.delay', 90, 7), row('reply.greeting', 'Hi', 4)],
    });
    expect(resolved.settings['reply.delay']).toEqual({
      key: 'reply.delay',
      value: 90,
      source: 'tenant',
      version: 7,
      updatedAt: AT,
    });
    expect(resolved.settings['reply.tone']).toMatchObject({
      value: 'formal',
      source: 'preset',
      version: 1,
    });
    expect(resolved.settings['reply.greeting']).toMatchObject({ value: 'Hi', source: 'tenant' });
    expect(resolved.settings['limits.daily']).toMatchObject({ value: 5, source: 'preset' });
    expect(resolved.settings['hours.quiet_from']).toMatchObject({
      value: '21:00',
      source: 'default',
    });
    expect(resolved.issues).toEqual([]);
  });

  it('does not depend on the order of the layers or of the rows', () => {
    const preset = [row('reply.delay', 60), row('reply.tone', 'formal')];
    const tenant = [row('reply.delay', 90), row('limits.daily', 5)];
    const a = resolveModule(demoModule, { preset, tenant });
    const b = resolveModule(demoModule, {
      tenant: [...tenant].reverse(),
      preset: [...preset].reverse(),
    });
    expect(b.settings).toEqual(a.settings);
    expect(b.hash).toBe(a.hash);
    expect(b.issues).toEqual(a.issues);
  });

  it('a value replaces the whole value: lists are not merged', () => {
    const resolved = resolveModule(demoModule, {
      preset: [row('reply.channels', ['email', 'sms'])],
      tenant: [row('reply.channels', ['chat'])],
    });
    expect(settingValue(resolved, 'reply.channels')).toEqual(['chat']);
  });

  it('an explicit null overrides a value where the setting allows null', () => {
    const resolved = resolveModule(demoModule, {
      preset: [row('limits.daily', 30)],
      tenant: [row('limits.daily', null)],
    });
    expect(settingValue(resolved, 'limits.daily')).toBeNull();
    expect(resolved.settings['limits.daily']?.source).toBe('tenant');
  });

  it('uses the tidied value, as the store would have stored it', () => {
    const resolved = resolveModule(demoModule, {
      tenant: [row('reply.channels', ['sms', 'email']), row('reply.greeting', '  Hello there  ')],
    });
    expect(settingValue(resolved, 'reply.channels')).toEqual(['email', 'sms']);
    expect(settingValue(resolved, 'reply.greeting')).toBe('Hello there');
  });

  it('a cleared tenant row counts as absent, without an issue', () => {
    const resolved = resolveModule(demoModule, {
      preset: [row('reply.delay', 60, 2)],
      tenant: [row('reply.delay', 90, 5, true)],
    });
    expect(resolved.settings['reply.delay']).toMatchObject({
      value: 60,
      source: 'preset',
      version: 2,
    });
    expect(resolved.issues).toEqual([]);
    // A cleared row is skipped even when its stored value would be invalid.
    const invalid = resolveModule(demoModule, { tenant: [row('reply.delay', 'x', 5, true)] });
    expect(invalid.issues).toEqual([]);
  });

  it('resolveSetting resolves one declaration and reports its issues', () => {
    const { setting, issues } = resolveSetting(replyDelay, {
      preset: [row('reply.delay', 60, 2), row('other.key', 1)],
      tenant: [row('reply.delay', 99999, 3)],
    });
    expect(setting).toMatchObject({ key: 'reply.delay', value: 60, source: 'preset', version: 2 });
    expect(issues).toEqual([
      {
        layer: 'tenant',
        key: 'reply.delay',
        reason: 'invalid_value',
        problems: [{ path: [], code: 'too_big' }],
      },
    ]);
    expect(resolveSetting(replyDelay, {}).setting).toMatchObject({ value: 30, source: 'default' });
  });
});

describe('the hash', () => {
  it('changes exactly when a resolved value changes', () => {
    const base = defaults().hash;
    expect(resolveModule(demoModule, {}).hash).toBe(base);
    // A value equal to the default changes the source, not the value.
    const same = resolveModule(demoModule, { tenant: [row('reply.delay', 30)] });
    expect(same.settings['reply.delay']?.source).toBe('tenant');
    expect(same.hash).toBe(base);
    const changed = resolveModule(demoModule, { tenant: [row('reply.delay', 45)] });
    expect(changed.hash).not.toBe(base);
    // The same value from another layer is the same snapshot.
    expect(resolveModule(demoModule, { preset: [row('reply.delay', 45, 9)] }).hash).toBe(
      changed.hash,
    );
    // A skipped row does not change it.
    expect(resolveModule(demoModule, { tenant: [row('reply.delay', 'soon')] }).hash).toBe(base);
    expect(
      resolveModule(demoModule, { tenant: [row('nope', 1), row('reply.delay', 45, 1, true)] }).hash,
    ).toBe(base);
  });

  it('is stable across the order of rows and of object keys inside a value', () => {
    const a = resolveModule(demoModule, {
      tenant: [
        row('alerts.contacts', [{ name: 'Ann', email: 'ann@example.com' }]),
        row('reply.delay', 45),
        row('reply.tone', 'formal'),
      ],
    });
    const b = resolveModule(demoModule, {
      tenant: [
        row('reply.tone', 'formal'),
        row('reply.delay', 45),
        row('alerts.contacts', [{ email: 'ann@example.com', name: 'Ann' }]),
      ],
    });
    expect(b.hash).toBe(a.hash);
  });
});

describe('stored rows are not trusted', () => {
  it('skips an invalid value and falls back to the layer below', () => {
    const resolved = resolveModule(demoModule, {
      preset: [row('reply.tone', 'formal', 2)],
      tenant: [row('reply.tone', 'shouting', 6)],
    });
    expect(resolved.settings['reply.tone']).toMatchObject({
      value: 'formal',
      source: 'preset',
      version: 2,
    });
    expect(resolved.issues.map(({ key, layer, reason }) => ({ key, layer, reason }))).toEqual([
      { key: 'reply.tone', layer: 'tenant', reason: 'invalid_value' },
    ]);
  });

  it('falls back to the default when every layer is invalid', () => {
    const resolved = resolveModule(demoModule, {
      preset: [row('pricing.max_discount', { amount: 1.5, currency: 'EUR' })],
      tenant: [row('pricing.max_discount', { amount: 10, currency: 'EUR' })],
    });
    // The tenant layer is not allowed for this setting; the preset row is invalid.
    expect(settingValue(resolved, 'pricing.max_discount')).toEqual(maxDiscount.default);
    expect(resolved.settings['pricing.max_discount']?.source).toBe('default');
    expect(resolved.issues.map((i) => [i.layer, i.reason])).toEqual([
      ['preset', 'invalid_value'],
      ['tenant', 'scope_not_allowed'],
    ]);
  });

  it.each([
    ['a wrong type', 'reply.delay', 'soon'],
    ['a number out of range', 'reply.delay', 99999],
    ['a fraction where a whole number is required', 'pricing.discount_percent', 2.5],
    ['null where null is not allowed', 'reply.tone', null],
    ['undefined', 'reply.tone', undefined],
    ['an unknown choice', 'reply.tone', 'loud'],
    [
      'an object with an unknown property',
      'pricing.max_discount',
      { amount: 1, currency: 'EUR', extra: 1 },
    ],
    ['a currency that is not allowed', 'pricing.max_discount', { amount: 1, currency: 'JPY' }],
    ['a bad time', 'hours.quiet_from', '25:00'],
    ['a list with a bad entry', 'alerts.contacts', [{ name: 'Ann', email: 'nope' }]],
    [
      'a duplicate in a unique list',
      'alerts.contacts',
      [
        { name: 'A', email: 'a@example.com' },
        { name: 'B', email: 'a@example.com' },
      ],
    ],
    ['an empty multiple choice', 'reply.channels', []],
    ['text beyond the limit', 'reply.greeting', 'x'.repeat(121)],
    [
      'a value over the size limit',
      'alerts.contacts',
      Array.from({ length: 2000 }, (_, i) => ({ name: `n${i}`, email: `${i}@example.com` })),
    ],
  ])('skips %s', (_what, key, value) => {
    const declaration = demoModule.find(key);
    if (declaration === undefined) throw new Error(`no setting ${key}`);
    const layer = declaration.scopes.includes('tenant') ? 'tenant' : 'preset';
    const resolved = resolveModule(demoModule, { [layer]: [row(key, value)] });
    expect(resolved.settings[key]).toMatchObject({ value: declaration.default, source: 'default' });
    expect(resolved.issues).toHaveLength(1);
    expect(resolved.issues[0]).toMatchObject({ key, layer, reason: 'invalid_value' });
  });

  it('reports invalid values with their problems, scope-excluded rows without any', () => {
    const resolved = resolveModule(demoModule, {
      tenant: [
        row('reply.delay', 'x'),
        row('reply.enabled', 'yes'),
        row('pricing.max_discount', 1),
      ],
    });
    expect(resolved.issues).toEqual([
      { layer: 'tenant', key: 'pricing.max_discount', reason: 'scope_not_allowed', problems: [] },
      {
        layer: 'tenant',
        key: 'reply.delay',
        reason: 'invalid_value',
        problems: [{ path: [], code: 'invalid_type' }],
      },
      {
        layer: 'tenant',
        key: 'reply.enabled',
        reason: 'invalid_value',
        problems: [{ path: [], code: 'invalid_type' }],
      },
    ]);
  });

  it('an issue names the setting and the rule, never the stored value', () => {
    const secret = 'sk-live-do-not-log';
    const resolved = resolveModule(demoModule, {
      preset: [row('pricing.max_discount', secret)],
      tenant: [
        row('reply.tone', secret),
        row(secret, secret),
        row('alerts.contacts', [{ name: secret, email: secret }]),
      ],
    });
    expect(resolved.issues.length).toBeGreaterThanOrEqual(3);
    const text = JSON.stringify(resolved.issues);
    expect(text.replaceAll(`"key":"${secret}"`, '')).not.toContain(secret);
    expect(resolveSetting(tone, { tenant: [row('reply.tone', secret)] }).issues[0]).toEqual({
      layer: 'tenant',
      key: 'reply.tone',
      reason: 'invalid_value',
      problems: [{ path: [], code: 'invalid_value' }],
    });
  });

  it('skips unknown keys, including ones that look like object internals', () => {
    const before = Object.keys(Object.prototype).length;
    const resolved = resolveModule(demoModule, {
      preset: [row('constructor', 1)],
      tenant: [
        row('reply.volume', 11),
        JSON.parse(
          '{"key":"__proto__","value":{"polluted":true},"version":1,"updatedAt":null}',
        ) as StoredValue,
        row('toString', 1),
        row('constructor', { prototype: { polluted: true } }),
      ],
    });
    expect(resolved.issues.map(({ layer, key, reason }) => `${layer}:${key}:${reason}`)).toEqual([
      'preset:constructor:unknown_key',
      'tenant:__proto__:unknown_key',
      'tenant:constructor:unknown_key',
      'tenant:reply.volume:unknown_key',
      'tenant:toString:unknown_key',
    ]);
    for (const issue of resolved.issues) expect(issue.problems).toEqual([]);
    expect(Object.keys(resolved.settings)).toEqual(demoModule.settings.map((s) => s.key));
    expect(resolved.settings.constructor).toBe(Object); // inherited, not a resolved setting
    expect(Object.hasOwn(resolved.settings, 'constructor')).toBe(false);
    expect(Object.hasOwn(resolved.settings, '__proto__')).toBe(false);
    expect(({} as { polluted?: boolean }).polluted).toBeUndefined();
    expect(Object.prototype).not.toHaveProperty('polluted');
    expect(Object.keys(Object.prototype).length).toBe(before);
    expect(resolved.hash).toBe(defaults().hash);
    // A setting declared with a plain key is not confused with an internal one.
    expect(demoModule.find('__proto__')).toBeUndefined();
  });

  it('a duplicate row of a key in one layer: the last one counts', () => {
    const resolved = resolveModule(demoModule, {
      tenant: [row('reply.delay', 10, 1), row('reply.delay', 20, 2)],
    });
    expect(resolved.settings['reply.delay']).toMatchObject({ value: 20, version: 2 });
  });
});

describe('layer rules', () => {
  it('skips a row stored at a layer the setting does not allow', () => {
    const resolved = resolveModule(demoModule, {
      preset: [row('reply.enabled', true)],
      tenant: [row('pricing.max_discount', { amount: 1, currency: 'EUR' })],
    });
    expect(settingValue(resolved, 'reply.enabled')).toBe(false);
    expect(settingValue(resolved, 'pricing.max_discount')).toEqual({
      amount: 5000,
      currency: 'EUR',
    });
    expect(resolved.issues.map(({ key, layer, reason }) => ({ key, layer, reason }))).toEqual([
      { key: 'reply.enabled', layer: 'preset', reason: 'scope_not_allowed' },
      { key: 'pricing.max_discount', layer: 'tenant', reason: 'scope_not_allowed' },
    ]);
  });

  it('uses the same row at a layer the setting allows', () => {
    const resolved = resolveModule(demoModule, {
      preset: [row('pricing.max_discount', { amount: 100, currency: 'USD' })],
      tenant: [row('reply.enabled', true)],
    });
    expect(settingValue(resolved, 'pricing.max_discount')).toEqual({
      amount: 100,
      currency: 'USD',
    });
    expect(settingValue(resolved, 'reply.enabled')).toBe(true);
    expect(resolved.issues).toEqual([]);
  });

  it('every setting is honoured at each layer it allows and at no other', () => {
    for (const declaration of demoModule.settings) {
      for (const layer of ['preset', 'tenant'] as const) {
        const layers: SettingLayers = { [layer]: [row(declaration.key, declaration.default)] };
        const { setting, issues } = resolveSetting(declaration, layers);
        const allowed = declaration.scopes.includes(layer);
        expect(setting.source, `${declaration.key} at ${layer}`).toBe(allowed ? layer : 'default');
        expect(issues.length, `${declaration.key} at ${layer}`).toBe(allowed ? 0 : 1);
      }
    }
  });
});

describe('summarizeProblems', () => {
  it('names the place of the first problem and counts the others, never a value', () => {
    expect(summarizeProblems([])).toBe('The value is not valid.');
    expect(summarizeProblems([{ path: [], code: 'too_large' }])).toBe('too_large');
    expect(
      summarizeProblems([
        { path: ['monday', 0, 'close'], code: 'too_small' },
        { path: [], code: 'custom' },
      ]),
    ).toBe('monday > #1 > close: too_small (and 1 more)');
  });
});

describe('moduleView', () => {
  const layers: SettingLayers = {
    preset: [
      row('reply.delay', 60, 2),
      row('reply.tone', 'formal', 1),
      row('pricing.max_discount', { amount: 1, currency: 'USD' }, 3),
    ],
    tenant: [
      row('reply.delay', 90, 7),
      row('reply.greeting', '', 4), // invalid: minLength 1
      row('limits.daily', 10, 5, true), // cleared tombstone
      row('mystery', 1, 1),
    ],
  };
  const view = moduleView(demoModule, layers);
  const entry = (key: string) => {
    const found = view.entries.find((candidate) => candidate.key === key);
    if (found === undefined) throw new Error(`no entry ${key}`);
    return found;
  };

  it('has one entry per setting in declaration order', () => {
    expect(view.entries.map((e) => e.key)).toEqual(demoModule.settings.map((s) => s.key));
  });

  it('shows the value, its source, the inherited value and the tenant row (source tenant)', () => {
    expect(entry('reply.delay')).toEqual({
      key: 'reply.delay',
      value: 90,
      source: 'tenant',
      inherited: { value: 60, source: 'preset' },
      tenant: { value: 90, version: 7, valid: true },
      tenantVersion: 7,
      tenantEditable: false,
    });
  });

  it('source preset: no tenant row, inherited equals the value', () => {
    expect(entry('reply.tone')).toEqual({
      key: 'reply.tone',
      value: 'formal',
      source: 'preset',
      inherited: { value: 'formal', source: 'preset' },
      tenant: null,
      tenantVersion: null,
      tenantEditable: false,
    });
    expect(entry('pricing.max_discount')).toMatchObject({
      value: { amount: 1, currency: 'USD' },
      source: 'preset',
    });
  });

  it('source default: nothing stored', () => {
    expect(entry('hours.quiet_from')).toEqual({
      key: 'hours.quiet_from',
      value: '21:00',
      source: 'default',
      inherited: { value: '21:00', source: 'default' },
      tenant: null,
      tenantVersion: null,
      tenantEditable: false,
    });
    expect(entry('reply.channels')).toMatchObject({ tenantEditable: true, tenantVersion: null });
  });

  it('shows an invalid tenant row as stored but not in force, with its version', () => {
    expect(entry('reply.greeting')).toMatchObject({
      value: '  Hello  '.trim(),
      source: 'default',
      inherited: { value: 'Hello', source: 'default' },
      tenant: { value: '', version: 4, valid: false },
      tenantVersion: 4,
      tenantEditable: true,
    });
    expect(view.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          layer: 'tenant',
          key: 'reply.greeting',
          reason: 'invalid_value',
        }),
      ]),
    );
  });

  it('a cleared row shows tenant null but keeps its version for the next set', () => {
    expect(entry('limits.daily')).toEqual({
      key: 'limits.daily',
      value: null,
      source: 'default',
      inherited: { value: null, source: 'default' },
      tenant: null,
      tenantVersion: 5,
      tenantEditable: false,
    });
  });

  it('a tombstone without a version, and a tenant row at a layer the setting does not allow', () => {
    const odd = moduleView(demoModule, {
      tenant: [
        row('reply.tone', 'x', null, true),
        row('pricing.max_discount', { amount: 1, currency: 'EUR' }, 2),
      ],
    });
    expect(odd.entries.find((e) => e.key === 'reply.tone')).toMatchObject({
      tenant: null,
      tenantVersion: null,
    });
    expect(odd.entries.find((e) => e.key === 'pricing.max_discount')).toMatchObject({
      source: 'default',
      tenant: { version: 2, valid: false },
      tenantVersion: 2,
    });
  });

  it('reports the same issues as resolveModule, unknown keys included', () => {
    expect(view.issues).toEqual(resolveModule(demoModule, layers).issues);
    expect(view.issues.map((i) => i.key)).toContain('mystery');
  });

  it('the value in force equals resolveModule for every entry', () => {
    const resolved = resolveModule(demoModule, layers);
    for (const e of view.entries) {
      expect(e.value).toEqual(resolved.settings[e.key]?.value);
      expect(e.source).toBe(resolved.settings[e.key]?.source);
    }
    expect(autoReply.tenantEditable).toBe(true);
    expect(channels.tenantEditable).toBe(true);
    expect(dailyLimit.default).toBeNull();
    expect(greeting.default).toBe('Hello');
  });
});
