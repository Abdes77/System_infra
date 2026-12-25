// The staff alert `oauth_client_refused` (repairs 7 of chain F): one alert and one mail per
// connector whose vendor refuses the platform's own OAuth client, gone two hours after the last
// refusal. The refusals are planted in a year no other file uses; the note itself is called as the
// client role does, for a connector of this file.
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { readFakeInboxSince } from '@erp/server/adapters';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { evaluateRules } from '../../src/fleet/alerts.ts';
import {
  OAUTH_CLIENT_REFUSED_RULE,
  OAUTH_REFUSAL_UNLISTED_RULE,
  OAUTH_VENDOR_AWAY_RULE,
} from '../../src/fleet/oauth-rules.ts';
import { alertText } from '../../src/fleet/text.ts';

const SUFFIX = newId().replaceAll('-', '').slice(-10);
const NOW = new Date(
  `${3000 + (Number.parseInt(SUFFIX.slice(0, 6), 16) % 700)}-06-10T12:00:00.000Z`,
);
const MAIL = `oauth-rules-${SUFFIX}@example.test`;
const NOTED = `noted_${SUFFIX}`;
const PLANTED = ['google_calendar', 'microsoft_calendar'];

const sql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
const clean = () =>
  sql('delete from platform.oauth_client_refusals where connector = any($1::text[])', [
    [NOTED, ...PLANTED],
  ]);

beforeAll(clean);
afterAll(async () => {
  await clean();
  await sql('delete from platform.alerts where rule = $1 and first_seen_at > $2::timestamptz', [
    OAUTH_CLIENT_REFUSED_RULE.code,
    '2900-01-01T00:00:00Z',
  ]);
});

