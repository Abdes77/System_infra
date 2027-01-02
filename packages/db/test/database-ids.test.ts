// What is kept of "in which database is this tenant" (database-ids.ts): for 60 s from the question,
// never replaced by an older answer, dropped only while it is the refused one. No database.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { forgetDatabaseId, knownDatabaseId, noteDatabaseId } from '../src/database-ids.ts';

const PLATFORM = 'postgres://one/platform';
const START = Date.UTC(2026, 0, 1);

beforeEach(() => {
  vi.useFakeTimers({ now: START });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('the noted database of a tenant', () => {
  it('is known for 60 s from the moment it was asked, not from the answer', () => {
    vi.setSystemTime(START + 5_000);
    noteDatabaseId(PLATFORM, 'lasts', 'main', START);
    vi.setSystemTime(START + 59_999);
    expect(knownDatabaseId(PLATFORM, 'lasts')).toBe('main');
    vi.setSystemTime(START + 60_000);
    expect(knownDatabaseId(PLATFORM, 'lasts')).toBeUndefined();
  });

  it('is not replaced by an answer to an older question', () => {
    noteDatabaseId(PLATFORM, 'moved', 'b', START);
    noteDatabaseId(PLATFORM, 'moved', 'main', START - 1);
    expect(knownDatabaseId(PLATFORM, 'moved')).toBe('b');
  });

  it('is kept for each tenant and each platform database apart', () => {
    noteDatabaseId(PLATFORM, 'apart', 'main', START);
    expect(knownDatabaseId(PLATFORM, 'another')).toBeUndefined();
    expect(knownDatabaseId('postgres://two/platform', 'apart')).toBeUndefined();
  });

  it('is dropped only while it is the one that was refused', () => {
    noteDatabaseId(PLATFORM, 'refused', 'b', START);
    forgetDatabaseId(PLATFORM, 'refused', 'main');
    expect(knownDatabaseId(PLATFORM, 'refused')).toBe('b');
    forgetDatabaseId(PLATFORM, 'refused', 'b');
    expect(knownDatabaseId(PLATFORM, 'refused')).toBeUndefined();
  });
});
