// Declarations, modules, the registry and the one value check (design part 37, M6;
// autobuild/SPEC.md Q37.120).
import { describe, expect, it, vi } from 'vitest';
import {
  createRegistry,
  defineModule,
  defineSetting,
  f,
  KEY_PATTERN,
  LABEL_KEY_PATTERN,
  MAX_VALUE_BYTES,
  MODULE_PATTERN,
  SETTING_LAYERS,
  type SettingDeclaration,
  SettingDeclarationError,
  validateSetting,
} from '../src/index.ts';
import {
  alphaModule,
  channels,
  contacts,
  demoModule,
  demoSettings,
  greeting,
  maxDiscount,
  otherSetting,
  registry,
  replyDelay,
} from './fixtures.ts';

const base = {
  module: 'demo',
  key: 'x.y',
  field: f.boolean(),
  default: false,
  labelKey: 'demo:settings.x',
};

describe('patterns', () => {
  it('MODULE_PATTERN: lower-case, a letter first, 1 to 40 characters', () => {
    for (const ok of ['a', 'demo', 'inbox_2', `a${'b'.repeat(39)}`]) {
      expect(MODULE_PATTERN.test(ok)).toBe(true);
    }
    for (const bad of ['', 'Demo', '2demo', '_demo', 'de-mo', 'de.mo', `a${'b'.repeat(40)}`]) {
      expect(MODULE_PATTERN.test(bad)).toBe(false);
    }
  });

  it('KEY_PATTERN: dotted lower-case segments, 1 to 64 characters', () => {
    for (const ok of ['a', 'reply.delay', 'a1.b_2.c', `a${'b'.repeat(63)}`]) {
      expect(KEY_PATTERN.test(ok)).toBe(true);
    }
    for (const bad of [
      '',
      'Reply',
      'reply.',
      '.reply',
      'a..b',
      'a.1b',
      'a-b',
      '__proto__',
      `a${'b'.repeat(64)}`,
    ]) {
      expect(KEY_PATTERN.test(bad)).toBe(false);
    }
  });

  it('LABEL_KEY_PATTERN: namespace:dotted.path', () => {
    for (const ok of ['demo:settings.reply.delay', 'common:noLimit', 'ns2:A.b_C']) {
      expect(LABEL_KEY_PATTERN.test(ok)).toBe(true);
    }
    for (const bad of ['demo', 'demo:', ':x', 'Demo:x', 'demo:a..b', 'demo:a.', 'Reply delay']) {
      expect(LABEL_KEY_PATTERN.test(bad)).toBe(false);
    }
  });

  it('the layers, lowest first', () => {
    expect(SETTING_LAYERS).toEqual(['default', 'preset', 'tenant']);
    expect(MAX_VALUE_BYTES).toBe(16384);
  });
});

