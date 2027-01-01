// Calls Microsoft Graph through the gate with an access token, reading only: `list_calendars`,
// then `free_busy` of the default calendar for a week. Run with
// `MICROSOFT_CALENDAR_LIVE_TOKEN=... pnpm test:live schedule-microsoft`; skipped without it
// (docs/HUMAN_TODO.md, item 12.TSCH2-2).
import { writeSync } from 'node:fs';
import { egressFromEnv } from '@erp/egress';
import { describe, expect, it } from 'vitest';
import { MICROSOFT_GRAPH_HOST, microsoftCalendar, policyFor } from '../../src/connectors/index.ts';

const token = process.env.MICROSOFT_CALENDAR_LIVE_TOKEN;
if (!token) {
  writeSync(2, 'live schedule-microsoft: skipped, MICROSOFT_CALENDAR_LIVE_TOKEN is not set\n');
}

async function run(operation: string, input: Record<string, unknown>) {
  const op = microsoftCalendar.operations.find((o) => o.key === operation);
  if (!op) throw new Error(`${operation} missing`);
  const { policy: extra, ...req } = op.build(
    { host: MICROSOFT_GRAPH_HOST, settings: {} },
    input as never,
  );
  const res = await egressFromEnv().request(
    { ...req, secrets: { oauthAccessToken: token as string } },
    { ...policyFor(microsoftCalendar, {}), ...extra },
  );
  // Before `read`: a refusal of Graph is shown as its status, not as an unread answer.
  expect(res.status).toBe(200);
  return op.read(res);
}

describe.skipIf(!token)('live schedule-microsoft', () => {
  it('lists the calendars and reads the busy times of a week', async () => {
    const { calendars } = await run('list_calendars', {});
    expect(calendars).toContainEqual(expect.objectContaining({ id: 'default', primary: true }));

    const now = Date.now();
    const page = await run('free_busy', {
      calendarId: 'default',
      timeMin: new Date(now).toISOString(),
      timeMax: new Date(now + 7 * 86_400_000).toISOString(),
    });
    for (const item of page.events as { event: object; id: string | null; own: boolean }[]) {
      // `free_busy` answers the event's times, its id and the platform's mark; nothing else.
      expect(Object.keys(item).sort()).toEqual(['event', 'id', 'own']);
      expect(['busy', 'tentative', 'free']).toContain((item.event as { status: string }).status);
    }
  });
});
