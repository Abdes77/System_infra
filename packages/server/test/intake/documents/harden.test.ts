// What the reviews left (TIMPU2S08): one test, titled `left:`, for each point that was repaired. The
// refusals of the provider run through the real adapter and the AI SDK with a stubbed `fetch`.
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { askModel } from '../../../src/adapters/model.ts';
import { checkPiece, findValue } from '../../../src/intake/documents/answer.ts';
import { intakeExtractHooks } from '../../../src/intake/documents/extract.ts';
import type { ExtractState, ShownLine } from '../../../src/intake/documents/types.ts';
import { neutral } from '../../../src/knowledge/model.ts';
import {
  clear,
  dishes,
  freshState,
  lineOf,
  openedState,
  read,
  sumOf,
  world,
} from './extract-support.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const doc = (...texts: string[]): ShownLine[] =>
  texts.map((text, at) => ({
    line: at + 1,
    page: 1,
    role: 'text',
    text,
    sent: neutral(text),
    own: true,
  }));
/** The value in a line; `others` are the other cells of its row. */
const find = (value: string, text: string, others: string[] = []): string | null =>
  findValue(value, doc(text), { others, taken: [] })?.text ?? null;

describe('a minus before the currency of a value', () => {
  it('left: `$5` is no value of `-$5`', () => {
    for (const sign of ['-', '−', '–', '+']) {
      expect(find('$5', `Refund ${sign}$5`)).toBeNull();
      expect(find('5', `Refund ${sign}$5`)).toBeNull();
      expect(find(`${sign}$5`, `Refund ${sign}$5`)).toBe(`${sign}$5`);
    }
    expect(find('US$5', 'Refund -US$5')).toBeNull();
    expect(find('$5', 'Tea $5')).toBe('$5');
    expect(find('$9', '$5-$9')).toBe('$9');
  });

  it('left: `€ 5` is no value of `-€ 5`', () => {
    for (const space of [' ', '\u00a0', '\u202f']) {
      expect(find(`€${space}5`, `Refund -€${space}5`)).toBeNull();
      expect(find('5', `Refund -€${space}5`)).toBeNull();
      expect(find(`-€${space}5`, `Refund -€${space}5`)).toBe(`-€${space}5`);
    }
    // The minus of mathematics is one over a space too, a hyphen there is the sign of a list.
    expect(find('€ 5', '− € 5')).toBeNull();
    expect(find('5', '− € 5')).toBeNull();
    expect(find('€ 5', '- € 5')).toBe('€ 5');
  });

  it('left: `kr 5` is no value of `-kr 5`, nor with an ISO code', () => {
    for (const mark of ['kr', 'Kr', 'kr.', 'SEK', 'EUR']) {
      for (const gap of ['', ' ', '\u00a0']) {
        const amount = `${mark}${gap}5`;
        expect(find(amount, `Rabatt -${amount}`), amount).toBeNull();
        expect(find('5', `Rabatt -${amount}`), amount).toBeNull();
        expect(find(`-${amount}`, `Rabatt -${amount}`), amount).toBe(`-${amount}`);
        expect(find(amount, `Te ${amount}`), amount).toBe(amount);
        expect(find(amount, `- ${amount}`), amount).toBe(amount);
        expect(find('5', `Te ${amount}`), amount).toBe('5');
      }
    }
    expect(find('kr 10', 'kr 5-kr 10')).toBe('kr 10');
    // No currency: the hyphen before the word is the sign of a list, or a part of the word.
    expect(find('Rum 5', '-Rum 5')).toBe('Rum 5');
    expect(find('RUM 5', '-RUM 5')).toBe('RUM 5');
    expect(find('kr', '-kr')).toBe('kr');
    expect(find('5', '-stek 5')).toBe('5');
  });

  it('left: an opening bracket before the currency is a minus when it holds nothing but the amount', () => {
    for (const amount of ['$5', '£5.00', '€ 1.250,00', 'kr 5', 'SEK 1 250']) {
      const number = amount.replace(/^\D+/, '');
      expect(find(amount, `Refund (${amount})`), amount).toBeNull();
      expect(find(number, `Refund (${amount})`), amount).toBeNull();
      expect(find(`(${amount})`, `Refund (${amount})`), amount).toBe(`(${amount})`);
    }
    expect(find('£5', 'Lunch (£5 with soup)')).toBe('£5');
    expect(find('£5', 'Lunch (£5 or £7)')).toBe('£5');
    expect(find('£7', 'Lunch (£5 or £7)')).toBe('£7');
    expect(find('EXT 5', 'Telefon (EXT 5)')).toBe('EXT 5');
  });
});

