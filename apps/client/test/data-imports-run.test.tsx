// The run at work of an import (`useActiveRun`, TIMPSCS04), followed by the frame with a clock held in
// the hand: the pace, a hidden tab, a change of step, a reload, cancel, pause and go on, and the two
// shared keys read once when it ends.
import { act, createElement, useContext } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  button,
  click,
  conflict,
  en,
  failure,
  fake,
  findButton,
  handClock,
  hold,
  host,
  idOf,
  made,
  meOf,
  mount,
  projectOf,
  reset,
  runOf,
  said,
  settle,
  stepOf,
  tableOf,
  text,
  unmount,
  words,
} from './data-imports-fakes';

vi.mock('@orpc/client', async () => (await import('./data-imports-fakes')).orpc);

const SEARCH = `?project=${idOf(1)}`;
const RUN = idOf(9);
const lock = () => host.querySelector('[data-slot="import-lock"]');
const body = () => host.querySelector('[data-body]')?.textContent;
const asked = () => made('intake.runs.get').length;
const readOfBoth = () => [made('intake.projects.get').length, made('intake.plan.get').length];
const runNow = () => fake.projects[0]?.runs[0] as Record<string, unknown>;

let hand: ReturnType<typeof handClock>;
const steps = () => [stepOf('files').step, stepOf('match').step];
const open = (more = '') => mount(SEARCH + more, { steps: steps(), clock: hand.clock });

beforeEach(() => {
  reset();
  hand = handClock();
  fake.projects = [projectOf(1, { runs: [runOf(9, { state: 'running' })] })];
});
afterEach(async () => {
  await unmount();
  // Nothing is left that would ask on behalf of a page that is gone.
  expect(hand.waiting()).toBe(0);
  expect(hand.listeners()).toBe(0);
  vi.restoreAllMocks();
});

describe('the pace', () => {
  it('asks every 2 s, and every 10 s after a minute', async () => {
    await open();
    expect(asked()).toBe(0);
    await hand.pass(1_000);
    expect(asked()).toBe(0);
    await hand.pass(1_000);
    expect(asked()).toBe(1);
    expect(made('intake.runs.get')).toEqual([{ projectId: idOf(1), runId: RUN }]);
    await hand.pass(58_000);
    expect(asked()).toBe(30);
    await hand.pass(9_000);
    expect(asked()).toBe(30);
    await hand.pass(1_000);
    expect(asked()).toBe(31);
    await hand.pass(30_000);
    expect(asked()).toBe(34);
  });

  it('never asks twice at a time', async () => {
    await open();
    const release = hold('intake.runs.get');
    await hand.pass(20_000);
    expect(asked()).toBe(1);
    release();
    await settle();
    await hand.pass(2_000);
    expect(asked()).toBe(2);
  });

  it('is quick again once it stands differently', async () => {
    fake.projects = [projectOf(1, { runs: [runOf(9, { state: 'queued' })] })];
    await open();
    await hand.pass(70_000);
    runNow().state = 'running';
    await hand.pass(10_000);
    const before = asked();
    await hand.pass(4_000);
    expect(asked()).toBe(before + 2);
  });

  it('asks nothing while nothing is at work', async () => {
    fake.projects = [projectOf(1, { runs: [runOf(9)] })];
    await open();
    await hand.pass(60_000);
    expect(asked()).toBe(0);
    expect(hand.waiting()).toBe(0);
  });

  it('goes on after a failure of the moment', async () => {
    await open();
    fake.refusals['intake.runs.get'] = failure('INTERNAL_SERVER_ERROR');
    await hand.pass(4_000);
    expect(asked()).toBe(2);
    expect(lock()).not.toBeNull();
  });
});

describe('a hidden tab', () => {
  it('asks nothing while it is hidden, and at once when it is seen again', async () => {
    await open();
    await hand.pass(2_000);
    await hand.show(false);
    await hand.pass(300_000);
    expect(asked()).toBe(1);
    await hand.show(true);
    expect(asked()).toBe(2);
  });

  it('waits for no next one when it was hidden while an answer was on its way', async () => {
    await open();
    const release = hold('intake.runs.get');
    await hand.pass(2_000);
    await hand.show(false);
    release();
    await settle();
    expect(hand.waiting()).toBe(0);
    await hand.show(true);
    expect(asked()).toBe(2);
  });
});

describe('it goes on', () => {
  it('when the person changes the step, in the same pace', async () => {
    await open('&step=files');
    await hand.pass(2_000);
    await click(host.querySelectorAll('[data-slot="step-link"]')[1] as HTMLElement);
    expect(body()).toBe('body of match, run_active');
    await hand.pass(4_000);
    expect(asked()).toBe(3);
    // And its end is seen there.
    runNow().state = 'done';
    await hand.pass(2_000);
    expect(body()).toBe('body of match, free');
  });

  it('after a reload, from what the import says', async () => {
    await open();
    await hand.pass(2_000);
    hand = handClock();
    await open();
    expect(lock()?.textContent).toContain(words.kind.collect);
    await hand.pass(2_000);
    expect(asked()).toBe(2);
  });

  it('with a run a step has just started, once the import is read anew', async () => {
    fake.projects = [projectOf(1)];
    const { queryClient } = await open();
    expect(lock()).toBeNull();
    fake.projects[0]?.runs.unshift(runOf(9, { state: 'queued' }));
    await act(async () =>
      queryClient.invalidateQueries({ queryKey: ['intake', 'project', idOf(1)] }),
    );
    await settle();
    expect(body()).toBe('body of files, run_active');
    await hand.pass(2_000);
    expect(asked()).toBe(1);
  });
});

