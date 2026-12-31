// The focus of the care pages when the button that had it goes away (track TUI19, QU19.14): "Try
// again" of an old answer, "Load more" on the last page, "Show every customer" of an empty choice.
// One place holds it, `views/care/keep-focus.tsx`; here are its rules and each page that uses it, by
// the page's address against the faked staff API. An action of an upgrade that goes away with a
// newer state is in `waves-control.test.tsx`, "Load more" of the change sets in
// `change-sets.test.tsx`, "Acknowledge" below.
import type { AlertEntry, RolloutDetail, RolloutTargetEntry } from '@erp/api-contract-admin';
import { act, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LoadMore, useKeepFocus } from '../src/views/care/keep-focus';
import {
  type Answers,
  button,
  buttonsIn,
  click,
  endCase,
  loadStaff,
  mount,
  refusal,
  renderStaff,
  settle,
  staffApi,
  tx,
  until,
} from './care-support';

vi.mock('@orpc/client', async () => (await import('./care-support')).orpcMock);

let page: { unmount: () => Promise<void> } | null = null;
// Loading the console takes seconds on a cold start; they are not the first case's.
await loadStaff('/alerts');

afterEach(async () => {
  await endCase();
  page = null;
});

const AT = '2026-12-23T10:00:00.000Z';
const OWNER = [
  'tenants.read',
  'fleet.read',
  'alerts.manage',
  'templates.read',
  'upgrades.run',
  'jobs.read',
];

const alertOf = (id: string, more: Partial<AlertEntry> = {}): AlertEntry => ({
  id,
  key: id,
  rule: 'jobs_failing',
  severity: 'warning',
  code: 'jobs_failing',
  subjectKind: 'platform',
  subjectId: null,
  params: { open: 21 },
  firstSeenAt: AT,
  lastSeenAt: AT,
  resolvedAt: null,
  acknowledgedAt: null,
  acknowledgedBy: null,
  notifiedAt: null,
  title: `Title ${id}`,
  body: `Body ${id}`,
  ...more,
});

const rolloutOf = (id: string, more: Partial<RolloutDetail> = {}): RolloutDetail => ({
  id,
  templateId: '11111111-1111-4111-8111-111111111111',
  targetVersion: 3,
  state: 'done',
  selector: {},
  waveSizes: [10],
  observeMinutes: 30,
  maxFailures: 0,
  errorThreshold: 5,
  currentWave: 1,
  waveDoneAt: AT,
  pauseReason: null,
  note: null,
  createdBy: 'staff-1',
  createdAt: AT,
  plannedAt: AT,
  startedAt: AT,
  finishedAt: AT,
  counts: {
    pending: 0,
    planned: 0,
    blocked: 0,
    skipped: 0,
    applying: 0,
    applied: 2,
    failed: 0,
    rolled_back: 0,
  },
  waves: [{ wave: 1, size: 2, applied: 2, failed: 0, doneAt: AT, gate: { ok: true, reasons: [] } }],
  ...more,
});

const targetOf = (n: number): RolloutTargetEntry => ({
  tenantId: `t-${n}`,
  name: `Customer ${n}`,
  subdomain: `c${n}`,
  wave: 1,
  state: 'applied',
  fromVersion: 2,
  summary: null,
  issues: [],
  errorCode: null,
  errorMessage: null,
  appliedAt: AT,
});

/** Two pages of a list: `first` with a cursor, then `second` without one. */
const pages =
  (first: unknown[], second: unknown[]) =>
  ({ cursor }: { cursor?: string }) =>
    cursor ? { items: second, nextCursor: null } : { items: first, nextCursor: 'next' };