describe('a minus before the currency, found by the review', () => {
  it('left: `$5` is no value of `-US$5` or `(US$5)`', () => {
    for (const mark of ['US', 'A', 'R']) {
      expect(find('$5', `Refund -${mark}$5`), mark).toBeNull();
      expect(find('$ 5', `Refund -${mark}$ 5`), mark).toBeNull();
      expect(find('$5', `Refund (${mark}$5)`), mark).toBeNull();
      expect(find('$5', `Tea ${mark}$5`), mark).toBe('$5');
      expect(find('$5', `- ${mark}$5`), mark).toBe('$5');
    }
  });

  it('left: more than one space between the currency and the number hides no minus', () => {
    for (const mark of ['kr', 'SEK', '€', 'US$']) {
      for (const gap of ['  ', ' \u00a0 ']) {
        const amount = `${mark}${gap}5`;
        for (const text of [`Rabatt -${amount}`, `Rabatt (${amount})`]) {
          expect(find(`${mark} 5`, text), text).toBeNull();
          expect(find('5', text), text).toBeNull();
        }
        expect(find(`${mark} 5`, `Te ${amount}`), amount).toBe(amount);
        expect(find('5', `Te ${amount}`), amount).toBe('5');
      }
    }
  });

  it('left: long runs of currencies and spaces take no square time', () => {
    const started = performance.now();
    for (const part of ['-kr ', '-US$', '(SEK 5) ', '- € ']) {
      const text = part.repeat(Math.floor(20_000 / part.length));
      find('kr 5', `${text}5`);
      find('5', `${text}5`);
    }
    find('5', `${'5 '.repeat(5_000)}-kr${' '.repeat(10_000)}5`);
    expect(performance.now() - started).toBeLessThan(2_000);
  });
});

describe('a part of a number', () => {
  it('left: `5` and `½` of `5 ½` are values only when the row holds the other', () => {
    expect(find('5', 'Boil 5 ½ min')).toBeNull();
    expect(find('½ min', 'Boil 5 ½ min')).toBeNull();
    expect(find('5 ½ min', 'Boil 5 ½ min')).toBe('5 ½ min');
    expect(find('1 250', 'Dose 1 250 ½')).toBeNull();
    expect(find('2', '2 ½ l milk', ['½ l', 'milk'])).toBe('2');
    expect(find('½ l', '2 ½ l milk', ['2', 'milk'])).toBe('½ l');
    expect(find('½ l', 'Milk ½ l')).toBe('½ l');
  });

  it('left: a prime between digits keeps a number whole', () => {
    expect(find('250', '1\u2032250 kr')).toBeNull();
    expect(find('1', '1\u2032250 kr')).toBeNull();
    expect(find('1\u2032250', '1\u2032250 kr')).toBe('1\u2032250');
  });

  it('left: a number whose last digit is struck through is not that number', () => {
    expect(find('250', '250\u0336 kr')).toBeNull();
    expect(find('5', 'Tea 5\u0336 4')).toBeNull();
    expect(find('4', 'Tea 5\u0336 4')).toBe('4');
  });
});

describe('a column of dropped rows', () => {
  it('left: a new column that only a dropped row filled is not added', () => {
    const known = [{ id: 't1', name: 'Menu', columns: ['Item', 'Price'] }];
    const checked = checkPiece({
      piece: { kind: 'lines', id: 'l1-1', page: 1, from: 1, to: 1 },
      shown: doc('Coffee 3.00 hot'),
      tables: known,
      object: {
        tables: [
          { table: 't1', columns: ['Dish'], rows: [{ lines: [1], cells: ['Coffee'] }] },
          {
            table: 't1',
            columns: ['Item', 'Price', 'Serving'],
            rows: [{ lines: [1], cells: ['Coffee', '3.00', 'hot'] }],
          },
        ],
      },
    });
    if (!checked.ok) throw new Error('test: the answer did not fit the schema');
    expect(checked.rows.map(({ cells }) => cells)).toEqual([
      { Item: 'Coffee', Price: '3.00', Serving: 'hot' },
    ]);
    expect(checked.tables[0]?.columns).toEqual(['Item', 'Price', 'Serving']);
    // `Dish` is gone and is not told of; `Serving` is no word of the document either.
    expect(checked.notices).toEqual({ row_shape: 1, column_named_by_ai: 1 });
  });
});

