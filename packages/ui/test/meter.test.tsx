import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { Meter, type MeterProps } from '../src/components/meter';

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

function draw(props: MeterProps) {
  act(() => root.render(<Meter {...props} />));
  const meter = host.querySelector('[role="meter"]') as HTMLElement;
  const bar = host.querySelector('[data-slot="meter-bar"]') as HTMLElement;
  return { meter, bar };
}

it('is a meter with its value, limit, name and text', () => {
  const { meter, bar } = draw({ value: 3, max: 12, label: 'Seats', valueText: '3 of 12' });
  expect(meter.getAttribute('aria-valuenow')).toBe('3');
  expect(meter.getAttribute('aria-valuemin')).toBe('0');
  expect(meter.getAttribute('aria-valuemax')).toBe('12');
  expect(meter.getAttribute('aria-valuetext')).toBe('3 of 12');
  const name = document.getElementById(meter.getAttribute('aria-labelledby') as string);
  expect(name?.textContent).toBe('Seats');
  expect(bar.style.inlineSize).toBe('25%');
  // The text is on screen too, so the tone is never told by colour alone.
  expect(host.textContent).toContain('3 of 12');
});

it('is full at the limit and beyond it, with the tone colour', () => {
  for (const value of [10, 25]) {
    const { meter, bar } = draw({
      value,
      max: 10,
      label: 'Records',
      valueText: `${value} of 10, over the limit`,
      tone: 'over',
    });
    expect(bar.style.inlineSize).toBe('100%');
    expect(meter.getAttribute('aria-valuenow')).toBe('10');
    expect(bar.className).toContain('bg-destructive');
  }
  expect(
    draw({ value: 9, max: 10, label: 'a', valueText: 'b', tone: 'near' }).bar.className,
  ).toContain('bg-signal');
  expect(draw({ value: 1, max: 10, label: 'a', valueText: 'b' }).bar.className).toContain(
    'bg-primary',
  );
});

it('handles a limit of nothing and a value below nothing', () => {
  expect(draw({ value: 0, max: 0, label: 'a', valueText: 'b' }).bar.style.inlineSize).toBe('0%');
  expect(draw({ value: 1, max: 0, label: 'a', valueText: 'b' }).bar.style.inlineSize).toBe('100%');
  const { meter, bar } = draw({ value: -4, max: 10, label: 'a', valueText: 'b' });
  expect(meter.getAttribute('aria-valuenow')).toBe('0');
  expect(bar.style.inlineSize).toBe('0%');
});