async function visit(address: string, answers: Answers = {}) {
  const staff = staffApi(
    {
      'alerts.list': { items: [alertOf('a1')], nextCursor: null },
      'isolation.checks': { items: [], nextCursor: null },
      'rollouts.list': { items: [rolloutOf('r1')], nextCursor: null },
      'rollouts.get': rolloutOf('r1'),
      'rollouts.targets': { items: [targetOf(1)], nextCursor: null },
      'templates.list': { templates: [] },
      ...answers,
    },
    OWNER,
  );
  const drawn = await renderStaff(address);
  page = drawn;
  await until(() => expect(drawn.host.querySelector('[data-care-page]')).not.toBeNull());
  await settle();
  return { ...drawn, staff };
}

const at = () => document.activeElement;
const find = (selector: string) => document.querySelector(selector);

/** Every read of `keys` fails once more, then the page is read again and answers as before. */
async function goStale(
  { client, staff }: Awaited<ReturnType<typeof visit>>,
  key: string,
  names: string[],
) {
  const before = names.map((name) => staff.answers[name]);
  for (const name of names) staff.answers[name] = refusal('INTERNAL');
  await act(async () => client.invalidateQueries({ queryKey: [key] }));
  await until(() => expect(find('[data-slot="stale"][role="alert"]')).not.toBeNull());
  names.forEach((name, i) => {
    staff.answers[name] = before[i];
  });
}

describe('"Try again" of an old answer', () => {
  it('of the alerts leaves the focus at the list', async () => {
    const drawn = await visit('/alerts');
    await until(() => expect(find('[data-alert="a1"]')).not.toBeNull());
    await goStale(drawn, 'alerts', ['alerts.list']);
    await click(button(find('[data-slot="stale"]') as Element, tx('pageParts.retry')));
    await until(() => expect(find('[data-slot="stale"]')).toBeNull());
    expect(at()).not.toBe(document.body);
    expect(at()?.contains(find('[data-alert="a1"]'))).toBe(true);
  });

  it('of an upgrade leaves it at the title, of its customers at their part', async () => {
    const drawn = await visit('/upgrades/waves/r1');
    await until(() => expect(find('[data-target="t-1"]')).not.toBeNull());
    await goStale(drawn, 'rollouts', ['rollouts.get']);
    await click(button(find('[data-slot="stale"][role="alert"]') as Element, 'Try again'));
    await until(() => expect(find('[data-slot="stale"][role="alert"]')).toBeNull());
    expect(at()).toBe(find('[data-slot="page-title"]'));

    await goStale(drawn, 'rollouts', ['rollouts.targets']);
    await click(button(find('[data-slot="stale"][role="alert"]') as Element, 'Try again'));
    await until(() => expect(find('[data-slot="stale"][role="alert"]')).toBeNull());
    expect(at()).toBe(find('[aria-labelledby="wave-targets-title"]'));
  });
});

describe('"Load more" on the last page', () => {
  it('of the alerts goes on at the first new one', async () => {
    await visit('/alerts', { 'alerts.list': pages([alertOf('a1')], [alertOf('a2')]) });
    await until(() => expect(find('[data-alert="a1"]')).not.toBeNull());
    await click(button(document.body, tx('alerts.more')));
    await until(() => expect(buttonsIn(document.body, tx('alerts.more'))).toHaveLength(0));
    expect(at()).toBe(find('[data-alert="a2"] button'));
  });

  it('of the upgrades in waves goes on at the first new one', async () => {
    await visit('/upgrades/waves', {
      'rollouts.list': pages([rolloutOf('r1')], [rolloutOf('r2'), rolloutOf('r3')]),
    });
    await until(() => expect(find('[data-rollout="r1"]')).not.toBeNull());
    await click(button(document.body, tx('waves.more')));
    await until(() => expect(buttonsIn(document.body, tx('waves.more'))).toHaveLength(0));
    expect(at()).toBe(find('[data-rollout="r2"] a'));
  });

  it('of the customers of an upgrade goes on at the first new one', async () => {
    await visit('/upgrades/waves/r1', {
      'rollouts.targets': pages([targetOf(1)], [targetOf(2), targetOf(3)]),
    });
    await until(() => expect(find('[data-target="t-1"]')).not.toBeNull());
    await click(button(document.body, tx('waves.more')));
    await until(() => expect(buttonsIn(document.body, tx('waves.more'))).toHaveLength(0));
    expect(at()).toBe(find('[data-target="t-2"]'));
  });

  it('of the customers to take back from goes on at the first new one', async () => {
    await visit('/upgrades/waves/r1', {
      'rollouts.targets': ({ state, cursor }: { state?: string; cursor?: string }) =>
        state === undefined
          ? { items: [], nextCursor: null }
          : pages([targetOf(1)], [targetOf(2)])({ cursor }),
    });
    await until(() => expect(find('[data-slot="take-back"]')).not.toBeNull());
    const boxes = () => document.querySelectorAll('[data-slot="take-back"] [role="checkbox"]');
    await click(find('[data-slot="take-back"] input[value="chosen"]') as HTMLElement);
    await until(() => expect(boxes()).toHaveLength(1));
    await click(button(document.body, tx('wavesRun.takeBack.more')));
    await until(() => expect(boxes()).toHaveLength(2));
    expect(buttonsIn(document.body, tx('wavesRun.takeBack.more'))).toHaveLength(0);
    expect(at()).toBe(boxes()[1]);
  });
});

