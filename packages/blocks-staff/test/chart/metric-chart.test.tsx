// The small chart of `@erp/blocks-staff/chart`: a drawing for the eye, the same numbers as a table.
import { afterEach, beforeEach, expect, it } from 'vitest';
import { MetricChart, type MetricPoint } from '../../src/chart';
import { click, foreignWords, type Mounted, mount } from '../helpers';

const points: MetricPoint[] = [
  { day: '2026-12-20', value: 1500 },
  { day: '2026-12-21', value: 0 },
  { day: '2026-12-22', value: 3000 },
];

let view: Mounted;
beforeEach(() => {
  view = mount();
});
afterEach(() => view.unmount());
const q = (selector: string) => view.host.querySelector(selector);
const rows = () =>
  [...view.host.querySelectorAll('tbody tr')].map((tr) =>
    [...tr.querySelectorAll('td')].map((td) => td.textContent),
  );
const heights = () =>
  [...view.host.querySelectorAll('rect')].map((r) => Number(r.getAttribute('height')));

it('draws one bar per day, hidden from screen readers, in a figure named by its label', () => {
  view.render(<MetricChart label="Calls" points={points} />);
  const figure = q('figure[data-care-part="care-part:metric-chart"]');
  expect(document.getElementById(figure?.getAttribute('aria-labelledby') ?? '')?.textContent).toBe(
    'Calls',
  );
  expect(q('svg')?.closest('[aria-hidden="true"]')).not.toBeNull();
  expect([...view.host.querySelectorAll('rect')].map((r) => r.getAttribute('data-day'))).toEqual(
    points.map((p) => p.day),
  );
  expect(heights()).toEqual([19, 0, 38]);
});

it('shows a table equal to the points behind its button, and hides it again', () => {
  view.render(<MetricChart label="Calls" points={points} />);
  const button = q('button') as HTMLButtonElement;
  expect(button.textContent).toBe('Show as a table');
  const name = (button.getAttribute('aria-labelledby') ?? '').split(' ');
  expect(name.map((id) => document.getElementById(id)?.textContent).join(' ')).toBe(
    'Show as a table Calls',
  );
  expect(button.getAttribute('aria-expanded')).toBe('false');
  expect(q('table')).toBeNull();

  click(button);
  expect(button.getAttribute('aria-expanded')).toBe('true');
  expect(q('table')?.id).toBe(button.getAttribute('aria-controls'));
  expect([...view.host.querySelectorAll('th')].map((th) => th.textContent)).toEqual([
    'Day',
    'Calls',
  ]);
  expect(rows()).toEqual([
    ['2026-12-20', '1,500'],
    ['2026-12-21', '0'],
    ['2026-12-22', '3,000'],
  ]);

  click(button);
  expect(q('table')).toBeNull();
});

it('writes the values with the format given', () => {
  view.render(<MetricChart label="Storage" points={points} format={(v) => `${v / 1000} kB`} />);
  click(q('button'));
  expect(rows().map((r) => r[1])).toEqual(['1.5 kB', '0 kB', '3 kB']);
});

it('measures small, zero and negative values against the highest one', () => {
  const series = (values: number[]) =>
    values.map((value, i) => ({ day: `2026-12-0${i + 1}`, value }));
  view.render(<MetricChart label="Rate" points={series([0.25, 0.5])} />);
  expect(heights()).toEqual([19, 38]);
  view.render(<MetricChart label="Rate" points={series([0, 0])} />);
  expect(heights()).toEqual([0, 0]);
  view.render(<MetricChart label="Rate" points={series([-5, 10])} />);
  expect(heights()).toEqual([0, 38]);
});

it('says so when there is no point at all', () => {
  view.render(<MetricChart label="Calls" points={[]} />);
  expect(q('figcaption')?.textContent).toBe('Calls');
  expect(q('p')?.textContent).toBe('There are no numbers for these days.');
  expect(q('svg, button, table')).toBeNull();
});

it('every built-in word comes from the catalog', () => {
  view.render(<MetricChart label="Calls" points={points} />, 'ar-XB');
  click(q('button'));
  expect(q('table')).not.toBeNull();
  expect(view.host.textContent).toContain('⟦');
  expect(foreignWords(view.host, ['Calls'])).toEqual([]);
  view.render(<MetricChart label="Calls" points={[]} />, 'ar-XB');
  expect(foreignWords(view.host, ['Calls'])).toEqual([]);
});
