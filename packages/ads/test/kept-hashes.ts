// The hashes of `src/change.ts`, each worked out once: the tests over generated plans ask `planChanges` about one
// plan again and again, and most of the time went into the same SHA-256. For `vi.mock` of that file. A plan
// is not changed after the first question about it, so an ad is known by itself, and by its text, because
// the generated plans have the same few ads. All other hashes are known by all that is given for them: a marker
// by its four texts, the key of a change by the text of it, in which the number of an ad stands for the ad.
import type * as change from '../src/change.ts';

type Ad = Parameters<typeof change.adContentHash>[0];

/** The map in a map; made when there is none yet. */
function within<Key, Inner>(maps: Map<Key, Map<string | null, Inner>>, key: Key) {
  let inner = maps.get(key);
  if (inner === undefined) {
    inner = new Map();
    maps.set(key, inner);
  }
  return inner;
}

export function withKeptHashes(real: typeof change): typeof change {
  interface KnownAd {
    /** Another one for every other text. */
    number: number;
    hash: string | undefined;
  }
  const ofAds = new WeakMap<object, KnownAd>();
  const ofTexts = new Map<string, KnownAd>();
  const knownAd = (ad: Ad): KnownAd => {
    let known = ofAds.get(ad);
    if (known === undefined) {
      const text = JSON.stringify(ad);
      known = ofTexts.get(text) ?? { number: ofTexts.size, hash: undefined };
      ofTexts.set(text, known);
      ofAds.set(ad, known);
    }
    return known;
  };
  /** By account, plan, path and content hash. */
  const markers = new Map<
    string,
    Map<string | null, Map<string | null, Map<string | null, string>>>
  >();
  const keys = new Map<string, string>();
  return {
    ...real,
    adContentHash: (ad) => {
      const known = knownAd(ad);
      known.hash ??= real.adContentHash(ad);
      return known.hash;
    },
    objectMarker: (accountId, planId, path, contentHash) => {
      const ofPath = within(within(within(markers, accountId), planId), path);
      const marker =
        ofPath.get(contentHash) ?? real.objectMarker(accountId, planId, path, contentHash);
      ofPath.set(contentHash, marker);
      return marker;
    },
    changeKey: (accountId, basis, action) => {
      const told =
        action.kind === 'create_ad' ? { ...action, ad: knownAd(action.ad).number } : action;
      const text = JSON.stringify([accountId, basis, told]);
      const key = keys.get(text) ?? real.changeKey(accountId, basis, action);
      keys.set(text, key);
      return key;
    },
  };
}
