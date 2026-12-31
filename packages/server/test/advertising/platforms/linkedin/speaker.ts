// LinkedIn as the wire meets it, for tests (Q41.1503): it reads a request and answers in LinkedIn's own
// form. Of the wire's package only types are used, here and in `speaker/`.
import type { WireResponse } from '@erp/ads-wire-linkedin';
import { sayError } from './speaker/errors.ts';
import { hear, SAME_REQUEST } from './speaker/hear.ts';
import { sayValue, type Traits } from './speaker/say.ts';
import type { Heard, Speaker } from './speaker-types.ts';

export { SAME_REQUEST, type Traits };

export interface LinkedInSpeaker extends Speaker {
  /**
   * How often LinkedIn counts each result it said it took, by `<conversionId> <key>`: once, also when it
   * was sent again, and with `repeatCountsTwice` each time. No page says which it is.
   */
  counted(): ReadonlyMap<string, number>;
}

export function linkedinSpeaker(traits: Traits = {}): LinkedInSpeaker {
  const times = new Map<string, number>();
  const count = ({ input }: Heard) => {
    const { conversionId, results } = input as { conversionId: string; results: { key: string }[] };
    for (const { key } of results) {
      const id = `${conversionId} ${key}`;
      times.set(id, traits.repeatCountsTwice ? (times.get(id) ?? 0) + 1 : 1);
    }
  };
  return {
    platform: 'linkedin',
    hear,
    say(heard, result): WireResponse {
      if (!result.ok) return sayError(heard, result.code, traits);
      const answer = sayValue(heard, result.value, traits);
      if (heard.operation === 'sendResults' && answer.status === 201) count(heard);
      return answer;
    },
    counted: () => new Map(times),
  };
}