describe('its end', () => {
  it.each(['done', 'failed', 'cancelled'])('%s: reads both keys anew, once', async (state) => {
    await open();
    expect(readOfBoth()).toEqual([1, 1]);
    await hand.pass(4_000);
    expect(readOfBoth()).toEqual([1, 1]);
    Object.assign(runNow(), { state, errorCode: state === 'failed' ? 'no_source_read' : null });
    fake.projects[0] = { ...fake.projects[0], objects: [tableOf()] } as never;
    await hand.pass(2_000);
    expect(readOfBoth()).toEqual([2, 2]);
    expect(asked()).toBe(3);
    expect(lock()).toBeNull();
    expect(body()).toBe('body of files, free');
    const ended = host.querySelector('[data-slot="run-ended"]')?.textContent;
    const what = words.kind.collect;
    expect(ended).toContain(said(words.frame.ended, { what, state: words.doing[state] }));
    if (state === 'failed') expect(ended).toContain(words.code.no_source_read);
    await hand.pass(60_000);
    expect(readOfBoth()).toEqual([2, 2]);
    expect(asked()).toBe(3);
    expect(hand.waiting()).toBe(0);
  });

  it('keeps the lock until both are read', async () => {
    await open();
    runNow().state = 'done';
    const release = hold('intake.plan.get');
    await hand.pass(2_000);
    expect(readOfBoth()).toEqual([2, 2]);
    expect(body()).toBe('body of files, run_active');
    release();
    await settle();
    expect(body()).toBe('body of files, free');
  });

  it('is not taken back by an import that could not be read anew', async () => {
    await open();
    runNow().state = 'done';
    fake.refusals['intake.projects.get'] = failure('INTERNAL_SERVER_ERROR');
    await hand.pass(2_000);
    expect(lock()).toBeNull();
    expect(text()).toContain(words.refreshFailed);
    await click(button(en.common.tryAgain));
    expect(text()).not.toContain(words.refreshFailed);
    await hand.pass(10_000);
    expect(asked()).toBe(1);
  });

  it('is asked for at once when the import says so first', async () => {
    const { queryClient } = await open();
    runNow().state = 'done';
    await act(async () =>
      queryClient.invalidateQueries({ queryKey: ['intake', 'project', idOf(1)] }),
    );
    await settle();
    expect(asked()).toBe(1);
    expect(lock()).toBeNull();
    expect(readOfBoth()).toEqual([3, 2]);
  });

  it('is told, and the plan read, for one that ended before it was ever seen at work', async () => {
    fake.projects = [projectOf(1, { runs: [runOf(9)] })];
    const { queryClient } = await open();
    const readAnew = async () => {
      await act(async () =>
        queryClient.invalidateQueries({ queryKey: ['intake', 'project', idOf(1)], exact: true }),
      );
      await settle();
    };
    await readAnew();
    // The same newest one: nothing has ended since.
    expect(readOfBoth()).toEqual([2, 1]);
    expect(host.querySelector('[data-slot="run-ended"]')).toBeNull();
    fake.projects[0]?.runs.unshift(runOf(10, { kind: 'propose' }));
    await readAnew();
    expect(readOfBoth()).toEqual([3, 2]);
    expect(host.querySelector('[data-slot="run-ended"]')?.textContent).toBe(
      said(words.frame.ended, { what: words.kind.propose, state: words.doing.done }),
    );
    expect(body()).toBe('body of files, free');
    expect(asked()).toBe(0);
  });

  it('is not told of one that was never seen at work while the next one is', async () => {
    fake.projects = [projectOf(1)];
    const { queryClient } = await open();
    const readAnew = () =>
      act(async () => {
        void queryClient.invalidateQueries({
          queryKey: ['intake', 'project', idOf(1)],
          exact: true,
        });
      });
    fake.projects[0]?.runs.unshift(runOf(9));
    const release = hold('intake.plan.get');
    await readAnew();
    await settle();
    fake.projects[0]?.runs.unshift(runOf(10, { kind: 'propose', state: 'running' }));
    await readAnew();
    await settle();
    expect(body()).toBe('body of files, run_active');
    release();
    await settle();
    expect(body()).toBe('body of files, run_active');
    expect(host.querySelector('[data-slot="run-ended"]')).toBeNull();
  });

  it('leads to the not-found page when the import is gone', async () => {
    await open();
    fake.projects = [];
    await hand.pass(2_000);
    expect(text()).toContain(en.shell.notFoundTitle);
    await hand.pass(60_000);
    expect(asked()).toBe(1);
  });
});