describe('oauth_client_refused', () => {
  it('opens and mails one alert per connector, and resolves it two hours after the last', async () => {
    const since = Date.now();
    const run = (now: Date) =>
      evaluateRules({
        rules: [OAUTH_CLIENT_REFUSED_RULE],
        now,
        includePlatform: true,
        deps: { env: { ALERT_EMAILS: MAIL } },
      });
    expect(await OAUTH_CLIENT_REFUSED_RULE.evaluate({ now: NOW })).toEqual([]);
    for (const connector of PLANTED) {
      await sql(
        `insert into platform.oauth_client_refusals (connector, code, refused_at)
         values ($1, 'oauth_invalid_client', $2::timestamptz)
         on conflict (connector) do update set refused_at = excluded.refused_at`,
        [connector, NOW.toISOString()],
      );
    }
    expect(await run(later(1))).toMatchObject({ opened: 2, emailed: 2 });
    expect(await readFakeInboxSince(MAIL, since)).toHaveLength(2);
    expect(await run(later(119))).toMatchObject({ opened: 0, updated: 2, emailed: 0 });
    // A refresh that worked since ends it at once.
    await sql(
      `insert into platform.oauth_refresh_outcomes values ('google_calendar', 'refreshed', $1::timestamptz)
       on conflict (connector, outcome) do update set seen_at = excluded.seen_at`,
      [later(118).toISOString()],
    );
    expect(await run(later(119))).toMatchObject({ opened: 0, resolved: 1 });
    await sql(`delete from platform.oauth_refresh_outcomes where seen_at > '2900-01-01'`);
    expect(await run(later(121))).toMatchObject({ opened: 0, resolved: 1 });

    const params = { connector: 'google_calendar', code: 'oauth_invalid_client' };
    const { title, body } = alertText('oauth_client_refused', params);
    expect(`${title} ${body}`).not.toMatch(/\{\{/);
    for (const part of Object.values(params)) expect(body).toContain(part);
  });

  it('names a code nobody listed to staff, one alert per connector and code', async () => {
    const wipe = () =>
      sql(`delete from platform.oauth_refresh_outcomes where seen_at > '2900-01-01'`);
    await wipe();
    for (const outcome of ['refreshed', 'oauth_admin_policy_enforced', 'http_403']) {
      await sql(
        `insert into platform.oauth_refresh_outcomes values ('google_calendar', $1, $2::timestamptz)
         on conflict (connector, outcome) do update set seen_at = excluded.seen_at`,
        [outcome, NOW.toISOString()],
      );
    }
    const found = await OAUTH_REFUSAL_UNLISTED_RULE.evaluate({ now: later(1) });
    expect(found.map((c) => c.key)).toEqual([
      'oauth_refusal_unlisted:google_calendar:http_403',
      'oauth_refusal_unlisted:google_calendar:oauth_admin_policy_enforced',
    ]);
    expect(await OAUTH_REFUSAL_UNLISTED_RULE.evaluate({ now: later(121) })).toEqual([]);
    const { body } = alertText('oauth_refusal_unlisted', found[1]?.params ?? {});
    expect(body).toContain('oauth_admin_policy_enforced');
    expect(body).not.toMatch(/\{\{/);
    await wipe();
  });

  /** The outcomes of the vendor of `google_calendar`, by the minute they were seen; none else. */
  const seen = async (outcomes: Record<string, number>) => {
    await sql(`delete from platform.oauth_refresh_outcomes where seen_at > '2900-01-01'`);
    for (const [outcome, minute] of Object.entries(outcomes)) {
      await sql(
        `insert into platform.oauth_refresh_outcomes values ('google_calendar', $1, $2::timestamptz)
         on conflict (connector, outcome) do update set seen_at = excluded.seen_at`,
        [outcome, later(minute).toISOString()],
      );
    }
  };

  it('warns that a vendor is away, until two hours after the last word or the first yes', async () => {
    const found = (minute: number) => OAUTH_VENDOR_AWAY_RULE.evaluate({ now: later(minute) });
    await seen({ refreshed: -60, vendor_away: 0 });
    const [alert, ...more] = await found(119);
    expect(more).toEqual([]);
    expect(alert).toEqual({
      key: 'oauth_vendor_away:google_calendar',
      subjectId: null,
      params: { connector: 'google_calendar' },
    });
    expect(await OAUTH_REFUSAL_UNLISTED_RULE.evaluate({ now: later(1) })).toEqual([]);
    expect(await found(121)).toEqual([]);
    await seen({ vendor_away: 0, refreshed: 5 });
    expect(await found(6)).toEqual([]);
    const { title, body } = alertText('oauth_vendor_away', alert?.params ?? {});
    expect(`${title} ${body}`).not.toMatch(/\{\{/);
    await seen({});
  });

  it('stands while a marked connection is still refused: from one question to the next', async () => {
    // What the cases before noted.
    await clean();
    await seen({ marked_http_403: 0, http_403: -60, marked_ours_http_401: 0 });
    for (const minute of [1, 25 * 60]) {
      const now = later(minute);
      expect((await OAUTH_REFUSAL_UNLISTED_RULE.evaluate({ now })).map((a) => a.params)).toEqual([
        { connector: 'google_calendar', code: 'http_403' },
      ]);
      expect((await OAUTH_CLIENT_REFUSED_RULE.evaluate({ now })).map((a) => a.params)).toEqual([
        { connector: 'google_calendar', code: 'http_401' },
      ]);
    }
    const now = later(27 * 60);
    expect(await OAUTH_REFUSAL_UNLISTED_RULE.evaluate({ now })).toEqual([]);
    expect(await OAUTH_CLIENT_REFUSED_RULE.evaluate({ now })).toEqual([]);
    await seen({});
  });

  it('the client role notes a refusal through the function only, one row per connector', async () => {
    const rows = () =>
      sql('select code from platform.oauth_client_refusals where connector = $1', [NOTED]);
    await platformApi().oauth_client_refusal_note(NOTED, 'oauth_invalid_client');
    await platformApi().oauth_client_refusal_note(NOTED, 'oauth_invalid_client');
    expect(await rows()).toEqual([{ code: 'oauth_invalid_client' }]);
    await platformApi().oauth_client_refusal_note(NOTED, 'http_401');
    expect(await rows()).toEqual([{ code: 'http_401' }]);
    await expect(platformApi().oauth_client_refusal_note('A tenant!', 'x')).rejects.toThrow();
    for (const statement of [
      'select 1 from platform.oauth_client_refusals',
      `insert into platform.oauth_client_refusals (connector, code) values ('x', 'y')`,
      'update platform.oauth_client_refusals set code = code',
      'delete from platform.oauth_client_refusals',
    ]) {
      const code = await withConn('client', 'platform', (c) =>
        c.query(statement).then(
          () => null,
          (error: { code?: string }) => error.code,
        ),
      );
      expect(code, statement).toBe('42501');
    }
  });
});
