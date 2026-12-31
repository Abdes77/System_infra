// How old a copy is: the age rule of staleCopies on the `file` store, with an injected clock.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { staleCopies } from '../fresh.mjs';
import { dailyKey, monthlyKey, openStore, sidecarKey } from '../store.mjs';
import { tempFolder } from './support.ts';

const TAKEN = '2026-12-07T02:00:00.000Z';
const after = (hours: number, minutes: number) => () =>
  new Date(Date.parse(TAKEN) + (hours * 60 + minutes) * 60_000);

let folder: ReturnType<typeof tempFolder>;
let store: ReturnType<typeof openStore>;
beforeEach(() => {
  folder = tempFolder('fresh');
  store = openStore(`file:${folder.dir}`);
});
afterEach(() => folder.remove());

async function copy(key: string, takenAt: string, { sidecar = true } = {}) {
  await store.put(key, { body: 'dump' });
  if (sidecar) await store.put(sidecarKey(key), { body: JSON.stringify({ takenAt }) });
}

const daily = (takenAt: string) => dailyKey('main', new Date(takenAt));

describe('staleCopies', () => {
  it('fresh-young: a copy 25 h 59 min old is fresh', async () => {
    await copy(daily(TAKEN), TAKEN);
    expect(await staleCopies({ store, names: ['main'], now: after(25, 59) })).toEqual([]);
  });

  it('fresh-old: a copy 26 h 1 min old is named with its time', async () => {
    await copy(daily(TAKEN), TAKEN);
    expect(await staleCopies({ store, names: ['main'], now: after(26, 1) })).toEqual([
      { name: 'main', takenAt: TAKEN },
    ]);
    expect(
      await staleCopies({ store, names: ['main'], now: after(26, 1), maxAgeMs: 27 * 3_600_000 }),
    ).toEqual([]);
  });

  it('fresh-none: no copy at all is named with null, in the order asked', async () => {
    await copy(daily(TAKEN), TAKEN);
    expect(await staleCopies({ store, names: ['gone', 'main'], now: after(1, 0) })).toEqual([
      { name: 'gone', takenAt: null },
    ]);
  });

  it('fresh-half: a dump without its sidecar does not count', async () => {
    const newer = '2026-12-08T02:00:00.000Z';
    await copy(daily(newer), newer, { sidecar: false });
    const now = after(27, 0);
    expect(await staleCopies({ store, names: ['main'], now })).toEqual([
      { name: 'main', takenAt: null },
    ]);
    await copy(daily(TAKEN), TAKEN);
    expect(await staleCopies({ store, names: ['main'], now })).toEqual([
      { name: 'main', takenAt: TAKEN },
    ]);
  });

  it('counts a monthly copy when no daily copy is left', async () => {
    await copy(monthlyKey('main', new Date(TAKEN)), TAKEN);
    expect(await staleCopies({ store, names: ['main'], now: after(1, 0) })).toEqual([]);
  });

  it('takes the monthly copy when a second run of that day made it after the daily one', async () => {
    const first = '2026-12-01T02:00:00.000Z';
    const second = '2026-12-01T10:00:00.000Z';
    await copy(daily(first), first);
    await copy(monthlyKey('main', new Date(second)), second);
    const at = (time: string) => () => new Date(time);
    const names = ['main'];
    expect(await staleCopies({ store, names, now: at('2026-12-02T05:00:00.000Z') })).toEqual([]);
    expect(await staleCopies({ store, names, now: at('2026-12-02T12:01:00.000Z') })).toEqual([
      { name: 'main', takenAt: second },
    ]);
  });

  it('a sidecar without a readable time is not recent', async () => {
    for (const [name, body] of [
      ['none', '{}'],
      ['nothing', 'null'],
      ['odd', '{"takenAt":"yesterday"}'],
    ] as const) {
      const key = dailyKey(name, new Date(TAKEN));
      await store.put(key, { body: 'dump' });
      await store.put(sidecarKey(key), { body });
      expect(await staleCopies({ store, names: [name], now: after(1, 0) })).toEqual([
        { name, takenAt: null },
      ]);
    }
  });
});