describe('cancel, pause and go on', () => {
  it('cancels one at work, says so until it has ended, and asks on', async () => {
    await open();
    await click(button(words.frame.cancel));
    expect(made('intake.runs.cancel')).toEqual([{ projectId: idOf(1), runId: RUN }]);
    const stopping = button(words.frame.cancelling);
    expect(stopping.getAttribute('aria-disabled')).toBe('true');
    await click(stopping);
    expect(made('intake.runs.cancel')).toHaveLength(1);
    await hand.pass(2_000);
    expect(body()).toBe('body of files, run_active');
    runNow().state = 'cancelled';
    await hand.pass(2_000);
    expect(lock()).toBeNull();
    expect(text()).toContain(words.doing.cancelled);
    // The button took the focus with it.
    expect(document.activeElement?.textContent).toContain(words.doing.cancelled);
  });

  it('a paused one ends with its cancel, without another question', async () => {
    runNow().state = 'paused';
    await open();
    await click(button(words.frame.cancel));
    expect(asked()).toBe(0);
    expect(lock()).toBeNull();
    expect(readOfBoth()).toEqual([2, 2]);
  });

  it('takes a late answer about one that has ended for no word about the next one', async () => {
    await open();
    const release = hold('intake.runs.cancel');
    await click(button(words.frame.cancel));
    // It ends by itself while the answer is on its way, and another one begins.
    runNow().state = 'done';
    fake.projects[0]?.runs.unshift(runOf(10, { kind: 'propose', state: 'running' }));
    await hand.pass(2_000);
    const matching = said(words.locked.run_active.running, { what: words.kind.propose });
    expect(lock()?.textContent).toContain(matching);
    release();
    await settle();
    expect(lock()?.textContent).toContain(matching);
    expect(body()).toBe('body of files, run_active');
    await hand.pass(2_000);
    expect(made('intake.runs.get').at(-1)?.runId).toBe(idOf(10));
  });

  it('sees a pause, and goes on as the same run', async () => {
    await open();
    expect(findButton(words.frame.resume)).toBeUndefined();
    runNow().state = 'paused';
    await hand.pass(2_000);
    expect(body()).toBe('body of files, run_active');
    await click(button(words.frame.resume));
    expect(made('intake.collect.start')).toEqual([{ projectId: idOf(1) }]);
    expect(findButton(words.frame.resume)).toBeUndefined();
    expect(lock()?.textContent).toContain(
      said(words.locked.run_active.queued, { what: words.kind.collect }),
    );
    expect(made('intake.runs.get').every((c) => c.runId === RUN)).toBe(true);
  });

  it('asks again at once when the answer on its way is older than "Go on"', async () => {
    runNow().state = 'paused';
    await open();
    const release = hold('intake.runs.get');
    await hand.pass(2_000);
    await click(button(words.frame.resume));
    expect(asked()).toBe(1);
    release();
    await settle();
    expect(asked()).toBe(2);
    expect(findButton(words.frame.resume)).toBeUndefined();
    expect(made('intake.collect.start')).toHaveLength(1);
  });

  it('says a refusal in our words and offers it again', async () => {
    await open();
    fake.refusals['intake.runs.cancel'] = conflict('project_removing');
    await click(button(words.frame.cancel));
    expect(text()).toContain(words.code.project_removing);
    expect(text()).not.toContain('words of the server');
    await click(button(words.frame.cancel));
    expect(made('intake.runs.cancel')).toHaveLength(2);
    expect(text()).not.toContain(words.code.project_removing);
  });
});

describe('who reads it', () => {
  it('a step has the run of the frame by the context, and asks for nothing', async () => {
    const activeRun = await import('../src/views/settings/data-imports/active-run');
    const { ActiveRunContext, useRunAtWork } = activeRun;
    const seen: unknown[] = [];
    const step = {
      ...stepOf('files').step,
      load: async () => ({
        default: () => {
          const active = useRunAtWork();
          expect(useContext(ActiveRunContext)).toBe(active);
          seen.push(active.run?.state);
          return createElement('p', null, `seen: ${active.run?.done}`);
        },
      }),
    };
    await mount(SEARCH, { steps: [step], clock: hand.clock });
    runNow().done = 7;
    await hand.pass(2_000);
    expect(text()).toContain('seen: 7');
    expect(seen.at(-1)).toBe('running');
    expect(asked()).toBe(1);
  });

  it('stops when somebody else signs in, and shows nothing that comes late', async () => {
    const { queryClient, meQuery } = await open();
    const release = hold('intake.runs.get');
    await hand.pass(2_000);
    fake.me = meOf('u2');
    fake.projects = [projectOf(2)];
    await act(async () => queryClient.setQueryData(meQuery().queryKey, meOf('u2') as never));
    release();
    await settle();
    await hand.pass(20_000);
    expect(asked()).toBe(1);
    expect(hand.waiting()).toBe(0);
    expect(text()).not.toContain(words.kind.collect);
  });
});
