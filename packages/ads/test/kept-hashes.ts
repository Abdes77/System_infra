// The hashes of `src/change.ts`, each worked out once: the tests over generated plans ask `planChanges` about one
// plan again and again, and most of the time went into the same SHA-256. For `vi.mock` of that file. A plan
// is not changed after the first question about it, so an ad is known by itself.
import type * as change from '../src/change.ts';

export function withKeptHashes(real: typeof change): typeof change {
  const ofAds = new WeakMap<object, string>();
  const markers = new Map<string, string>();
  return {
    ...real,
    adContentHash: (ad) => {
      const hash = ofAds.get(ad) ?? real.adContentHash(ad);
      ofAds.set(ad, hash);
      return hash;
    },
    objectMarker: (...given) => {
      const key = JSON.stringify(given);
      const marker = markers.get(key) ?? real.objectMarker(...given);
      markers.set(key, marker);
      return marker;
    },
  };
}
