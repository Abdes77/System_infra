// The actions of `/alerts` on the real client of `src/api.ts` (track TUI19, board order 160):
// the request is really sent, with its path and input, and its success is said.
import { afterEach, describe, expect, it } from 'vitest';
import {
  type Answers,
  button,
  click,
  dialog,
  dialogs,
  endCase,
  field,
  loadStaff,
  refusal,
  renderStaffOverFetch,
  tx,
  type,
  until,
} from './care-support';

let page: Awaited<ReturnType<typeof renderStaffOverFetch>> | null = null;

// Loading the console takes seconds on a cold start; they are not the first case's.
await loadStaff('/alerts?id=a1');

afterEach(async () => {
  await endCase();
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

async function open(address: string, answers: Answers = {}) {
  page = await renderStaffOverFetch(
    address,
    {
      'alerts.list': { items: [ALERT], nextCursor: null },
      'alerts.acknowledge': { ...ALERT, acknowledgedAt: '2026-12-23T11:00:00.000Z' },
      'isolation.checks': { items: [] },
      'isolation.run': CHECK,
      ...answers,
    },
    ['fleet.read', 'alerts.manage'],
  );
  // The page is a chunk of its own.
  await until(() => {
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
    await until(() => {
      expect(said()).toContain(tx('alerts.acknowledged'));
    });
    expect(sent('alerts/acknowledge')).toEqual([
      { method: 'POST', path: 'alerts/acknowledge', input: { id: 'a1' } },
    ]);
  });

  const PAID = {
    ...ALERT,
    rule: 'billing_unattached',
    code: 'billing_unattached',
    params: { tenantId: 'none', subscriptionId: 'sub_2', invoiceId: 'in_7', reason: 'other' },
    resolvable: true,
  };
  const FIGURES = {
    states: { ok: 1, watch: 0, bad: 0, unknown: 0 },
    oldestRefresh: null,
    openAlerts: { critical: 0, warning: 1, info: 0 },
    lastIsolationCheck: null,
  };
  /** Opens the question at the alert, types and sends. */
  async function closeWith(host: HTMLElement, note: string) {
    await click(button(host, tx('alerts.close.button')));
    await type(field(dialog(), tx('alerts.close.note')), note);
    await click(button(dialog(), tx('alerts.close.confirm')));
  }

  it('sends the closing with the trimmed note, says it, and reads list and count again', async () => {
    const { host, sent, staff } = await open('/alerts?id=a1', {
      'alerts.list': { items: [PAID], nextCursor: null },
      'fleet.overview': FIGURES,
    });
    const closed = {
      ...PAID,
      resolvable: false,
      resolvedAt: '2026-12-23T11:00:00.000Z',
      params: { ...PAID.params, resolvedBy: 'staff' },
    };
    staff.answers['alerts.resolve'] = () => {
      staff.answers['alerts.list'] = {
        items: [
          { ...closed, closedBy: { staffId: 'staff-1', name: 'Ada', note: 'Refunded in_7' } },
        ],
        nextCursor: null,
      };
      return closed;
    };
    await until(() => {
      expect(sent('fleet/overview')).toHaveLength(1);
    });
    expect(sent('alerts/list')).toHaveLength(1);
    await closeWith(host, '  Refunded in_7 ');
    await until(() => {
      expect(said()).toContain(tx('alerts.close.done'));
      expect(host.querySelector('[data-slot="close-note"]')?.textContent).toContain(
        'Refunded in_7',
      );
    });
    expect(sent('alerts/resolve')).toEqual([
      { method: 'POST', path: 'alerts/resolve', input: { id: 'a1', note: 'Refunded in_7' } },
    ]);
    expect(dialogs()).toBe(0);
    expect(sent('alerts/list')).toHaveLength(2);
    expect(sent('fleet/overview')).toHaveLength(2);
  });

  it('says a 409 of the closing in the question, and reads list and count again', async () => {
    const { host, sent } = await open('/alerts?id=a1', {
      'alerts.list': { items: [PAID], nextCursor: null },
      'fleet.overview': FIGURES,
      'alerts.resolve': refusal('CONFLICT', { reason: 'already_resolved' }),
    });
    await until(() => {
      expect(sent('fleet/overview')).toHaveLength(1);
    });
    await closeWith(host, 'Refunded in_7');
    await until(() => {
      expect(dialog().querySelector('[role="alert"]')?.textContent).toBe(
        tx('alerts.close.issue.already_resolved'),
      );
      expect(sent('alerts/list')).toHaveLength(2);
      expect(sent('fleet/overview')).toHaveLength(2);
    });
    expect(sent('alerts/resolve')).toHaveLength(1);
    expect(button(dialog(), tx('alerts.close.confirm')).disabled).toBe(true);
    expect(said()).not.toContain(tx('alerts.close.done'));
  });

  it('sends the isolation check and says what it found', async () => {
    const { host, sent } = await open('/alerts');
    await click(button(host, tx('alerts.check.run')));
    expect(sent('isolation/run')).toEqual([]);
    await click(button(dialog(), tx('alerts.check.askConfirm')));
    const start = tx('alerts.check.ranWell', { found: '' }).split(':')[0] as string;
    await until(() => {
      expect(said()).toContain(start);
    });
    expect(sent('isolation/run')).toEqual([
      { method: 'POST', path: 'isolation/run', input: undefined },
    ]);
  });
});
