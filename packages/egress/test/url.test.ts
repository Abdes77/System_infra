import { expect, it } from 'vitest';
import { parseUrl } from '../src/index.ts';

// `URL.canParse` answers false for this host after some thousand calls in one process (Node 22).
it('reads a host with an umlaut however often it is asked', () => {
  let refused = 0;
  for (let i = 0; i < 200_000; i++) if (parseUrl('https://müller.de/') === null) refused++;
  expect(refused).toBe(0);
  expect(parseUrl('https://müller.de/')?.hostname).toBe('xn--mller-kva.de');
  for (const no of ['', 'müller.de', 'https://', 'https://xn--a./'])
    expect(parseUrl(no)).toBeNull();
}, 60_000);
