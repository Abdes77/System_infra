// The hashes of `src/change.ts`, each worked out once: the tests over generated plans ask `planChanges` about one
// plan again and again, and most of the time went into the same SHA-256. For `vi.mock` of that file. A plan
// is not changed after the first question about it, so an ad is known by itself, and by its text, because
// the generated plans have the same few ads. All other hashes are known by the text of what they are made of.
import type * as change from '../src/change.ts';

export function withKeptHashes(real: typeof change): typeof change {
  const ofAds = new WeakMap<object, string>();
  const ofTexts = new Map<string, string>();
  const markers = new Map<string, string>();
  const keys = new Map<string, string>();
  return {
    ...real,
    adContentHash: (ad) => {
      const known = ofAds.get(ad);
      if (known !== undefined) return known;
      const text = JSON.stringify(ad);
      const hash = ofTexts.get(text) ?? real.adContentHash(ad);
      ofTexts.set(text, hash);
      ofAds.set(ad, hash);
      return hash;
    },
    objectMarker: (...given) => {
      const key = JSON.stringify(given);
      const marker = markers.get(key) ?? real.objectMarker(...given);
      markers.set(key, marker);
      return marker;
    },
    changeKey: (...given) => {
      const text = JSON.stringify(given);
      const key = keys.get(text) ?? real.changeKey(...given);
      keys.set(text, key);
      return key;
    },
  };
}
