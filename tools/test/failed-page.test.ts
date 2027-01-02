// What a red browser job prints of a failed test's page (tools/e2e/failed-page.mjs): enough to see
// why, and nothing that may be a secret, because everybody can read the logs of this repository.
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import FailedPage, { publicPage } from '../e2e/failed-page.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const page = (...lines: string[]) =>
  [
    '# Error details',
    '```',
    'the error',
    '```',
    '```yaml',
    ...lines,
    '```',
    '```ts',
    'source',
    '```',
  ].join('\n');
const KEY = ['JBSW', 'Y3DP', 'EHPK', '3PXP'];
const TOKEN = '01a2d6dcadc576629d2cb208a81c7a37';

describe('publicPage', () => {
  it('keeps what the page says and which buttons it has', () => {
    const lines = [
      '- main [ref=e2]:',
      '  - heading "Set your password" [level=1] [ref=e3]',
      '  - alert: Too many tries. Wait a minute.',
      '  - button "Send code" [disabled] [ref=e4] [cursor=pointer]',
      '  - combobox "Language":',
      '    - option "en" [selected]',
    ];
    expect(publicPage(page(...lines))).toEqual([
      '- main:',
      '  - heading "Set your password" [level=1]',
      '  - alert: Too many tries. Wait a minute.',
      '  - button "Send code" [disabled]',
      '  - combobox "Language":',
      '    - option "en" [selected]',
    ]);
  });

  it('says of a field only how much stands in it', () => {
    const lines = [
      '- textbox "Password" [ref=e1]: my secret word',
      '- textbox "Email":',
      '  - /placeholder: you@company.com',
      '  - text: who@e2e.test',
      '- textbox "Note":',
      '  - paragraph: my secret word',
      '  - link "my secret word":',
      '- textbox "Empty"',
      '- text: after it',
    ];
    const shown = publicPage(page(...lines));
    expect(shown.join('\n')).not.toMatch(/secret word|who@/);
    expect(shown).toEqual([
      '- textbox "Password": (14 characters)',
      '- textbox "Email":',
      '  - /placeholder: you@company.com',
      '  - text: (12 characters)',
      '- textbox "Note":',
      '  - paragraph: (14 characters)',
      '  - link "(hidden)":',
      '- textbox "Empty"',
      '- text: after it',
    ]);
  });

  it.each([
    ['a field whose name has a colon', `- 'textbox "Password: new" [ref=e9]': my secret word`],
    [
      'what stands in a field whose name has a colon',
      `- 'textbox "It''s: new"':\n  - text: my secret word`,
    ],
    ['a quoted value', '- textbox "Note": "my secret word: 1"'],
    [
      'a row named by the field in it',
      '- row "Acme my secret word":\n  - cell "my secret word":\n    - textbox "Name": my secret word',
    ],
    ['a box around a field', '- checkbox "Allow my secret word"\n- textbox "Who": my secret word'],
    ['a button named by its code', '- button "Show my secret word":\n  - code: my secret word'],
    [
      'a name with quotes in it',
      `- row "a \\"my secret word\\" b":\n  - textbox "N": '"my secret word"'`,
    ],
  ])('leaves out %s', (_what, lines) => {
    const shown = publicPage(page(lines)).join('\n');
    expect(shown).not.toContain('secret word');
    expect(shown).toMatch(/\(\d+ characters\)/);
  });

  it('finds a value again that has a letter YAML writes by its number', () => {
    const shown = publicPage(
      page(
        String.raw`- textbox "N": "a\x07b: secret word"`,
        String.raw`- row "a\u0007b: secret word"`,
        String.raw`- textbox "N": "C:\\x07"`,
      ),
    );
    expect(shown).toEqual([
      '- textbox "N": (16 characters)',
      '- row "(hidden)"',
      '- textbox "N": (6 characters)',
    ]);
  });

  it('keeps its own words when a field holds one of them', () => {
    const fields = ['characters', 'hidden', 'button'].map((value) => `- textbox "N": ${value}`);
    expect(publicPage(page(...fields, '- button "Press"'))).toEqual([
      '- textbox "N": (10 characters)',
      '- textbox "N": (6 characters)',
      '- textbox "N": (6 characters)',
      '- button "Press"',
    ]);
  });

  it('cuts a long line, and is quick with one', () => {
    const [long = '', slashes = ''] = publicPage(
      page(`- text: ${'word '.repeat(200_000)}`, `- text: ${'a/'.repeat(200_000)}`),
    );
    expect(long.length).toBeLessThan(450);
    expect(long).toMatch(/\(cut\)$/);
    expect(slashes).toMatch(/\(cut\)$/);
  });

  it.each([
    ['the query of a link', `- /url: http://x.test/accept?token=abc`, 'abc'],
    ['the fragment of a link', '- /url: http://x.test/p#abc', 'abc'],
    ['a token in a path', `- /url: http://x.test/invite/${TOKEN}`, TOKEN],
    ['a code', '- paragraph: Your code is 123456', '123456'],
    ['a code in groups', '- paragraph: Your code is 123 456', '123'],
    ['a key in groups', `- paragraph: ${KEY.join(' ')}`, 'JBSW'],
    ['a key in one piece', `- text: ${KEY.join('').repeat(2)}`, 'JBSW'],
    ['a key in parts of a code', `- code:\n  - generic: ${KEY[0]}\n  - generic: ${KEY[1]}`, 'JBSW'],
    ['a code by itself', '- code: abc', 'abc'],
    ['a backup code', '- listitem: aB3de-Fg4hi', 'aB3de'],
    ['a backup code on a new line', String.raw`- text: "a\nABCDE-12345"`, 'ABCDE'],
    ['a short key in groups', '- text: key JBSW Y3DP EHPK', 'JBSW'],
    ['a secret of a webhook', '- text: whsec_Ab3/dE5fG7hI9jK1lM3/nO5pQ7rS9tU1vW/xY3zA5', 'nO5p'],
    ['a random token with slashes', '- text: Ab3/dE5fG7hI9jK1lM3/nO5pQ7', 'nO5p'],
    ['a key of a service', '- text: re_AbC12.dEf34', 'dEf34'],
    ['who signs in by an address', '- link: https://user:hunter2@hooks.test/x', 'hunter2'],
  ])('leaves out %s', (_what, line, secret) => {
    const shown = publicPage(page(line)).join('\n');
    expect(shown).not.toContain(secret);
    expect(shown).toMatch(/hidden|characters/);
  });

  it('is empty without a page', () => {
    expect(publicPage('# Error details\n```\nno browser\n```\n')).toEqual([]);
  });
});

