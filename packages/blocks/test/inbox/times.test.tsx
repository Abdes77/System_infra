// Relative words with the full time, and the days a timeline is grouped by.
import { I18nextProvider } from '@erp/i18n';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dayKey, dayLabel, RelativeTime } from '../../src/inbox/times.tsx';
import { i18n, type Mounted, mount } from '../contract/helpers.tsx';

const NOW = Date.parse('2026-03-29T12:00:00.000Z');
const BERLIN = 'Europe/Berlin';

describe('days', () => {
  it('are those of the zone, across a daylight-saving change', () => {
    expect(dayKey('2026-03-28T23:30:00.000Z', BERLIN)).toBe('2026-03-29');
    expect(dayKey('2026-10-24T22:30:00.000Z', BERLIN)).toBe('2026-10-25');
    expect(dayKey('2026-10-25T23:30:00.000Z', BERLIN)).toBe('2026-10-26');
    expect(dayKey('nonsense', BERLIN)).toBe('');
  });

  it.each([
    ['six decimals', '2026-03-28T22:30:00.123456Z'],
    ['three decimals', '2026-03-28T22:30:00.123Z'],
    ['no decimals', '2026-03-28T22:30:00Z'],
  ])('are read from an instant with %s', (_name, iso) => {
    expect(dayKey(iso, BERLIN)).toBe('2026-03-28');
    expect(dayLabel(iso, { lang: 'en-GB', zone: BERLIN, now: NOW })).toBe('Yesterday');
  });

  it('are called today and yesterday, else by their date', () => {
    const label = (iso: string, lang = 'en-GB') => dayLabel(iso, { lang, zone: BERLIN, now: NOW });
    expect(label('2026-03-29T08:00:00.000Z')).toBe('Today');
    // 23:30 in Berlin the day before, though 23 hours of clock make that day.
    expect(label('2026-03-28T22:30:00.000Z')).toBe('Yesterday');
    expect(label('2026-03-27T12:00:00.000Z')).toBe('Friday 27 March');
    expect(label('2025-12-31T12:00:00.000Z')).toBe('Wednesday, 31 December 2025');
    expect(label('2026-03-29T08:00:00.000Z', 'ar')).toBe('اليوم');
    expect(label('nonsense')).toBe('');
  });

  it('are counted from the day it is in the zone, not in UTC', () => {
    // Sunday 23:00 in UTC: on Kiritimati it is Monday already, in Los Angeles Sunday still.
    const now = Date.parse('2026-03-29T23:00:00.000Z');
    const label = (iso: string, zone: string) => dayLabel(iso, { lang: 'en-GB', zone, now });
    expect(label('2026-03-29T22:00:00.000Z', 'Pacific/Kiritimati')).toBe('Today');
    expect(label('2026-03-29T09:00:00.000Z', 'Pacific/Kiritimati')).toBe('Yesterday');
    // And after midnight in UTC, still the evening before in Los Angeles.
    const later = { lang: 'en-GB', zone: 'America/Los_Angeles', now: now + 2 * 3_600_000 };
    expect(dayLabel('2026-03-30T00:30:00.000Z', later)).toBe('Today');
  });
});

describe('RelativeTime', () => {
  let view: Mounted;
  beforeEach(() => {
    view = mount();
  });
  afterEach(() => {
    view.unmount();
    vi.useRealTimers();
  });
  const words = () => view.host.querySelector('[aria-hidden="true"]')?.textContent;

  it.each([
    ['2026-03-29T11:59:30.000Z', 'now'],
    ['2026-03-29T11:55:00.000Z', '5 minutes ago'],
    ['2026-03-29T09:00:00.000Z', '3 hours ago'],
    ['2026-03-28T11:00:00.000Z', '1 day ago'],
    ['2026-03-15T12:00:00.000Z', '2 weeks ago'],
    ['2026-01-20T12:00:00.000Z', '2 months ago'],
    ['2024-01-01T12:00:00.000Z', '2 years ago'],
    ['2026-03-29T13:00:00.000Z', 'in 1 hour'],
  ])('words %s as "%s"', async (iso, expected) => {
    await view.render(<RelativeTime iso={iso} now={NOW} />);
    expect(words()).toBe(expected);
  });

  it.each([
    ['six decimals', '2026-03-29T08:30:00.123456Z', '2026-03-29T08:30:00.123Z'],
    ['three decimals', '2026-03-29T08:30:00.123Z', '2026-03-29T08:30:00.123Z'],
    ['no decimals', '2026-03-29T08:30:00Z', '2026-03-29T08:30:00Z'],
  ])('reads an instant with %s', async (_name, iso, machine) => {
    await view.render(<RelativeTime iso={iso} now={NOW} />);
    expect(words()).toBe('3 hours ago');
    // More than three decimals are no valid `datetime`.
    expect(view.host.querySelector('time')?.getAttribute('datetime')).toBe(machine);
  });

  it('gives the full time on hover and to a screen reader', async () => {
    const iso = '2026-03-29T09:00:00.000Z';
    await view.render(<RelativeTime iso={iso} now={NOW} />);
    const time = view.host.querySelector('time');
    const full = new Intl.DateTimeFormat('en', { dateStyle: 'full', timeStyle: 'short' }).format(
      Date.parse(iso),
    );
    expect(time?.getAttribute('datetime')).toBe(iso);
    expect(time?.getAttribute('title')).toBe(full);
    expect(time?.querySelector('.sr-only')?.textContent).toBe(full);
  });

  it('moves on by itself, and stops its timer when gone', async () => {
    vi.useFakeTimers({ now: NOW });
    const host = document.createElement('div');
    const root = createRoot(host);
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <RelativeTime iso="2026-03-29T11:59:00.000Z" />
        </I18nextProvider>,
      );
    });
    const shown = () => host.querySelector('[aria-hidden="true"]')?.textContent;
    expect(shown()).toBe('1 minute ago');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(shown()).toBe('2 minutes ago');
    act(() => root.unmount());
    expect(vi.getTimerCount()).toBe(0);
  });

  it('draws nothing for a bad instant', async () => {
    await view.render(<RelativeTime iso="nonsense" />);
    expect(view.host.textContent).toBe('');
  });
});
