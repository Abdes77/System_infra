// Waiting for what an answer draws. A fixed pause is right on a quiet machine only: the tabs of the
// builder stand once `me.get` and the draft were answered, however long that took. No import of the
// section "Workflows": the tests of its loading use this too.
import { act } from 'react';
import { vi } from 'vitest';

/** Under the 5 s a test has, so that what is missing is named and not only that time was up. */
const APPEARS_WITHIN_MS = 4_000;

/** What `find` finds, as soon as it is there; an error that says `missing` when it never comes. */
export async function appears<T>(
  find: () => T | null | undefined,
  missing: string,
): Promise<NonNullable<T>> {
  let found: T | null | undefined;
  await act(async () => {
    await vi.waitFor(
      () => {
        found = find();
        if (found === null || found === undefined) throw new Error(missing);
      },
      { timeout: APPEARS_WITHIN_MS },
    );
  });
  return found as NonNullable<T>;
}

/** The tab of a section of the builder. */
export const sectionTab = (host: ParentNode, name: string): Promise<HTMLElement> =>
  appears(
    () => [...host.querySelectorAll<HTMLElement>('nav button')].find((b) => b.textContent === name),
    `no section ${name}`,
  );
