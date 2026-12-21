// The navigation in force for one member (`navigationOf`) and its form for `me.get`
// (`navigationOrDefault`), over a reader that answers fixed values: the workspace's choice, a
// member's own choice per device class, and a failed read, which answers the side menu and is
// logged without being thrown (independent review of 19 December 2026).
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_NAVIGATION,
  navigationOf,
  navigationOrDefault,
} from '../../src/shell/navigation.ts';

const USER = '01a28db4-d9cb-7193-954e-14847896b0fb';
const OTHER = '01a28db4-d9f1-73b3-9f2b-a9dd2718440d';

/** A reader of module `shell` over the given values. */
function reader(values: Record<string, unknown>) {
  return {
    value: async <T>(module: string, key: string): Promise<T> => {
      if (module !== 'shell' || !(key in values)) throw new Error(`no setting ${module}.${key}`);
      return values[key] as T;
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('navigationOf', () => {
  it("answers the workspace's choice to a member without an entry", async () => {
    const r = reader({
      'navigation.desktop': 'both',
      'navigation.mobile': 'bottom',
      'navigation.members': [{ user: OTHER, desktop: 'side', mobile: 'side' }],
    });
    expect(await navigationOf(r, USER)).toEqual({ desktop: 'both', mobile: 'bottom' });
  });

  it("puts the member's own choice first, per device class; null is the workspace's", async () => {
    const r = reader({
      'navigation.desktop': 'side',
      'navigation.mobile': 'bottom',
      'navigation.members': [{ user: USER, desktop: 'both', mobile: null }],
    });
    expect(await navigationOf(r, USER)).toEqual({ desktop: 'both', mobile: 'bottom' });
    expect(await navigationOf(r, OTHER)).toEqual({ desktop: 'side', mobile: 'bottom' });
  });

  it('throws when the settings cannot be read', async () => {
    await expect(navigationOf(reader({}), USER)).rejects.toThrow('no setting');
  });
});

describe('navigationOrDefault', () => {
  it('answers as navigationOf while the read works, and logs nothing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const r = reader({
      'navigation.desktop': 'bottom',
      'navigation.mobile': 'both',
      'navigation.members': [],
    });
    expect(await navigationOrDefault(r, USER, 'tenant-1')).toEqual({
      desktop: 'bottom',
      mobile: 'both',
    });
    expect(warn).not.toHaveBeenCalled();
  });

  it('answers the side menu and logs once when the read fails, without throwing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await navigationOrDefault(reader({}), USER, 'tenant-1')).toEqual(DEFAULT_NAVIGATION);
    expect(DEFAULT_NAVIGATION).toEqual({ desktop: 'side', mobile: 'side' });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith('shell.navigation.read_failed', {
      tenantId: 'tenant-1',
      error: 'no setting shell.navigation.desktop',
    });
  });
});
