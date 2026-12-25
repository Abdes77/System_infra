// The progress bar (TUI06S01a): its role and values for a screen reader, the visible text, the
// state without a value, and that it fills from the start edge in both directions.
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Progress } from '../src';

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
  vi.restoreAllMocks();
});

const render = (node: ReactNode) => act(() => root.render(node));

function part(slot: string): HTMLElement {
  const found = host.querySelector<HTMLElement>(`[data-slot="${slot}"]`);
  if (!found) throw new Error(`no ${slot}`);
  return found;
}

describe('Progress', () => {
  it('names itself and gives its value, its range and its text', () => {
    render(<Progress label="Import" value={412} max={1000} text="412 of 1,000 rows" />);
    const bar = part('progress-track');
    expect(bar.getAttribute('role')).toBe('progressbar');
    expect(bar.getAttribute('aria-label')).toBe('Import');
    expect(bar.getAttribute('aria-valuemin')).toBe('0');
    expect(bar.getAttribute('aria-valuemax')).toBe('1000');
    expect(bar.getAttribute('aria-valuenow')).toBe('412');
    expect(bar.getAttribute('aria-valuetext')).toBe('412 of 1,000 rows');
    expect(part('progress-text').textContent).toBe('412 of 1,000 rows');
    expect(Number.parseFloat(part('progress-indicator').style.width)).toBeCloseTo(41.2);
  });

  it('reads the share as a percentage when there is no text', () => {
    render(<Progress label="Import" value={25} />);
    expect(part('progress-track').getAttribute('aria-valuetext')).toBe('25%');
    expect(host.querySelector('[data-slot="progress-text"]')).toBeNull();
  });

  it('has no current value while it is not known', () => {
    render(<Progress label="Import" max={1000} text="Waiting to start" />);
    const bar = part('progress-track');
    expect(bar.hasAttribute('aria-valuenow')).toBe(false);
    expect(bar.getAttribute('aria-valuetext')).toBe('Waiting to start');
    expect(part('progress-indicator').style.width).toBe('');
    expect(part('progress-indicator').className).toContain('motion-reduce:animate-none');
  });

  it('keeps a value outside the range at its end and takes a total of nothing', () => {
    const complain = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<Progress label="Import" value={12} max={10} />);
    expect(part('progress-track').getAttribute('aria-valuenow')).toBe('10');
    expect(part('progress-indicator').style.width).toBe('100%');
    render(<Progress label="Import" value={-1} max={10} />);
    expect(part('progress-track').getAttribute('aria-valuenow')).toBe('0');
    render(<Progress label="Import" value={0} max={0} />);
    expect(part('progress-track').getAttribute('aria-valuenow')).toBe('0');
    expect(part('progress-indicator').style.width).toBe('0%');
    expect(complain).not.toHaveBeenCalled();
  });

  it('fills from the start edge when the page is mirrored (rtl)', () => {
    render(
      <div dir="rtl">
        <Progress label="Import" value={30} />
      </div>,
    );
    // A width in the normal flow grows from the start of the line; a shift would not mirror.
    const fill = part('progress-indicator');
    expect(fill.getAttribute('style')).toBe('width: 30%;');
    expect(fill.className).not.toMatch(/translate|origin-|left|right|absolute/);
  });

  it('is drawn with tokens and stands still for a reader who wants less motion', () => {
    render(<Progress label="Import" value={30} />);
    expect(part('progress-track').className).toContain('bg-muted');
    expect(part('progress-indicator').className).toContain('bg-primary');
    expect(part('progress-indicator').className).toContain('motion-reduce:transition-none');
  });
});
