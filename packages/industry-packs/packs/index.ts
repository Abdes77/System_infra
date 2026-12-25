// The packs of the repository, one file `<key>.json` each. It stands beside the files and not under
// `src`, because the names of the packs are an industry's words. A new pack adds one import and one
// entry, in the order the registry shall give them:
//
//   import first from './<key>.json' with { type: 'json' };
//   export const FILES: readonly unknown[] = [first];
//
// Nothing has checked a file here: `shippedPacks()` of `src/registry.ts` does.

import vehicles from './vehicles.json' with { type: 'json' };

export const FILES: readonly unknown[] = [vehicles];
