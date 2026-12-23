// How to show the progress of a long operation: `PhaseProgress` of `@erp/blocks-staff/progress`.
//
//   <PhaseProgress
//     title={t('restoreRun.phases')}                    // names the list for screen readers
//     phases={phases}                                   // in the server's order, see below
//     status={{ tone: 'running', text: sentence }}      // the state now, in one sentence
//     readAt={answer.readAt}                            // when this answer came from the server
//     stale={query.isError}                             // the last read failed, the old answer stays
//   />
//
// - The page makes `phases` and `status` out of the server's answer in a pure function of its own
//   (`phasesOfRollout`, `phasesOfRestore`) and reads again on its own timer. The component fetches
//   nothing and has no timer.
// - It says only what the server reported. `count` is given when the server sent both numbers,
//   `at` when it sent a time. There is no share of the work, no estimate and no bar.
// - `key` is the server's own word for the phase (`data-phase`); `label`, `detail` and
//   `status.text` come translated. The words of the states come from `admin.phases`.
// - `status.text` is announced to screen readers when it changes, never because of another read: do
//   not put a clock or a time of reading into it.
// - The part is not in the main entry of the package, so it is loaded with the page that uses it.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type Phase, PhaseProgress, type PhaseProgressProps } from '../../src/progress';
import { foreignWords, type Mounted, mount } from '../helpers';

const phases: Phase[] = [
  { key: 'planning', label: 'Plan made', state: 'done', at: '2026-12-23T13:00:05.000Z' },
  {
    key: 'wave_1',
    label: 'First wave',
    state: 'failed',
    count: { done: 8, total: 10, failed: 2 },
    detail: 'Two customers kept the old version.',
  },
  { key: 'wave_2', label: 'Second wave', state: 'current', count: { done: 1200, total: 5000 } },
  { key: 'wave_3', label: 'Third wave', state: 'stopped' },
  { key: 'wave_4', label: 'Fourth wave', state: 'skipped' },
  { key: 'finish', label: 'Finished', state: 'waiting', at: null },
];
const props: PhaseProgressProps = {
  title: 'Phases of the upgrade',
  phases,
  status: { tone: 'running', text: 'The second wave is being upgraded.' },
  readAt: '2026-12-23T14:03:12.480Z',
};

let view: Mounted;
beforeEach(() => {
  view = mount();
});
afterEach(() => view.unmount());

const q = (selector: string) => view.host.querySelector(selector);
const phase = (key: string) => q(`[data-phase="${key}"]`);

