// A brief of the AI task `ads.text`, made up for the tests of its request and of `writeAdTexts`, and
// what a model may answer to it.
import type { AdText } from '@erp/ads-text';
import type { ModelTurn } from '../../../src/adapters/model.ts';
import type { AdsTextInput } from '../../../src/ai/ads-text/types.ts';

export const adText = (over: Partial<AdText> = {}): AdText => ({
  headlines: [],
  longHeadlines: [],
  descriptions: [],
  primaryTexts: [],
  paths: [],
  businessName: '',
  ...over,
});

export const adsInput = (over: Partial<AdsTextInput> = {}): AdsTextInput => ({
  platform: 'google',
  textKind: 'search',
  language: 'en-US',
  categories: ['housing'],
  goal: 'calls',
  business: {
    name: 'Quillmar Plumbing',
    what: 'Repairs sinks and drains',
    where: 'Mesa, Arizona',
    tone: 'calm',
  },
  offer: 'Drain check',
  audience: 'Home owners in Mesa',
  keywords: ['drain repair', 'plumber mesa'],
  facts: {
    proven: ['since 1998'],
    brands: ['Quillmar'],
    otherBrands: ['Dorvane Pipes'],
  },
  earlier: [
    {
      text: adText({
        headlines: ['Sinks and drains'],
        longHeadlines: ['A calm plumber for your sink'],
        descriptions: ['We repair sinks.'],
        primaryTexts: ['Water on the floor? Call us.'],
        paths: ['drains'],
        businessName: 'Quillmar',
      }),
      verdict: 'worse',
    },
  ],
  variants: 2,
  ...over,
});

/** A copy with `change` applied to every string at any depth, whatever its type says. */
export function mapStrings<T>(value: T, change: (text: string) => string): T {
  const map = (one: unknown): unknown => {
    if (typeof one === 'string') return change(one);
    if (Array.isArray(one)) return one.map(map);
    if (one !== null && typeof one === 'object') {
      return Object.fromEntries(Object.entries(one).map(([key, inner]) => [key, map(inner)]));
    }
    return one;
  };
  return map(value) as T;
}

/** Every string of a value, at any depth. */
export function stringsOf(value: unknown): string[] {
  const found: string[] = [];
  mapStrings(value, (text) => {
    found.push(text);
    return text;
  });
  return found;
}

/** One turn of a model as the adapter gives it; `usage` is 100 in and 20 out. */
export const turnOf = (over: Partial<ModelTurn> = {}): ModelTurn => ({
  text: '',
  toolCalls: [],
  tokens: 120,
  usage: { input: 100, output: 20, cacheRead: 60, cacheWrite: 5 },
  model: 'scripted',
  stop: 'end',
  ...over,
});

/** A turn that answers these texts. */
export const answering = (...texts: unknown[]): ModelTurn => turnOf({ object: { texts } });

/** mulberry32: a number from 0 up to 1, the same row for the same seed. */
export function randomFrom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** Every string an error carries: names of its members, message, stack, cause, at any depth. */
export function heldBy(error: unknown): string {
  const seen = new Set<unknown>();
  const held: string[] = [];
  const visit = (value: unknown): void => {
    if (value === null || (typeof value !== 'object' && typeof value !== 'function')) {
      held.push(String(value));
      return;
    }
    if (seen.has(value)) return;
    seen.add(value);
    for (const key of Reflect.ownKeys(value)) {
      held.push(String(key));
      visit(Reflect.get(value, key));
    }
  };
  visit(error);
  return held.join('\n');
}