describe('defineSetting', () => {
  it('fills the defaults of the spec', () => {
    const declaration = defineSetting(base);
    expect(declaration).toMatchObject({
      module: 'demo',
      key: 'x.y',
      default: false,
      scopes: ['preset', 'tenant'],
      tenantEditable: false,
      labelKey: 'demo:settings.x',
      helpKey: null,
      sensitive: false,
      staffOnly: false,
    });
    expect(declaration.schema).toBe(base.field.schema);
    expect(Object.isFrozen(declaration)).toBe(true);
    expect(replyDelay.helpKey).toBe('demo:settings.reply.delayHelp');
    expect(contacts.sensitive).toBe(true);
  });

  it('stores the tidied default, deep-frozen', () => {
    expect(greeting.default).toBe('Hello');
    expect(channels.default).toEqual(['email', 'chat']);
    expect(Object.isFrozen(maxDiscount.default)).toBe(true);
    expect(Object.isFrozen(channels.default)).toBe(true);
    expect(() => {
      (maxDiscount.default as { amount: number }).amount = 1;
    }).toThrow(TypeError);
  });

  it.each([
    ['a bad module', { module: 'Demo' }],
    ['a missing module', { module: undefined }],
    ['a bad key', { key: 'X.y' }],
    ['a key with an empty segment', { key: 'x..y' }],
    ['a label that is text', { labelKey: 'Reply delay' }],
    ['a help that is text', { helpKey: 'Some help' }],
    ['a field that is not a field', { field: { kind: 'boolean' } }],
    ['a default failing the schema', { default: 'yes' }],
    ['tenantEditable without tenant', { scopes: ['preset'], tenantEditable: true }],
    ['empty scopes', { scopes: [] }],
    ['an unknown scope', { scopes: ['default'] }],
    ['an unknown scope name', { scopes: ['business'] }],
    ['a scope listed twice', { scopes: ['tenant', 'tenant'] }],
    ['a better place on another site', { elsewhere: { href: '//x.example', labelKey: 'a:b' } }],
    ['a better place without a slash', { elsewhere: { href: 'settings', labelKey: 'a:b' } }],
    ['a better place named by text', { elsewhere: { href: '/settings/x', labelKey: 'By name' } }],
    ['staffOnly with the usual scopes', { staffOnly: true }],
    ['staffOnly with both scopes', { staffOnly: true, scopes: ['preset', 'tenant'] }],
    ['staffOnly in the tenant alone', { staffOnly: true, scopes: ['tenant'] }],
    [
      'staffOnly that a tenant may edit',
      { staffOnly: true, scopes: ['preset'], tenantEditable: true },
    ],
  ])('refuses %s', (_name, change) => {
    expect(() => defineSetting({ ...base, ...change } as never)).toThrow(SettingDeclarationError);
  });

  it('keeps the page that changes the value more easily, frozen, and is without the member else', () => {
    const elsewhere = { href: '/settings/names', labelKey: 'demo:settings.byName' };
    const declaration = defineSetting({ ...base, elsewhere });
    expect(declaration.elsewhere).toEqual(elsewhere);
    expect(Object.isFrozen(declaration.elsewhere)).toBe(true);
    expect(defineSetting(base)).not.toHaveProperty('elsewhere');
  });

  it('refuses a default over MAX_VALUE_BYTES', () => {
    expect(() =>
      defineSetting({
        ...base,
        field: f.text({ multiline: true, maxLength: 100_000 }),
        default: 'x'.repeat(MAX_VALUE_BYTES),
      }),
    ).toThrow(/too_large/);
  });

  it('keeps staffOnly, with the scope of the presets alone', () => {
    const declaration = defineSetting({ ...base, scopes: ['preset'], staffOnly: true });
    expect(declaration).toMatchObject({
      staffOnly: true,
      scopes: ['preset'],
      tenantEditable: false,
    });
    expect(defineSetting({ ...base, scopes: ['preset'] }).staffOnly).toBe(false);
  });

  it('accepts tenantEditable with tenant among its scopes', () => {
    expect(defineSetting({ ...base, scopes: ['tenant'], tenantEditable: true }).scopes).toEqual([
      'tenant',
    ]);
  });
});

describe('defineModule', () => {
  it('lists and finds its settings', () => {
    expect(demoModule.module).toBe('demo');
    expect(demoModule.settings).toEqual(demoSettings);
    expect(demoModule.find('reply.delay')).toBe(replyDelay);
    expect(demoModule.find('reply.none')).toBeUndefined();
    expect(Object.isFrozen(demoModule)).toBe(true);
  });

  it('finds nothing for object internals', () => {
    for (const key of ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'prototype']) {
      expect(demoModule.find(key)).toBeUndefined();
      expect(registry.find('demo', key)).toBeUndefined();
      expect(registry.find(key, 'reply.delay')).toBeUndefined();
      expect(registry.module(key)).toBeUndefined();
    }
  });

  it('names the page of its own, and is without the member else', () => {
    const page = '/settings/demo';
    expect(defineModule('demo', [replyDelay], { page }).page).toBe(page);
    expect(demoModule).not.toHaveProperty('page');
    for (const wrong of ['', 'settings/demo', '//x.example', '/\\x.example', '/a b', null]) {
      expect(() => defineModule('demo', [], { page: wrong as string })).toThrow(
        SettingDeclarationError,
      );
    }
  });

  it('refuses a bad module name, a setting of another module and a key twice', () => {
    expect(() => defineModule('Demo', [])).toThrow(SettingDeclarationError);
    expect(() => defineModule('demo', [otherSetting])).toThrow(SettingDeclarationError);
    expect(() => defineModule('demo', [replyDelay, replyDelay])).toThrow(SettingDeclarationError);
    const twin = defineSetting({ ...base, key: 'reply.delay' });
    expect(() => defineModule('demo', [replyDelay, twin])).toThrow(/declared twice/);
  });
});

