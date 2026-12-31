// A rollback that is refused because it would hide data (configuration.md §7.15): the list of versions
// shows the sentence of the server and nothing else.
import { afterEach, expect, it } from 'vitest';
import { click, type Mounted } from '../forms/helpers.tsx';
import { memorySource, openSection, settle, withVersions } from '../roles-editor/helpers.tsx';

let view: Mounted | undefined;
afterEach(() => {
  view?.unmount();
  view = undefined;
});

const version = (n: number, source: 'provision' | 'upgrade') => ({
  ...{ version: n, source, note: null, createdAt: '2026-02-01T08:00:00.000Z' },
  ...{ createdBy: null, author: null },
});

/** What the list says after a rollback that was refused with these issues. */
async function refusedWith(issues: object[]): Promise<string | null | undefined> {
  const list = [version(2, 'upgrade'), version(1, 'provision')];
  const source = withVersions(memorySource(), list);
  const opened = await openSection('Versions', source);
  view = opened.view;
  const { host } = opened;
  source.rollback.mockRejectedValueOnce(
    Object.assign(new Error('Invalid input'), { code: 'VALIDATION', data: { issues } }),
  );
  await click(host.querySelector('[aria-label="Roll back to version 1"]'));
  await click(
    [...host.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Confirm')),
  );
  await settle();
  const alert = host.querySelector('[role="alert"]');
  expect(alert?.getAttribute('data-slot')).toBe('versions-error');
  return alert?.textContent;
}
const issue = (key: string, message?: string) => ({
  ...{ path: `pins.${key}`, code: 'layer_has_data' },
  ...(message === undefined ? {} : { message }),
});

it("sentence: shown by the builder's versions list", async () => {
  const sentence = 'Going back would hide 14 entries. Choose Machines again instead.';
  expect(await refusedWith([issue('machines', sentence)])).toBe(sentence);
});

it('shows the sentence of each layer, and the code of one that has none', async () => {
  expect(await refusedWith([issue('a', 'First.'), issue('b', 'Second.')])).toBe('First. Second.');
  view?.unmount();
  expect(await refusedWith([issue('a')])).toBe('Invalid input (pins.a: layer_has_data)');
});