describe('a refusal that concerns the account', () => {
  afterEach(() => {
    clear();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /** The real adapter with a key; the provider refuses every request in this way. */
  function refusing(status: number, type: string, message: (user: string) => string) {
    const made = world();
    intakeExtractHooks.ask = askModel;
    intakeExtractHooks.ready = null;
    for (const name of ['AI_TASK_OVERRIDES', 'AI_FALLBACK_MODEL', 'AI_BEDROCK_REGION']) {
      vi.stubEnv(name, '');
    }
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-test');
    vi.stubEnv('AI_MODEL', 'claude-opus-5-5');
    const fetched = vi.fn(async (_url: unknown, init: { body: string }) => {
      const body = JSON.parse(init.body) as { messages: { content: { text: string }[] }[] };
      const user = body.messages[0]?.content[0]?.text as string;
      return new Response(
        JSON.stringify({ type: 'error', error: { type, message: message(user) } }),
        { status, headers: { 'content-type': 'application/json' } },
      );
    });
    vi.stubGlobal('fetch', fetched);
    return { ...made, fetched };
  }

  /** The run stops, and a later one can go on as if nothing had been asked. */
  async function stops(status: number, type: string, message: string): Promise<void> {
    const states: ExtractState[] = [
      openedState(),
      openedState({
        open: [{ piece: { id: 'l1-5', page: 1, kind: 'lines', from: 1, to: 5 }, tries: 1 }],
      }),
      freshState(),
    ];
    for (const state of states) {
      const { written, fetched } = refusing(status, type, () => message);
      const heard = vi.spyOn(console, 'error').mockImplementation(() => {});
      const result = await read(dishes(100), state);
      expect(result).toMatchObject({ ended: 'unavailable', rows: [], unused: [] });
      // The page counts once for the document, as before every turn; nothing else is changed.
      expect(result.state).toEqual({ ...state, pagesCounted: [1] });
      expect(result.usage.tokens).toBe(0);
      expect(sumOf(written, 'ai_tokens')).toBe(0);
      expect(fetched.mock.calls.length).toBeLessThanOrEqual(4);
      expect(heard).not.toHaveBeenCalled();
      expect(JSON.stringify(result)).not.toContain(message);
    }
  }

  const statuses: [number, string, string][] = [
    [401, 'authentication_error', 'invalid x-api-key'],
    [402, 'billing_error', 'There is an issue with your payment information.'],
    [403, 'permission_error', 'Your API key does not have permission to use this resource.'],
  ];
  for (const [status, type, message] of statuses) {
    it(`left: status ${status} ends the run as unavailable, every piece as it was`, async () => {
      await stops(status, type, message);
    });
  }

  it('left: a 400 that says the credit balance is too low ends the run as unavailable, every piece as it was', async () => {
    await stops(
      400,
      'invalid_request_error',
      'Your credit balance is too low to access the API. Please go to Plans & Billing to buy credits.',
    );
  });

  it('left: a 400 that says the spending limit is reached or the account is off ends the run as unavailable', async () => {
    for (const message of [
      'You have reached your specified API usage limits. You will regain access on 2027-01-01 at 00:00 UTC.',
      'This organization has been disabled.',
    ]) {
      await stops(400, 'invalid_request_error', message);
    }
  });

  it('left: a 400 whose type names billing ends the run as unavailable, every piece as it was', async () => {
    await stops(400, 'billing_error', 'The request was refused.');
  });

  it('left: an ordinary 400 stays a failure of its piece, also when it repeats a document about credit', async () => {
    const lines = [lineOf(1, 'Your credit balance is too low, see billing'), ...dishes(9, 2)];
    for (const message of [
      () => 'messages.0.content: text content blocks must be non-empty',
      (user: string) => `messages.0.content is refused: ${user}`,
      (user: string) => `messages.0.content is refused: "${user.split('| ')[1]}"`,
      (user: string) => `messages.0.content can't be read: '${user.split('| ')[1]}'`,
    ]) {
      const { written } = refusing(400, 'invalid_request_error', message);
      const { ended, state } = await read(lines, openedState());
      expect(ended).toBe('done');
      expect(state).toMatchObject({ done: [], open: [], notices: { pieces_unread: 2 } });
      expect(state.unread).toEqual([{ id: 'l1-10', page: 1, kind: 'lines', from: 1, to: 10 }]);
      expect(sumOf(written, 'ai_tokens')).toBe(0);
    }
  });
});
