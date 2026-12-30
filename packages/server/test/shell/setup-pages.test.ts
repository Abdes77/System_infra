// The inbox's setup pages of the client (TUI18) check the feature and the right by a table of their
// own, for their titles and the links between them; the shell has the same as entries. A page whose
// entry asks for something else would be listed and not open, or open and not be listed.
import { describe, expect, it } from 'vitest';
import '../../src/index.ts';
import { SETUP_PAGES } from '../../../../apps/client/src/views/settings/inbox-setup/routes.ts';
import { shellEntries } from '../../src/shell/registry.ts';

describe("the entries of the inbox's setup pages", () => {
  it('are in Settings with the address, label, feature and right of the pages', () => {
    const paths = new Set<string>(SETUP_PAGES.map(({ path }) => path));
    const entries = shellEntries()
      .flatMap((entry) => ('route' in entry.opens ? [{ ...entry, path: entry.opens.route }] : []))
      .filter(({ path }) => paths.has(path))
      .sort((a, b) => a.order - b.order);
    expect(entries.map(({ key }) => key)).toEqual(['channels', 'ai-replies', 'knowledge']);
    expect(entries.map(({ place }) => place)).toEqual(['settings', 'settings', 'settings']);
    expect(
      entries.map(({ path, labelKey, feature, right }) => ({ path, labelKey, feature, right })),
    ).toEqual(SETUP_PAGES);
  });
});
