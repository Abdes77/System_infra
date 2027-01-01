// @erp/runtime/standard: the pages that ship with the app (design part 60, 4.7). An entry of its
// own: only the chunk of a route that draws such a page imports it.
export type { StandardPages } from './file.ts';
export { loadStandardPage, type StandardPageLoad } from './load.ts';
export { StandardPage, type StandardPageProps } from './StandardPage.tsx';