describe('the way out of an empty choice', () => {
  it('"Show every customer" leaves the focus at the list', async () => {
    await visit('/upgrades/waves/r1?state=failed', {
      'rollouts.targets': ({ state }: { state?: string }) => ({
        items: state === 'failed' ? [] : [targetOf(1)],
        nextCursor: null,
      }),
    });
    await until(() => expect(document.body.textContent).toContain(tx('wave.targets.showAll')));
    await click(button(document.body, tx('wave.targets.showAll')));
    await until(() => expect(find('[data-target="t-1"]')).not.toBeNull());
    expect(at()).not.toBe(document.body);
    expect(at()?.contains(find('[data-target="t-1"]'))).toBe(true);
    // The list, not the whole page.
    expect(at()?.contains(find('[data-slot="wave-state"]'))).toBe(false);
  });

  it.each([
    ['/alerts?state=resolved', 'alerts.empty.showOpen', '[data-alert="a1"]'],
    ['/upgrades/waves?state=paused', 'waves.empty.showAll', '[data-rollout="r1"]'],
  ])('of %s does so too', async (address, name, entry) => {
    const none =
      (items: unknown[]) =>
      ({ state }: { state?: string }) => ({
        items: state === 'resolved' || state === 'paused' ? [] : items,
        nextCursor: null,
      });
    await visit(address, {
      'alerts.list': none([alertOf('a1')]),
      'rollouts.list': none([rolloutOf('r1')]),
    });
    await until(() => expect(document.body.textContent).toContain(tx(name)));
    await click(button(document.body, tx(name)));
    await until(() => expect(find(entry)).not.toBeNull());
    expect(at()).not.toBe(document.body);
    expect(at()?.contains(find(entry))).toBe(true);
  });
});

it('"Acknowledge" leaves the focus at its alert', async () => {
  const drawn = await visit('/alerts');
  await until(() => expect(find('[data-alert="a1"]')).not.toBeNull());
  drawn.staff.answers['alerts.acknowledge'] = () => {
    const taken = alertOf('a1', { acknowledgedAt: AT, acknowledgedBy: 'staff-1' });
    drawn.staff.answers['alerts.list'] = { items: [taken], nextCursor: null };
    return taken;
  };
  const toggle = find('[data-alert="a1"] button') as HTMLButtonElement;
  await click(toggle);
  await click(button(document.body, tx('alerts.acknowledge')));
  await until(() => expect(buttonsIn(document.body, tx('alerts.acknowledge'))).toHaveLength(0));
  expect(at()).toBe(toggle);
});