describe('the reporter', () => {
  const dir = mkdtempSync(join(tmpdir(), 'failed-page-'));
  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(dir, { recursive: true, force: true });
  });

  it('prints the page of a test that failed, no line of it as a command, and of no other', () => {
    const path = join(dir, 'error-context.md');
    writeFileSync(
      path,
      page(
        '- main:',
        '::error::not a command',
        String.raw`- /placeholder: "one\n::error::two\r::error::three"`,
      ),
    );
    const printed: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((text) => void printed.push(text));
    const reporter = new FailedPage();
    const attachments = [{ name: 'error-context', path }];
    const named = (title: string) => ({ titlePath: () => ['', title], expectedStatus: 'passed' });
    reporter.onTestEnd(named('red'), { status: 'timedOut', attachments });
    reporter.onTestEnd(named('green'), { status: 'passed', attachments });
    reporter.onTestEnd(named('no page'), { status: 'failed', attachments: [] });
    reporter.onEnd();
    expect(printed).toEqual([
      '\nThe page when it failed: red\n  | - main:\n  | ::error::not a command\n  | - /placeholder: one ::error::two ::error::three',
    ]);
  });

  it('stands in every suite that runs on GitHub', () => {
    for (const suite of ['', '.second-factor', '.portal', '.pwa']) {
      const config = readFileSync(join(root, `playwright${suite}.config.ts`), 'utf8');
      expect(config, suite).toContain("['./tools/e2e/failed-page.mjs']");
    }
  });
});

it('no browser test presses "Send code" by a part of the name', () => {
  // "Send code instead" has that part too, and its page stands for a moment while the next one
  // loads: a press there asked for no code, and the test waited for a field that never came.
  const files = readdirSync(join(root, 'e2e'), { recursive: true, encoding: 'utf8' });
  const loose = files
    .filter((file) => file.endsWith('.ts'))
    .filter((file) =>
      /name: (['"`])Send code\1(?!, exact: true)/.test(
        readFileSync(join(root, 'e2e', file), 'utf8'),
      ),
    );
  expect(files.length).toBeGreaterThan(50);
  expect(loose).toEqual([]);
});
