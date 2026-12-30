// The health badge and the strip of figures of `@erp/blocks-staff/parts`.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as main from '../../src';
import { type Figure, FigureStrip, HealthBadge } from '../../src/parts';
import { click, foreignWords, type Mounted, mount } from '../helpers';

let view: Mounted;
beforeEach(() => {
  view = mount();
});
afterEach(() => view.unmount());
const q = (selector: string) => view.host.querySelector(selector);

it('the main entry, loaded at the start of the console, exports none of the parts', () => {
  expect(Object.keys(main).sort()).toEqual(['STAFF_ONLY_MARKER', 'registerStaffBlocks']);
});

describe('HealthBadge', () => {
  it.each([
    ['ok', 'Well', 'check'],
    ['watch', 'To watch', 'warning'],
    ['bad', 'In trouble', 'cross'],
    ['unknown', 'Not measured yet', 'dash'],
    [null, 'Not measured yet', 'dash'],
  ] as const)('%s is told by "%s" and an icon', (state, word, icon) => {
    view.render(<HealthBadge state={state} />);
    expect(view.host.textContent).toBe(word);
    expect(q('[data-health]')?.getAttribute('data-health')).toBe(state ?? 'unknown');
    expect(q('svg')?.getAttribute('data-icon')).toBe(icon);
    expect(q('svg')?.getAttribute('aria-hidden')).toBe('true');
    view.render(<HealthBadge state={state} />, 'ar-XB');
    expect(view.host.textContent).toMatch(/^⟦.+⟧$/);
    expect(foreignWords(view.host, [])).toEqual([]);
  });
});

describe('FigureStrip', () => {
  const figures: Figure[] = [
    { key: 'seats', label: 'Seats', value: '1,204' },
    {
      key: 'bad',
      label: 'Unhealthy customers',
      value: '3',
      note: 'of 210 measured',
      href: '/tenants?health=bad',
      tone: 'bad',
    },
    { key: 'watch', label: 'Customers to look at', value: '7', tone: 'warning' },
    { key: 'ok', label: 'Healthy customers', value: '200', tone: 'good' },
  ];
  const strip = (onNavigate?: (href: string) => void) => (
    <FigureStrip label="Customers now" figures={figures} onNavigate={onNavigate} />
  );

  it('is a named list with label, value and note', () => {
    view.render(strip());
    expect(q('ul')?.getAttribute('aria-label')).toBe('Customers now');
    expect(view.host.querySelectorAll('ul > li')).toHaveLength(4);
    expect(q('[data-figure="seats"]')?.textContent?.trim()).toBe('Seats 1,204');
    expect(q('[data-figure="bad"]')?.textContent).toContain('of 210 measured');
  });

  it('tells a tone by a word and an icon, and none where there is none', () => {
    view.render(strip());
    const tone = (key: string) => q(`[data-figure="${key}"] [data-slot="figure-tone"]`);
    expect(tone('bad')?.textContent).toBe('Problem');
    expect(tone('watch')?.textContent).toBe('Needs a look');
    expect(tone('ok')?.textContent).toBe('Good');
    for (const key of ['bad', 'watch', 'ok']) expect(tone(key)?.querySelector('svg')).toBeTruthy();
    expect(tone('seats')).toBeNull();
  });

  it('a figure with an address is one link with a full name', () => {
    view.render(strip());
    const links = [...view.host.querySelectorAll('a')];
    expect(links).toHaveLength(1);
    expect(links[0]?.getAttribute('href')).toBe('/tenants?health=bad');
    // Its name is its whole text, the parts apart.
    expect(links[0]?.hasAttribute('aria-label')).toBe(false);
    expect(links[0]?.textContent).toBe('Unhealthy customers 3 Problem of 210 measured');
  });

  it('a plain click goes to onNavigate, also on the value inside the link', () => {
    const onNavigate = vi.fn();
    view.render(strip(onNavigate));
    expect(click(q('a'))).toBe(true);
    expect(click(q('a span'))).toBe(true);
    expect(onNavigate.mock.calls).toEqual([['/tenants?health=bad'], ['/tenants?health=bad']]);
  });

  it('every other click is left to the browser', () => {
    const onNavigate = vi.fn();
    view.render(strip(onNavigate));
    for (const init of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { button: 1 }]) {
      expect(click(q('a'), init)).toBe(false);
    }
    view.render(strip());
    expect(click(q('a'))).toBe(false);
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it('every built-in word comes from the catalog', () => {
    view.render(strip(), 'ar-XB');
    const own = figures.flatMap((f) => [f.label, f.value, ...(f.note ? [f.note] : [])]);
    expect(view.host.textContent).toContain('⟦');
    expect(foreignWords(view.host, ['Customers now', ...own])).toEqual([]);
  });
});
