// The pages that ship with the app, each a file of this folder in the page format of the
// configuration, drawn by `<StandardPage pages={STANDARD_PAGES} name="…" />`. A line is
// `<name>: () => import('./<name>.json')`, so each page is a chunk of its own. A name is permanent.
import type { StandardPages } from '@erp/runtime/standard';

export const STANDARD_PAGES: StandardPages = {};
