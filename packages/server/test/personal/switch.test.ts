// The stop of the personal layer as a process knows it (TUP5S03, docs/design/part-47.md section 8):
// `personalSwitchReader` over a read of the test's own, and `personalSwitch` over the database. The
// stored row is one for every test file, so none of these cases changes it.
import { afterEach, describe, expect, it } from 'vitest';
import {
  type PersonalSwitch,
  personalSwitch,
  personalSwitchReader,
} from '../../src/personal/switch.ts';
import { usePersonalSwitch } from '../../src/testing.ts';

const all = (on: boolean): PersonalSwitch => ({ layout: on, fields: on, pages: on, share: on });
const NO_PAGES = { ...all(true), pages: false };
const T = 1_800_000_000_000;

afterEach(() => usePersonalSwitch(null));

/** A store the test changes: what it answers, whether it fails, and how often it was read. */
function source(value: PersonalSwitch) {
  const store = { value, fails: false, reads: 0 };
  const read = async () => {
    store.reads += 1;
    if (store.fails) throw new Error('no database');
    return store.value;
  };
  return { store, read };
}
const never = () => new Promise<never>(() => {});

describe('personalSwitchReader', () => {
  it('personal switch is read at most every 5 s, and a change is seen after them', async () => {
    const { store, read } = source(all(true));
    const reader = personalSwitchReader({ read });
    expect(store.reads).toBe(0);
    expect(await reader(T)).toEqual(all(true));
    store.value = NO_PAGES;
    expect(await reader(T + 4_999)).toEqual(all(true));
    expect(store.reads).toBe(1);
    expect(await reader(T + 5_000)).toEqual(NO_PAGES);
    expect(store.reads).toBe(2);
  });

  it('personal switch is read once for callers that ask together, and none can change the answer', async () => {
    let reads = 0;
    let give: (value: PersonalSwitch) => void = () => {};
    const reader = personalSwitchReader({
      read: () => {
        reads += 1;
        return new Promise((resolve) => {
          give = resolve;
        });
      },
    });
    const asked = [reader(T), reader(T), reader(T + 1)];
    give(NO_PAGES);
    const answers = await Promise.all(asked);
    expect(answers).toEqual([NO_PAGES, NO_PAGES, NO_PAGES]);
    expect(reads).toBe(1);
    expect(() => Object.assign(answers[0] as object, { pages: true })).toThrow(TypeError);
    expect(await reader(T + 2)).toEqual(NO_PAGES);
  });

  it('personal switch gives a slow read up, stops without an earlier answer, and reads again', async () => {
    let read: () => Promise<PersonalSwitch> = never;
    const reader = personalSwitchReader({ read: () => read(), readTimeoutMs: 20 });
    const started = Date.now();
    expect(await reader(T)).toEqual(all(false));
    expect(Date.now() - started).toBeLessThan(2_000);
    read = async () => all(true);
    expect(await reader(T + 1)).toEqual(all(true));
  });

  it('personal switch waits for a read 4 s by default', async () => {
    const reader = personalSwitchReader({ read: never });
    const started = Date.now();
    expect(await reader()).toEqual(all(false));
    const waited = Date.now() - started;
    expect(waited).toBeGreaterThanOrEqual(3_900);
    expect(waited).toBeLessThan(6_000);
  }, 15_000);

  it('personal switch keeps the last answer for less than 60 s of failed reads, then all is off', async () => {
    const { store, read } = source(NO_PAGES);
    const reader = personalSwitchReader({ read });
    await reader(T);
    store.fails = true;
    expect(await reader(T + 5_000)).toEqual(NO_PAGES);
    // Well before the end: the time a failed read took counts too, and this machine may be slow.
    expect(await reader(T + 50_000)).toEqual(NO_PAGES);
    expect(await reader(T + 60_000)).toEqual(all(false));
    expect(await reader(T + 3_600_000)).toEqual(all(false));
    // Each call after the 5 s tried again, and the first that works is believed.
    expect(store.reads).toBe(5);
    store.fails = false;
    expect(await reader(T + 3_600_001)).toEqual(NO_PAGES);
  });

  it('personal switch counts the wait for a failed read into the 60 s', async () => {
    let read: () => Promise<PersonalSwitch> = async () => all(true);
    const reader = personalSwitchReader({ read: () => read(), readTimeoutMs: 200 });
    await reader(T);
    read = never;
    // 59.9 s old when asked, over 60 s old when the read is given up.
    expect(await reader(T + 59_900)).toEqual(all(false));
  });

  it('personal switch does not trust an answer from after now, when the clock went back', async () => {
    const { store, read } = source(all(true));
    const reader = personalSwitchReader({ read });
    await reader(T);
    store.value = NO_PAGES;
    expect(await reader(T - 1)).toEqual(NO_PAGES);
    store.fails = true;
    expect(await reader(T - 60_000)).toEqual(all(false));
  });

  it('personal switch takes anything but true for off', async () => {
    const odd = { layout: 'true', fields: 1, pages: null } as unknown as PersonalSwitch;
    expect(await personalSwitchReader({ read: async () => odd })(T)).toEqual(all(false));
  });
});

describe('personalSwitch', () => {
  it('personal switch of the process reads the database, where nothing is stopped', async () => {
    expect(await personalSwitch()).toEqual(all(true));
  });

  it('personal switch answers what a test sets, a copy of it, until the test takes it back', async () => {
    const mine = { ...NO_PAGES };
    usePersonalSwitch(mine);
    mine.pages = true;
    expect(await personalSwitch()).toEqual(NO_PAGES);
    usePersonalSwitch(all(false));
    expect(await personalSwitch()).toEqual(all(false));
    usePersonalSwitch(null);
    expect(await personalSwitch()).toEqual(all(true));
  });
});
