// The line a company pastes into its website (TUI18S07): whatever stands in the title, an HTML
// parser reads one script element with the four values back and nothing else. And the colour the
// line starts with, read from the design at run time.
import { Parser } from 'htmlparser2';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  firstColor,
  firstTitle,
  MAX_TITLE,
  snippetOf,
} from '../../src/views/settings/inbox-setup/website/snippet';

const VALUES = {
  origin: 'https://acme.example.test',
  key: 'wpk_AbCdEfGhIjKlMnOpQrStUvWx',
  color: '#1a2b3c',
};

/** Everything a parser finds in the text, in order: a page would do as it says. */
function parsed(html: string): unknown[] {
  const found: unknown[] = [];
  const parser = new Parser({
    onopentag: (name, attributes) => found.push({ open: name, attributes: { ...attributes } }),
    ontext: (text) => found.push({ text }),
    oncomment: (text) => found.push({ comment: text }),
    onclosetag: (name, implied) => found.push({ close: name, implied }),
  });
  parser.end(html);
  return found;
}

const HOSTILE = [
  'Acme "Roofing" & Sons',
  "O'Brien's",
  '"',
  '" onload="alert(1)',
  "' onload='alert(1)",
  '</script>',
  '"></script><script>alert(1)</script>',
  '--><img src=x onerror=alert(1)><!--',
  '&quot;',
  '&quot; onload=&quot;alert(1)',
  '&amp;quot;&#34;&#x22;&lt',
  'two\nlines',
  'two\r\nlines',
  'a\ttab and a \u000bvertical one',
  'one\u2028two\u2029three',
  '\u200fشركة\u200e "Acme"',
  '\u202egnp.exe\u202c',
  'data-key="wpk_other" src="https://evil.example/x.js"',
  '`alert(1)` \\" \\u0022 %22',
  ' = / > < 😀 \u200d ',
];

describe('the line for the website', () => {
  it('is the one agreed on', () => {
    expect(snippetOf({ ...VALUES, title: 'Acme' })).toBe(
      '<script async src="https://acme.example.test/widget/v1/chat.js" data-key="wpk_AbCdEfGhIjKlMnOpQrStUvWx" data-title="Acme" data-color="#1a2b3c"></script>',
    );
  });

  it('has 20 hostile titles to stand', () => {
    expect(new Set(HOSTILE).size).toBe(20);
  });

  it.each(HOSTILE)('gives the four values back and no further attribute: %j', (title) => {
    const line = snippetOf({ ...VALUES, title });
    expect(parsed(line)).toEqual([
      {
        open: 'script',
        attributes: {
          async: '',
          src: `${VALUES.origin}/widget/v1/chat.js`,
          'data-key': VALUES.key,
          'data-title': title,
          'data-color': VALUES.color,
        },
      },
      { close: 'script', implied: false },
    ]);
    // One line, with nothing in it that cannot be seen.
    expect(line).not.toMatch(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u);
  });

  it('escapes every value, not the title alone', () => {
    const bad = '"><img src=x>\n';
    const [script, ...rest] = parsed(
      snippetOf({ origin: `https://a.test${bad}`, key: bad, title: bad, color: bad }),
    ) as [{ attributes: Record<string, string> }];
    expect(rest).toEqual([{ close: 'script', implied: false }]);
    expect(script.attributes).toEqual({
      async: '',
      src: `https://a.test${bad}/widget/v1/chat.js`,
      'data-key': bad,
      'data-title': bad,
      'data-color': bad,
    });
  });

  it('writes each sign that could end an attribute, in either quotes, as a reference', () => {
    expect(snippetOf({ ...VALUES, title: `&<>"'\n` })).toContain(
      'data-title="&amp;&lt;&gt;&quot;&#39;&#10;"',
    );
  });

  it('leaves out what no HTML can carry', () => {
    const line = snippetOf({ ...VALUES, title: 'A\0B\u0085C\u009fD\ud800E' });
    expect(line).toContain('data-title="ABCDE"');
  });
});

describe('what a line starts with', () => {
  afterEach(() => {
    document.documentElement.removeAttribute('style');
    vi.restoreAllMocks();
  });

  it("cuts the workspace's name to what the chat takes, never through a sign", () => {
    expect(firstTitle('  Acme  ')).toBe('Acme');
    expect(firstTitle('a'.repeat(70))).toBe('a'.repeat(MAX_TITLE));
    const cut = firstTitle(`${'a'.repeat(59)}😀b`);
    expect(cut).toBe('a'.repeat(59));
  });

  it("takes the workspace's main colour from the design as it stands", () => {
    document.documentElement.style.setProperty('--primary', '#0F766E');
    expect(firstColor().toLowerCase()).toBe('#0f766e');
    document.documentElement.style.setProperty('--primary', '#7c3aed');
    expect(firstColor()).toBe('#7c3aed');
  });

  it('has the browser paint a colour written another way', () => {
    const brush = {
      fillStyle: '',
      fillRect: vi.fn(),
      getImageData: () => ({ data: Uint8ClampedArray.from([23, 5, 255, 255]) }),
    };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(brush as never);
    document.documentElement.style.setProperty('--primary', 'oklch(0.205 0 0)');
    expect(firstColor()).toBe('#1705ff');
    expect(brush.fillStyle).toBe('oklch(0.205 0 0)');
  });

  it('is a colour in any case', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    document.documentElement.style.setProperty('--primary', 'oklch(0.205 0 0)');
    expect(firstColor()).toMatch(/^#[0-9a-f]{6}$/);
  });
});