describe('the phases', () => {
  it('are an ordered list named by the title, in the order given', () => {
    view.render(<PhaseProgress {...props} />);
    expect(q('ol')?.getAttribute('aria-label')).toBe('Phases of the upgrade');
    expect(
      [...view.host.querySelectorAll('ol > li')].map((li) => li.getAttribute('data-phase')),
    ).toEqual(phases.map((p) => p.key));
    expect(q('[data-care-part="care-part:phase-progress"]')).not.toBeNull();
  });

  it.each([
    ['planning', 'Done'],
    ['wave_1', 'Failed'],
    ['wave_2', 'In progress'],
    ['wave_3', 'Stopped'],
    ['wave_4', 'Skipped'],
    ['finish', 'Waiting'],
  ])('%s tells its state by the word "%s" and a hidden icon', (key, word) => {
    view.render(<PhaseProgress {...props} />);
    expect(phase(key)?.querySelector('[data-slot="phase-state"]')?.textContent).toBe(word);
    expect(phase(key)?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('have an icon of their own for each state', () => {
    view.render(<PhaseProgress {...props} />);
    const icons = phases.map((p) => phase(p.key)?.querySelector('svg')?.getAttribute('data-icon'));
    expect(new Set(icons).size).toBe(6);
  });

  it('mark the current one, once', () => {
    view.render(<PhaseProgress {...props} />);
    const marked = [...view.host.querySelectorAll('[aria-current]')];
    expect(
      marked.map((el) => [el.getAttribute('data-phase'), el.getAttribute('aria-current')]),
    ).toEqual([['wave_2', 'step']]);
    const two = phases.map((p) => ({ ...p, state: 'current' as const }));
    view.render(<PhaseProgress {...props} phases={two} />);
    expect(view.host.querySelectorAll('[aria-current]')).toHaveLength(1);
    view.render(<PhaseProgress {...props} phases={phases.filter((p) => p.state !== 'current')} />);
    expect(q('[aria-current]')).toBeNull();
  });

  it('show counts only when given', () => {
    view.render(<PhaseProgress {...props} />);
    const text = (key: string, slot: string) =>
      phase(key)?.querySelector(`[data-slot="${slot}"]`)?.textContent;
    expect(text('wave_1', 'phase-count')).toBe('8 of 10');
    expect(text('wave_1', 'phase-failed')).toBe('2 failed');
    expect(text('wave_2', 'phase-count')).toBe('1,200 of 5,000');
    expect(text('wave_2', 'phase-failed')).toBeUndefined();
    expect(text('wave_3', 'phase-count')).toBeUndefined();
    expect(phase('wave_3')?.textContent).not.toMatch(/\d/);
    const none = [{ ...(phases[1] as Phase), count: { done: 0, total: 10, failed: 0 } }];
    view.render(<PhaseProgress {...props} phases={none} />);
    expect(text('wave_1', 'phase-count')).toBe('0 of 10');
    expect(text('wave_1', 'phase-failed')).toBe('0 failed');
  });

  it('show the detail and the time in UTC, and no time when there is none', () => {
    view.render(<PhaseProgress {...props} />);
    expect(phase('wave_1')?.textContent).toContain('Two customers kept the old version.');
    const time = phase('planning')?.querySelector('time');
    expect(time?.getAttribute('datetime')).toBe('2026-12-23T13:00:05.000Z');
    expect(time?.textContent).toMatch(/Dec 23, 2026.*1:00:05.*UTC$/);
    expect(phase('finish')?.querySelector('time')).toBeNull();
    view.render(<PhaseProgress {...props} phases={[{ ...(phases[0] as Phase), at: 'soon' }]} />);
    expect(phase('planning')?.querySelector('time')).toBeNull();
  });

  it('may be none: that is said, and there is no empty list', () => {
    view.render(<PhaseProgress {...props} phases={[]} />);
    expect(q('ol')).toBeNull();
    expect(view.host.textContent).toContain('No steps have been reported yet.');
    expect(q('[role="status"]')?.textContent).toBe(props.status.text);
  });
});

describe('the state now', () => {
  it.each([
    ['running', 'Running'],
    ['waiting', 'Waiting'],
    ['done', 'Done'],
    ['failed', 'Failed'],
    ['cancelled', 'Cancelled'],
  ] as const)('%s is told by a word and an icon', (tone, word) => {
    view.render(<PhaseProgress {...props} status={{ tone, text: 'Text.' }} />);
    expect(q(`[data-tone="${tone}"]`)?.textContent).toBe(word);
    expect(q(`[data-tone="${tone}"] svg`)).not.toBeNull();
  });

  it('is announced when its text changes, and only then', () => {
    view.render(<PhaseProgress {...props} />);
    expect(view.host.querySelectorAll('[role="status"]')).toHaveLength(1);
    const region = q('[role="status"]') as HTMLElement;
    expect(region.textContent).toBe(props.status.text);
    const seen = new MutationObserver(() => {});
    seen.observe(region, { childList: true, characterData: true, subtree: true, attributes: true });

    view.render(<PhaseProgress {...props} readAt="2026-12-23T14:03:17.000Z" />);
    expect(q('[data-slot="read-at"]')?.textContent).toBe('Read at 14:03:17 UTC');
    expect(seen.takeRecords()).toHaveLength(0);

    const text = 'The third wave is being upgraded.';
    view.render(<PhaseProgress {...props} status={{ tone: 'running', text }} />);
    expect(seen.takeRecords().length).toBeGreaterThan(0);
    // The same element: a region put in anew would be silent in most screen readers.
    expect(q('[role="status"]')).toBe(region);
    expect(region.textContent).toBe(text);
    seen.disconnect();
  });
});

describe('the reading', () => {
  it('is told with its time in UTC, whatever offset the server wrote', () => {
    view.render(<PhaseProgress {...props} />);
    expect(q('[data-slot="read-at"]')?.textContent).toBe('Read at 14:03:12 UTC');
    view.render(<PhaseProgress {...props} readAt="2026-12-23T15:03:12+01:00" />);
    expect(q('[data-slot="read-at"]')?.textContent).toBe('Read at 14:03:12 UTC');
    view.render(<PhaseProgress {...props} readAt={null} />);
    expect(q('[data-slot="read-at"]')).toBeNull();
  });

  it('that failed is said beside the old answer', () => {
    view.render(<PhaseProgress {...props} />);
    const stale = q('[data-slot="stale"]');
    expect(stale?.textContent).toBe('');
    expect(stale?.getAttribute('aria-live')).toBe('polite');
    view.render(<PhaseProgress {...props} stale />);
    expect(q('[data-slot="stale"]')).toBe(stale);
    expect(stale?.textContent).toBe('The newest state could not be read. This is the last answer.');
    expect(view.host.querySelectorAll('ol > li')).toHaveLength(phases.length);
    expect(q('[data-slot="read-at"]')?.textContent).toBe('Read at 14:03:12 UTC');
  });
});

describe.each(['en', 'ar-XB'] as const)('in %s', (lang) => {
  it('there is no percentage and no progress bar', () => {
    view.render(<PhaseProgress {...props} stale />, lang);
    expect(view.host.innerHTML).not.toMatch(/[%٪]/);
    expect(q('[role="progressbar"], progress, meter, [role="meter"], [aria-valuenow]')).toBeNull();
  });
});

it('every built-in word comes from the catalog', () => {
  const own = [
    props.title,
    props.status.text,
    ...phases.flatMap((p) => [p.label, ...(p.detail ? [p.detail] : [])]),
  ];
  view.render(<PhaseProgress {...props} stale />, 'ar-XB');
  expect(view.host.textContent).toContain('⟦');
  expect(foreignWords(view.host, own)).toEqual([]);
  view.render(<PhaseProgress {...props} phases={[]} />, 'ar-XB');
  expect(foreignWords(view.host, own)).toEqual([]);
});
