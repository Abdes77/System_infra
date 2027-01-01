// T07AS02: the kinds of notification, their texts and the VAPID configuration. Every defined
// kind has its title, its title without a record, its body (if any) and its label in the
// English catalog; keys are checked when a kind is defined; texts fall back to English.
import { closeConnections, restoreProcessEnv } from '@erp/db/testing';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import {
  defineNotificationKind,
  getKind,
  notificationKinds,
} from '../../src/notifications/kinds.ts';
import { hasNotificationText, notificationText } from '../../src/notifications/text.ts';
import { vapidConfig } from '../../src/notifications/vapid.ts';
import { setVapid } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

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

  it.each([
    ['screens.share.rights_changed', /rights or the set-up.*was not sent.*Share it again/],
    ['screens.share.not_sent', /Some or all of the mails/],
  ])('defines %s for the inbox only, leading to own shares, with its four texts', (key, body) => {
    const kind = getKind(key);
    expect(kind).toMatchObject({
      key,
      feature: 'assistant.share',
      defaults: { inbox: true, email: 'off', push: false },
      titleKey: `${key}.title`,
      bodyKey: `${key}.body`,
    });
    expect(kind?.link?.({ id: '', kind: '', typeId: null, recordId: null, subject: {} })).toBe(
      '/settings/shared',
    );
    expect(kind?.authorText).toBeFalsy();
    for (const suffix of ['title', 'title.noRecord', 'body', 'label']) {
      // No address, title or reason: the texts take no value.
      expect(notificationText(`${key}.${suffix}`), suffix).not.toMatch(/[{}@]/);
    }
    expect(notificationText(`${key}.body`)).toMatch(body);
  });

  it.each(['intake.finished', 'intake.failed'])(
    'defines %s for the inbox only, with four texts that hold no value and fit an undo too',
    (key) => {
      const kind = getKind(key);
      expect(kind).toMatchObject({
        key,
        feature: 'intake.core',
        defaults: { inbox: true, email: 'off', push: false },
        titleKey: `${key}.title`,
        bodyKey: `${key}.body`,
      });
      expect(kind?.authorText).toBeFalsy();
      for (const suffix of ['title', 'title.noRecord', 'body', 'label']) {
        expect(notificationText(`${key}.${suffix}`), suffix).not.toMatch(/[{}]/);
      }
      expect(notificationText(`${key}.body`)).toMatch(/or taking them back/);
    },
  );

  it('claims of no share more than is known about its mails', () => {
    const text = (key: string) => notificationText(`screens.share.${key}`);
    // `not_sent` also counts a mail that may be out (`unconfirmed`), so no text says of every
    // missing mail that it was not sent, and the body asks to look before sharing again.
    for (const part of ['title', 'title.noRecord']) {
      expect(text(`not_sent.${part}`), part).toBe('Not every mail of your share is confirmed');
    }
    expect(text('not_sent.body')).toMatch(
      /did not go out, or we do not know whether they did\. Look at each address before you share it again\./,
    );
    expect(text('not_sent.label')).toBe('Shares whose mails did not all go out for certain');
    // A copy can be stopped between two addresses: no text says that nobody got it.
    for (const part of ['title', 'title.noRecord']) {
      expect(text(`rights_changed.${part}`), part).toBe(
        'Your shared copy was not sent to everyone',
      );
    }
    // It also comes when only the set-up was published anew.
    expect(text('rights_changed.label')).toBe(
      'Shared copies not sent because my rights or the set-up of the workspace changed',
    );
    expect(text('rights_changed.body')).toMatch(/a mail that had not gone out yet was not sent/);
    expect(text('rights_changed.body')).toMatch(/with those who do not have it/);
    expect(text('rights_changed.body')).not.toMatch(/the copy was not sent|nobody/i);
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

  it('fills {record}, {actor}, {count} and {day} and leaves other braces alone', async () => {
    vi.resetModules();
    vi.doMock('../../src/notifications/locales/en.json', () => ({
      default: {
        'x.title': '{actor} changed {record} and {count} more; {other} stays',
        'x.day': 'until {day}',
      },
    }));
    const { notificationText: fresh } = await import('../../src/notifications/text.ts');
    expect(fresh('x.title', 'en', { actor: 'Ana', record: 'Order 7', count: 2 })).toBe(
      'Ana changed Order 7 and 2 more; {other} stays',
    );
    expect(fresh('x.title', 'en', { actor: 'Ana' })).toBe(
      'Ana changed {record} and {count} more; {other} stays',
    );
    expect(fresh('x.day', 'en', { day: '2027-01-08' })).toBe('until 2027-01-08');
    expect(fresh('x.day')).toBe('until {day}');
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
