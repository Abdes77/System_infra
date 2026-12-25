// T07AS02: the kinds of notification, their texts and the VAPID configuration. Every defined
// kind has its title, its title without a record, its body (if any) and its label in the
// English catalog; keys are checked when a kind is defined; texts fall back to English.
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  defineNotificationKind,
  getKind,
  notificationKinds,
} from '../../src/notifications/kinds.ts';
import { hasNotificationText, notificationText } from '../../src/notifications/text.ts';
import { vapidConfig } from '../../src/notifications/vapid.ts';
import { setVapid } from './support.ts';

afterEach(() => setVapid(false));

describe('the kinds', () => {
  it('defines system.test with its defaults, feature and no link', () => {
    const kind = getKind('system.test');
    expect(kind).toMatchObject({
      key: 'system.test',
      feature: 'notifications.inbox',
      defaults: { inbox: true, email: 'instant', push: true },
      titleKey: 'system.test.title',
      bodyKey: 'system.test.body',
    });
    expect(kind?.link).toBeUndefined();
    expect(notificationKinds().map((k) => k.key)).toContain('system.test');
    expect(getKind('no.such.kind')).toBeUndefined();
  });

  it('defines connections.oauth.failed with its defaults, feature, link and its four texts', () => {
    const kind = getKind('connections.oauth.failed');
    expect(kind).toMatchObject({
      key: 'connections.oauth.failed',
      feature: 'connectors.oauth',
      defaults: { inbox: true, email: 'instant', push: false },
      titleKey: 'connections.oauth.failed.title',
      bodyKey: 'connections.oauth.failed.body',
    });
    expect(kind?.link?.({ id: '', kind: '', typeId: null, recordId: null, subject: {} })).toBe(
      '/settings/connections',
    );
    for (const key of [
      'connections.oauth.failed.title',
      'connections.oauth.failed.title.noRecord',
      'connections.oauth.failed.body',
      'connections.oauth.failed.label',
    ]) {
      expect(hasNotificationText(key), key).toBe(true);
    }
    expect(notificationText('connections.oauth.failed.body')).toMatch(/refused to renew/);
  });

  it('defines staff.read_tests with its defaults, no link and texts that name nobody', () => {
    const kind = getKind('staff.read_tests');
    expect(kind).toMatchObject({
      key: 'staff.read_tests',
      feature: 'notifications.inbox',
      defaults: { inbox: true, email: 'digest', push: false },
      titleKey: 'staff.read_tests.title',
      bodyKey: 'staff.read_tests.body',
    });
    expect(kind?.link).toBeUndefined();
    expect(kind?.authorText).toBeUndefined();
    expect(notificationText('staff.read_tests.body')).toMatch(
      /member of the platform's staff looked at the tests of your workspace/,
    );
    for (const part of ['title', 'title.noRecord', 'body', 'label']) {
      expect(notificationText(`staff.read_tests.${part}`), part).not.toMatch(/[{}]/);
    }
  });

  it('defines finance.nexus.reached with its defaults, feature, no link and its four texts', () => {
    const kind = getKind('finance.nexus.reached');
    expect(kind).toMatchObject({
      key: 'finance.nexus.reached',
      feature: 'finance.nexus',
      defaults: { inbox: true, email: 'instant', push: false },
      titleKey: 'finance.nexus.reached.title',
      bodyKey: 'finance.nexus.reached.body',
    });
    expect(kind?.link).toBeUndefined();
    for (const key of [
      'finance.nexus.reached.title',
      'finance.nexus.reached.title.noRecord',
      'finance.nexus.reached.body',
      'finance.nexus.reached.label',
    ]) {
      expect(hasNotificationText(key), key).toBe(true);
      // General words only: no placeholder that could carry a name, a state or a figure.
      expect(notificationText(key), key).not.toMatch(/[{}\d]/);
    }
    expect(notificationText('finance.nexus.reached.body')).toMatch(/holds no registration/);
  });

  it('gives every defined kind its title, title without a record, body and label', () => {
    for (const kind of notificationKinds()) {
      expect(hasNotificationText(kind.titleKey), kind.titleKey).toBe(true);
      expect(hasNotificationText(`${kind.titleKey}.noRecord`), `${kind.titleKey}.noRecord`).toBe(
        true,
      );
      if (kind.bodyKey) expect(hasNotificationText(kind.bodyKey), kind.bodyKey).toBe(true);
      expect(hasNotificationText(`${kind.key}.label`), `${kind.key}.label`).toBe(true);
    }
  });

  it('throws for a key defined twice and for a malformed key', () => {
    const def = {
      feature: 'notifications.inbox' as const,
      defaults: { inbox: true, email: 'off' as const, push: false },
      titleKey: 'kindstest.title',
    };
    expect(() => defineNotificationKind({ ...def, key: 'system.test' })).toThrow(/defined twice/);
    for (const key of [
      '',
      'Upper.case',
      '1starts.with.digit',
      'has space',
      'a'.repeat(61),
      'dash-ed',
    ]) {
      expect(() => defineNotificationKind({ ...def, key }), key).toThrow(/not valid/);
    }
    expect(() =>
      defineNotificationKind({
        ...def,
        key: 'kindstest.bad_email',
        defaults: { ...def.defaults, email: 'weekly' as never },
      }),
    ).toThrow(/email default/);
    expect(defineNotificationKind({ ...def, key: `k${'a'.repeat(59)}` }).key).toHaveLength(60);
  });
});

describe('notificationText', () => {
  it('reads a flat map: a key and the same key with a suffix are both entries', () => {
    expect(notificationText('system.test.title')).toBe('This is a test notification');
    expect(notificationText('system.test.title.noRecord')).toBe('This is a test notification');
    expect(notificationText('system.test.label')).toBe('Test notification');
  });

  it('falls back to English for a language without a catalog or a regional form', () => {
    expect(notificationText('system.test.label', 'nl')).toBe('Test notification');
    expect(notificationText('system.test.label', 'en-GB')).toBe('Test notification');
  });

  it('fills {record}, {actor} and {count} and leaves other braces alone', async () => {
    vi.resetModules();
    vi.doMock('../../src/notifications/locales/en.json', () => ({
      default: { 'x.title': '{actor} changed {record} and {count} more; {other} stays' },
    }));
    const { notificationText: fresh } = await import('../../src/notifications/text.ts');
    expect(fresh('x.title', 'en', { actor: 'Ana', record: 'Order 7', count: 2 })).toBe(
      'Ana changed Order 7 and 2 more; {other} stays',
    );
    expect(fresh('x.title', 'en', { actor: 'Ana' })).toBe(
      'Ana changed {record} and {count} more; {other} stays',
    );
    vi.doUnmock('../../src/notifications/locales/en.json');
    vi.resetModules();
  });

  it('throws for a key the catalog lacks', () => {
    expect(() => notificationText('no.such.key')).toThrow(/no text/);
  });
});

describe('vapidConfig', () => {
  it('is null unless all three variables are set', () => {
    expect(vapidConfig()).toBeNull();
    process.env.VAPID_PUBLIC_KEY = 'pub';
    process.env.VAPID_PRIVATE_KEY = 'priv';
    expect(vapidConfig()).toBeNull();
    process.env.VAPID_SUBJECT = '   ';
    expect(vapidConfig()).toBeNull();
    process.env.VAPID_SUBJECT = 'mailto:push@example.test';
    expect(vapidConfig()).toEqual({
      publicKey: 'pub',
      privateKey: 'priv',
      subject: 'mailto:push@example.test',
    });
  });
});
