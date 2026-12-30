// The numbered steps (TIMPSCS03): their order, one current step, done ones in words, a step
// without an address, and the link that is passed in.
import { act, type ComponentProps, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { StepNav, type StepNavStep } from '../src';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLElement;
let root: Root;

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const render = (node: ReactNode) => act(() => root.render(node));
const STEPS: StepNavStep[] = [
  { key: 'files', label: 'Files', state: 'done', render: { href: '/x?step=files' } },
  { key: 'match', label: 'Match', state: 'current', render: { href: '/x?step=match' } },
  { key: 'check', label: 'Check', state: 'open', render: { href: '/x?step=check' } },
  { key: 'result', label: 'Result', state: 'open' },
];
const show = (steps = STEPS) => render(<StepNav label="Steps" doneLabel="Done" steps={steps} />);
const items = () => Array.from(host.querySelectorAll('nav > ol > li'));
const current = () => Array.from(host.querySelectorAll('[aria-current]'));

describe('StepNav', () => {
  it('is a named list of links in order, with their numbers', () => {
    show();
    expect(host.querySelector('nav')?.getAttribute('aria-label')).toBe('Steps');
    expect(items().map((li) => li.textContent?.trim())).toEqual([
      'Files Done',
      '2 Match',
      '3 Check',
      '4 Result',
    ]);
    expect(items().map((li) => li.querySelector('a')?.getAttribute('href') ?? null)).toEqual([
      '/x?step=files',
      '/x?step=match',
      '/x?step=check',
      null,
    ]);
  });

  it('has exactly one current step, on its link', () => {
    show();
    expect(current().map((e) => [e.tagName, e.getAttribute('aria-current')])).toEqual([
      ['A', 'step'],
    ]);
    expect(current()[0]?.getAttribute('href')).toBe('/x?step=match');
  });

  it('keeps to one when it is given several, or a link that says it is current', () => {
    show(
      STEPS.map((step) => ({
        ...step,
        state: step.state === 'done' ? 'done' : 'current',
        render: { href: '/x', 'aria-current': 'step' },
      })),
    );
    expect(current()).toHaveLength(1);
    expect(items()[1]?.contains(current()[0] ?? null)).toBe(true);
    expect(items()[2]?.querySelector('a')?.dataset.state).toBe('open');
  });

  it('marks a done step with an icon and a word, and no other', () => {
    show();
    const [done, ...others] = items();
    expect(done?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(done?.querySelector('.sr-only')?.textContent).toBe('Done');
    for (const li of others) {
      expect(li.querySelector('svg')).toBeNull();
      expect(li.querySelector('.sr-only')).toBeNull();
    }
  });

  it('draws a step without an address as text, also when it is the current one', () => {
    show([{ key: 'files', label: 'Files', state: 'current' }]);
    expect(host.querySelector('a, button, [tabindex]')).toBeNull();
    expect(current()).toHaveLength(1);
  });

  it('draws its links with the component it is given', () => {
    const Link = ({ to, ...props }: ComponentProps<'a'> & { to: string }) => (
      <a href={`/app${to}`} {...props} />
    );
    render(
      <StepNav
        label="Steps"
        doneLabel="Done"
        link={Link}
        steps={[{ key: 'files', label: 'Files', state: 'current', render: { to: '/files' } }]}
      />,
    );
    const link = host.querySelector('a');
    expect(link?.getAttribute('href')).toBe('/app/files');
    expect(link?.getAttribute('aria-current')).toBe('step');
    expect(link?.dataset.state).toBe('current');
  });

  it('wraps inside itself and names no side of the page', () => {
    show();
    expect(host.querySelector('ol')?.className).toContain('flex-wrap');
    expect(host.innerHTML).not.toMatch(/\b(?:left|right|[mp][lr])-/);
  });
});