describe('useKeepFocus and LoadMore', () => {
  /** A title, a part with a button that goes away at its click, and a dialog drawn elsewhere. */
  function Part({ elsewhere }: { elsewhere?: Element }) {
    const [gone, setGone] = useState(false);
    const keepFocus = useKeepFocus();
    const act = (
      <button type="button" onClick={() => setGone(true)}>
        Act
      </button>
    );
    return (
      <>
        <h1 data-slot="page-title" tabIndex={-1}>
          Title
        </h1>
        <div {...keepFocus}>
          <p>Part</p>
          {gone ? null : elsewhere ? createPortal(act, elsewhere) : act}
        </div>
      </>
    );
  }

  it('gives the focus to the title when nothing around the button takes it', async () => {
    page = await mount(<Part />);
    await click(button(document.body, 'Act'));
    expect(at()).toBe(find('[data-slot="page-title"]'));
  });

  it('counts a button that stays and is disabled as gone, and one that has the focus still as not', async () => {
    function Pager() {
      const [left, setLeft] = useState(2);
      const keepFocus = useKeepFocus();
      return (
        <section {...keepFocus} tabIndex={-1} data-slot="part">
          <button type="button" disabled={left === 0} onClick={() => setLeft(left - 1)}>
            Next
          </button>
        </section>
      );
    }
    page = await mount(<Pager />);
    await click(button(document.body, 'Next'));
    expect(at()).toBe(button(document.body, 'Next'));
    await click(button(document.body, 'Next'));
    expect(at()).toBe(find('[data-slot="part"]'));
  });

  it('leaves alone what had the focus in a dialog, which gives it back itself', async () => {
    const elsewhere = document.createElement('div');
    document.body.append(elsewhere);
    page = await mount(<Part elsewhere={elsewhere} />);
    await click(button(document.body, 'Act'));
    expect(at()).toBe(document.body);
    elsewhere.remove();
  });

  it('stays at the end of the list when a refresh takes "Load more" away', async () => {
    let refresh = () => {};
    function List() {
      const [last, setLast] = useState(false);
      const rows = useRef<HTMLUListElement>(null);
      refresh = () => setLast(true);
      return (
        <>
          <ul ref={rows}>
            {[0, 1, 2].map((i) => (
              <li key={i} data-row={i} tabIndex={-1} />
            ))}
          </ul>
          <LoadMore
            more={last ? null : { busy: false, failed: false, onLoad: () => undefined }}
            label="More"
            failed="Failed"
            rows={rows}
          />
        </>
      );
    }
    page = await mount(<List />);
    await act(async () => button(document.body, 'More').focus());
    await act(async () => refresh());
    expect(at()).toBe(find('[data-row="2"]'));
  });

  it('counts from the last click, and does not move a focus that is elsewhere', async () => {
    const turns: (() => void)[] = [];
    function List() {
      const [pagesRead, setPagesRead] = useState(1);
      const rows = useRef<HTMLUListElement>(null);
      return (
        <>
          <input aria-label="Other" />
          <ul ref={rows}>
            {Array.from({ length: pagesRead * 2 }, (_, i) => (
              <li key={i} data-row={i} tabIndex={-1} />
            ))}
          </ul>
          <LoadMore
            more={
              pagesRead === 3
                ? null
                : {
                    busy: false,
                    failed: false,
                    onLoad: () => turns.push(() => setPagesRead(pagesRead + 1)),
                  }
            }
            label="More"
            failed="Failed"
            rows={rows}
          />
        </>
      );
    }
    const answer = () => act(async () => turns.shift()?.());
    page = await mount(<List />);
    await click(button(document.body, 'More'));
    await answer();
    // The button stands: it keeps the focus.
    expect(at()).toBe(button(document.body, 'More'));
    await click(button(document.body, 'More'));
    await answer();
    expect(at()).toBe(find('[data-row="4"]'));

    await page.unmount();
    page = await mount(<List />);
    for (let i = 0; i < 2; i++) {
      await click(button(document.body, 'More'));
      const other = find('input') as HTMLInputElement;
      await act(async () => other.focus());
      await answer();
      expect(at()).toBe(other);
    }
  });
});
