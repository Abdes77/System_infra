// The settings modules that have a page of their own: the address of that page, by module. The
// general pages (`/settings/modules`) leave them out: the list does not name them, and
// `/settings/modules/<module>` goes to the own page, which decides itself who sees it and what of
// the module it shows. The server still lists and answers them (`settings.module.list`, `get`).
const OWN_PAGES: ReadonlyMap<string, string> = new Map([
  // It shows members by name, the right for them, and no control for `share` (C47-6).
  ['personal', '/settings/personal'],
]);

/** The address of the module's own page; none for a module the general form draws. */
export const ownPageOf = (module: string): string | undefined => OWN_PAGES.get(module);
