import { expect, it } from 'vitest';
import { isUrl } from '../src/url.ts';

// `URL.canParse` answers false for this host after some thousand calls in one process (Node 22).
it('takes a host with an umlaut however often it is asked', () => {
  let refused = 0;
  for (let i = 0; i < 200_000; i++) if (!isUrl('https://müller.de/')) refused++;
  expect(refused).toBe(0);
  expect(isUrl('https://')).toBe(false);
}, 60_000);
