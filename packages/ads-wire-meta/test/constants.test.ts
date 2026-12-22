import { describe, expect, it } from 'vitest';
import {
  API_VERSION,
  API_VERSION_SUNSET,
  HOSTS,
  MAX_RESULTS,
  MEDIA_BY,
  PLATFORM,
} from '../src/constants.ts';
import { manager, operations } from '../src/registry.ts';
import open from './conformance/open.json' with { type: 'json' };
import { OPERATION_NAMES } from './conformance/run.ts';

describe('constants of the Meta wire', () => {
  it('names the platform, the version and its host', () => {
    expect(PLATFORM).toBe('meta');
    expect(API_VERSION).toBe('v27.0');
    expect(API_VERSION_SUNSET).toBeNull();
    expect(HOSTS).toEqual(['graph.facebook.com']);
  });

  it('hands media over as bytes and takes at most 250 results', () => {
    expect(MEDIA_BY).toBe('bytes');
    expect(MAX_RESULTS).toBe(250);
  });
});

describe('the registry', () => {
  it('holds no operation that is not built', () => {
    const built = OPERATION_NAMES.filter((name) => !open.code.includes(name));
    const ofManager = ['createAccount', 'findAccounts', 'requestIdentity', 'identityState'];
    const names = (list: object) => Object.keys(list).sort();
    expect(names(operations)).toEqual(built.filter((name) => !ofManager.includes(name)).sort());
    expect(names(manager)).toEqual(built.filter((name) => ofManager.includes(name)).sort());
  });
});
