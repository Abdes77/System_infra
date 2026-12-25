// A comment's body as parts: text, mentions and `https://` links, and nothing else.
import { describe, expect, it } from 'vitest';
import { type BodyPart, mentionedIn, parseBody } from '../../src/blocks/timeline/body.ts';
import { BEN, SARA } from './helpers.tsx';

const text = (s: string): BodyPart => ({ t: 'text', text: s });
const link = (href: string): BodyPart => ({ t: 'link', href });
const mention = (id: string): BodyPart => ({ t: 'mention', id });

describe('parseBody', () => {
  it('finds mentions and links between text, and keeps line breaks', () => {
    expect(parseBody(`Hi @[${SARA}],\nsee https://example.com/a?b=1#c now`)).toEqual([
      text('Hi '),
      mention(SARA),
      text(',\nsee '),
      link('https://example.com/a?b=1#c'),
      text(' now'),
    ]);
    expect(parseBody('')).toEqual([]);
    expect(parseBody(`@[${SARA}]@[${BEN}]`)).toEqual([mention(SARA), mention(BEN)]);
  });

  it.each(['.', ',', ';', ':', '!', '?', ')', ').', '?!'])(
    'leaves a closing "%s" out of the address',
    (end) => {
      expect(parseBody(`(https://example.com/x${end}`)).toEqual([
        text('('),
        link('https://example.com/x'),
        text(end),
      ]);
    },
  );

  it.each([
    '<img src=x onerror=alert(1)>',
    '<b>bold</b>',
    '**bold** [x](y) `code`',
    'javascript:alert(1)',
    '[x](javascript:alert(1))',
    'http://example.com',
    'data:text/html,<script>alert(1)</script>',
    'mailto:a@example.com www.example.com',
    'https://',
    'https://...',
    'https:// example',
    '@[Sara]',
    `@${SARA}`,
    `@[${SARA}`,
    `@[${SARA}0]`,
  ])('keeps %j as text', (body) => {
    expect(parseBody(body)).toEqual([text(body)]);
  });

  it('reads an id in capital letters, as the server does', () => {
    expect(parseBody(`@[${SARA.toUpperCase()}]`)).toEqual([mention(SARA)]);
  });

  it('names each mentioned person once', () => {
    expect(mentionedIn(`@[${BEN}] @[${SARA}] @[${BEN}]`)).toEqual([BEN, SARA]);
    expect(mentionedIn('nobody')).toEqual([]);
  });

  it('reads a hostile run of punctuation in one pass', () => {
    // The longest body the server takes. Tried anew at each character, a run this long takes 50
    // million steps; 20 such bodies then take about two seconds.
    const run = ').'.repeat(4_990);
    const start = performance.now();
    for (let i = 0; i < 20; i += 1) {
      expect(parseBody(`https://a${run}b`)).toEqual([link(`https://a${run}b`)]);
      expect(parseBody(`https://a${run}`)).toEqual([link('https://a'), text(run)]);
    }
    expect(performance.now() - start).toBeLessThan(500);
  });

  it('loses nothing, and links nothing but https addresses, in 500 generated bodies', () => {
    const pieces = [
      `@[${SARA}]`,
      '@[',
      ']',
      'https://a.b/c',
      'https://',
      ').',
      ' ',
      '\n',
      '<a href="x">',
      'javascript:',
      '\u{1F600}',
      '\u0633\u0644\u0627\u0645',
      'word',
    ];
    // A fixed sequence (a linear congruential generator), so that a failure repeats.
    let seed = 7;
    const next = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return Math.floor((seed / 2147483648) * n);
    };
    for (let i = 0; i < 500; i += 1) {
      const body = Array.from({ length: next(12) }, () => pieces[next(pieces.length)]).join('');
      const parts = parseBody(body);
      const back = parts.map((p) =>
        p.t === 'text' ? p.text : p.t === 'link' ? p.href : `@[${p.id}]`,
      );
      expect(back.join('')).toBe(body);
      for (const p of parts) if (p.t === 'link') expect(p.href).toMatch(/^https:\/\/\S+$/);
    }
  });
});