describe('createRegistry', () => {
  it('sorts the modules by name and finds settings', () => {
    expect(registry.modules().map((entry) => entry.module)).toEqual(['alpha', 'demo']);
    expect(registry.module('alpha')).toBe(alphaModule);
    expect(registry.find('demo', 'reply.delay')).toBe(replyDelay);
    expect(registry.find('demo', 'enabled')).toBeUndefined();
    expect(registry.find('nothing', 'enabled')).toBeUndefined();
  });

  it('refuses a module listed twice', () => {
    expect(() => createRegistry([demoModule, alphaModule, demoModule])).toThrow(
      SettingDeclarationError,
    );
    const again = defineModule('alpha', []);
    expect(() => createRegistry([alphaModule, again])).toThrow(/listed twice/);
  });
});

describe('validateSetting', () => {
  it('returns the tidied value', () => {
    expect(validateSetting(greeting, '  Hi there ')).toEqual({ ok: true, value: 'Hi there' });
    expect(validateSetting(channels, ['chat', 'sms'])).toEqual({
      ok: true,
      value: ['sms', 'chat'],
    });
  });

  it('returns the zod issue codes and their paths', () => {
    expect(validateSetting(replyDelay, 4000)).toEqual({
      ok: false,
      problems: [{ path: [], code: 'too_big' }],
    });
    expect(
      validateSetting(contacts, [
        { name: 'Ana', email: 'ana@example.com' },
        { name: 'Bo', email: 'not an email' },
      ]),
    ).toEqual({ ok: false, problems: [{ path: [1, 'email'], code: 'invalid_format' }] });
  });

  it('refuses a value that is not plain JSON', () => {
    expect(validateSetting(replyDelay, undefined)).toEqual({
      ok: false,
      problems: [{ path: [], code: 'invalid_type' }],
    });
    const cycle: Record<string, unknown> = {};
    cycle.self = cycle;
    expect(validateSetting(contacts, [cycle]).ok).toBe(false);
  });

  it('refuses a value over MAX_VALUE_BYTES before the schema runs', () => {
    const safeParse = vi.fn(greeting.schema.safeParse.bind(greeting.schema));
    const spied = { ...greeting, schema: { safeParse } } as unknown as SettingDeclaration<string>;
    // Under the limit in characters, over it in UTF-8 bytes (and in canonical JSON quotes).
    const large = 'é'.repeat(MAX_VALUE_BYTES / 2);
    expect(validateSetting(spied, large)).toEqual({
      ok: false,
      problems: [{ path: [], code: 'too_large' }],
    });
    expect(safeParse).not.toHaveBeenCalled();
    expect(validateSetting(spied, 'Hi')).toEqual({ ok: true, value: 'Hi' });
    expect(safeParse).toHaveBeenCalledTimes(1);
  });

  it('accepts a value of exactly MAX_VALUE_BYTES', () => {
    const field = f.text({ multiline: true, maxLength: MAX_VALUE_BYTES });
    const declaration = defineSetting({ ...base, field, default: '' });
    // Two quote characters around the text in canonical JSON.
    expect(validateSetting(declaration, 'x'.repeat(MAX_VALUE_BYTES - 2)).ok).toBe(true);
    expect(validateSetting(declaration, 'x'.repeat(MAX_VALUE_BYTES - 1))).toEqual({
      ok: false,
      problems: [{ path: [], code: 'too_large' }],
    });
  });
});
