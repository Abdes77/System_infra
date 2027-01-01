// What a tenant may know of in a module: the rule of `staffOnly`, which the answers of
// `settings.module.*` and the catalogue of names a browser can load both take from here.
import { describe, expect, it } from 'vitest';
import { defineModule, defineSetting, f, settingsForTenants } from '../src/index.ts';

const setting = (key: string, more: object = {}) =>
  defineSetting({
    module: 'desk',
    key,
    field: f.boolean(),
    default: false,
    labelKey: 'desk:settings.any',
    ...more,
  });
const open = setting('open');
/** A tenant sees it and cannot change it: staff set it, and it is no secret. */
const ours = setting('ours', { scopes: ['preset'] });
const secret = setting('secret', { scopes: ['preset'], staffOnly: true });

describe('settingsForTenants', () => {
  it('leaves out what only staff know of, and nothing else, in the order of the module', () => {
    expect(settingsForTenants(defineModule('desk', [open, secret, ours]))).toEqual([open, ours]);
    expect(settingsForTenants(defineModule('desk', [ours]))).toEqual([ours]);
  });

  it('is null for a module of nothing else, and not for one without settings', () => {
    expect(settingsForTenants(defineModule('desk', [secret]))).toBeNull();
    expect(settingsForTenants(defineModule('desk', []))).toEqual([]);
  });
});
