// A brief of the AI task `ads.text`, made up for the tests of its request.
import type { AdText } from '@erp/ads-text';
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
