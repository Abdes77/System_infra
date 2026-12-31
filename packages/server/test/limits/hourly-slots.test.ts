// T09ES01b: the slots of something limited to so many an hour (`takeTestSlot` of the
// connections, extracted). The map is the module's, so each case takes slots of its own.
import { newId } from '@erp/db/id';
import { describe, expect, it } from 'vitest';
import { takeHourlySlot } from '../../src/limits/hourly-slots.ts';

const HOUR_MS = 3_600_000;
const NOW = 1_000_000_000_000;

describe('takeHourlySlot', () => {
  it('gives max places of the last hour, each slot of its own', () => {
    const slot = newId();
    for (let i = 0; i < 3; i++) expect(takeHourlySlot(slot, 0, 3, NOW + i)).toBe(true);
    expect(takeHourlySlot(slot, 0, 3, NOW + 3)).toBe(false);
    expect(takeHourlySlot(newId(), 0, 3, NOW + 3)).toBe(true);
  });

  it('counts the larger of what is recorded and what was taken here', () => {
    const slot = newId();
    expect(takeHourlySlot(slot, 3, 3, NOW)).toBe(false);
    expect(takeHourlySlot(slot, 2, 3, NOW)).toBe(true);
    // One taken here and two recorded are not added up.
    expect(takeHourlySlot(slot, 2, 3, NOW)).toBe(true);
    expect(takeHourlySlot(slot, 0, 2, NOW)).toBe(false);
  });

  it('frees a place an hour after it was taken; a refusal takes none', () => {
    const slot = newId();
    expect(takeHourlySlot(slot, 0, 1, NOW)).toBe(true);
    expect(takeHourlySlot(slot, 0, 1, NOW + HOUR_MS - 1)).toBe(false);
    expect(takeHourlySlot(slot, 0, 1, NOW + HOUR_MS)).toBe(true);
    expect(takeHourlySlot(slot, 0, 1, NOW + HOUR_MS + 1)).toBe(false);
  });
});
