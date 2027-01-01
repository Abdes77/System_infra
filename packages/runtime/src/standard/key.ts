// `blocks.general` guards the general blocks in a company's own configuration. A page that ships
// with the app is ours, so its tree sees that key also where the workspace lacks it. Every other
// block keeps its own key, and what is asked of the server goes by the workspace's keys alone.
const GENERAL = 'blocks.general';

/** The features the blocks of a page of ours are drawn by. */
export const drawnWith = (features: readonly string[]): readonly string[] =>
  features.includes(GENERAL) ? features : [...features, GENERAL];
