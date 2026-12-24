// The two actions of `/alerts` on the real client of `src/api.ts` (track TUI19, board order 160):
// the request is really sent, with its path and input, and its success is said.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { button, click, dialog, renderStaffOverFetch, settle, tx } from './care-support';

let page: Awaited<ReturnType<typeof renderStaffOverFetch>> | null = null;

afterEach(async () => {
  await page?.unmount();
  page = null;
});

const ALERT = {
  id: 'a1',
  key: 'jobs_failing:a1',
  rule: 'jobs_failing',
  severity: 'warning',
  code: 'jobs_failing',
  subjectKind: 'platform',
  subjectId: null,
  params: {},
  firstSeenAt: '2026-12-20T08:00:00.000Z',
  lastSeenAt: '2026-12-23T09:30:00.000Z',
  resolvedAt: null,
  acknowledgedAt: null,
  acknowledgedBy: null,
  notifiedAt: null,
  title: 'Title a1',
  body: 'Body a1',
};
const CHECK = {
  id: 'k1',
  checkedAt: '2026-12-23T10:00:00.000Z',
  ok: true,
  durationMs: 1234,
  databases: [{ id: 'main', relations: 90, defects: [] }],
};

async function open(address: string) {
  page = await renderStaffOverFetch(
    address,
    {
      'alerts.list': { items: [ALERT], nextCursor: null },
      'alerts.acknowledge': { ...ALERT, acknowledgedAt: '2026-12-23T11:00:00.000Z' },
      'isolation.checks': { items: [] },
      'isolation.run': CHECK,
    },
    ['fleet.read', 'alerts.manage'],
  );
  // The page is a chunk of its own.
  await vi.waitFor(async () => {
    await settle(1);
    expect(page?.host.textContent).toContain('Title a1');
  });
  return page;
}

const said = () =>
  [...document.querySelectorAll('[role="status"], [role="alert"]')]
    .map((el) => el.textContent)
    .join('|');

describe('the actions of /alerts on the real client', () => {
  it('sends the acknowledgement of the alert and says that it was taken on', async () => {
    const { host, sent } = await open('/alerts?id=a1');
    await click(button(host, tx('alerts.acknowledge')));
    await vi.waitFor(async () => {
      await settle(1);
      expect(said()).toContain(tx('alerts.acknowledged'));
    });
    expect(sent('alerts/acknowledge')).toEqual([
      { method: 'POST', path: 'alerts/acknowledge', input: { id: 'a1' } },
    ]);
  });

  it('sends the isolation check and says what it found', async () => {
    const { host, sent } = await open('/alerts');
    await click(button(host, tx('alerts.check.run')));
    expect(sent('isolation/run')).toEqual([]);
    await click(button(dialog(), tx('alerts.check.askConfirm')));
    const start = tx('alerts.check.ranWell', { found: '' }).split(':')[0] as string;
    await vi.waitFor(async () => {
      await settle(1);
      expect(said()).toContain(start);
    });
    expect(sent('isolation/run')).toEqual([
      { method: 'POST', path: 'isolation/run', input: undefined },
    ]);
  });
});
