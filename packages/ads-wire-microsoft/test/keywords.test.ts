// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { accountOf } from '../src/account-of.ts';
import { addNegativeKeywords, createKeywords, KEYWORD_NOTES } from '../src/keywords.ts';
import type { WireKeyword, WireResponse } from '../src/wire.ts';
import { BASE_CONTEXT, refusalProblems, runFixtures } from './fixtures.ts';

runFixtures('createKeywords', createKeywords, accountOf);
runFixtures('addNegativeKeywords', addNegativeKeywords, accountOf);

const IDS = { campaignId: '9000000301', adGroupId: '9000000401' };
const keywords = (...texts: string[]): WireKeyword[] =>
  texts.map((text) => ({ text, match: 'phrase' }));

/** Three places, and nothing in the middle one: not even `undefined`. */
function withHole(first: unknown, last = first): unknown[] {
  const list = [first];
  list[2] = last;
  return list;
}

const answered = (json: unknown, status = 200): WireResponse => ({
  status,
  headers: {},
  body: new TextEncoder().encode(JSON.stringify(json)),
});
const batch = (Index: number, Code: number, ErrorCode: string) => ({
  Index,
  Code,
  ErrorCode,
  Message: 'No.',
  Type: 'BatchError',
});
const collection = (extra: object) => ({
  Index: 0,
  Code: null,
  ErrorCode: null,
  Message: null,
  Type: 'BatchErrorCollection',
  ...extra,
});

/** The entries of an answer, each as `id` or the class and outcome of its error. */
function keywordFates(json: unknown, count = 3): string[] {
  const input = { ...IDS, keywords: keywords(...['one', 'two', 'three'].slice(0, count)) };
  const answer = createKeywords.parse(BASE_CONTEXT, input, answered(json));
  if (!answer.ok) return [`whole ${answer.error.class} ${answer.error.field}`];
  return answer.value.map(({ id, error }) =>
    error === null ? String(id) : `${id} ${error.class} ${error.outcome}`,
  );
}

function wordFates(json: unknown): string[] {
  const input = { campaignId: IDS.campaignId, texts: ['free', 'jobs', 'cheap'] };
  const answer = addNegativeKeywords.parse(BASE_CONTEXT, input, answered(json));
  if (!answer.ok) return [`whole ${answer.error.class} ${answer.error.field}`];
  return answer.value.map(({ error }) =>
    error === null ? 'done' : `${error.code} ${error.class} ${error.outcome}`,
  );
}

describe('createKeywords', () => {
  it('refuses an entry without a text, and loses no answer about one', () => {
    const ONE = { text: 'one', match: 'exact' };
    const lists: unknown[][] = [
      withHole(ONE),
      [ONE, null, ONE],
      [ONE, undefined, ONE],
      [ONE, {}, ONE],
    ];
    for (const list of lists) {
      const input = { ...IDS, keywords: list as WireKeyword[] };
      expect(() => createKeywords.build(BASE_CONTEXT, input)).toThrow(/^missing_field: /);
      const read = (json: object) => {
        const answer = createKeywords.parse(BASE_CONTEXT, input, answered(json));
        return answer.ok ? Array.from(answer.value) : answer;
      };
      const made = (text: string, id: string) => ({ text, id, error: null });
      expect(read({ KeywordIds: ['1', '2', '3'], PartialErrors: [] })).toEqual([
        made('one', '1'),
        made('', '2'),
        made('one', '3'),
      ]);
      const PartialErrors = [batch(1, 1517, 'CampaignServiceDuplicateKeyword')];
      expect(read({ KeywordIds: ['1', null, '3'], PartialErrors })).toMatchObject([
        made('one', '1'),
        { text: '', id: null, error: { code: '1517', outcome: 'not_applied' } },
        made('one', '3'),
      ]);
    }
  });

  it('keeps the order around an error in the middle', () => {
    const json = {
      KeywordIds: ['9000000701', null, '9000000703'],
      PartialErrors: [batch(1, 1517, 'CampaignServiceDuplicateKeyword')],
    };
    expect(keywordFates(json)).toEqual(['9000000701', 'null conflict not_applied', '9000000703']);
  });

  it('gives an error without an Index to every keyword, and no id beside it', () => {
    const json = {
      KeywordIds: ['9000000701', null],
      PartialErrors: [{ Code: 1503, ErrorCode: 'CampaignServiceInvalidKeywordText' }],
    };
    // It may mean one of the two only.
    expect(keywordFates(json, 2)).toEqual(['null invalid unknown', 'null invalid unknown']);
  });

  it('says "not applied" only for an error at the Index of the keyword', () => {
    const refused = batch(1, 1517, 'CampaignServiceDuplicateKeyword');
    const json = (error: object) => ({
      KeywordIds: [null, null, '9000000703'],
      PartialErrors: [error],
    });
    for (const Index of [9, -1, null, undefined]) {
      expect(keywordFates(json({ ...refused, Index }))).toEqual([
        'null conflict unknown',
        'null conflict unknown',
        'null conflict unknown',
      ]);
    }
    const both = { ...json(refused), PartialErrors: [refused, { ...refused, Index: null }] };
    expect(keywordFates(both).slice(0, 2)).toEqual([
      'null conflict unknown',
      'null conflict not_applied',
    ]);
    // With one keyword there is no other that the error could mean.
    const one = { KeywordIds: [null], PartialErrors: [{ ...refused, Index: 9 }] };
    expect(keywordFates(one, 1)).toEqual(['null conflict not_applied']);
  });

  it('never takes 0 or a lost number for an id', () => {
    const json = { KeywordIds: [0, Number.MAX_SAFE_INTEGER + 2, '0'], PartialErrors: [] };
    expect(keywordFates(json)).toEqual(Array(3).fill('null unknown unknown'));
  });

  it('lets the ids decide when the list of errors is missing', () => {
    expect(keywordFates({ KeywordIds: ['9000000701', null, '9000000703'] })).toEqual([
      '9000000701',
      'null unknown unknown',
      '9000000703',
    ]);
  });

  it('refuses to read a list of ids of another length', () => {
    const json = { KeywordIds: ['9000000701'], PartialErrors: [] };
    expect(keywordFates(json)).toEqual(['whole unknown KeywordIds']);
  });

  it('takes one id for two keywords for neither of them', () => {
    const lost = 'null unknown unknown';
    const json = { KeywordIds: ['1', 1, '3'], PartialErrors: [] };
    expect(keywordFates(json)).toEqual([lost, lost, '3']);
    // The id beside an error counts too; the error says more than "unreadable" and stays.
    const beside = {
      KeywordIds: ['1', '2', '1'],
      PartialErrors: [batch(2, 1517, 'CampaignServiceDuplicateKeyword')],
    };
    expect(keywordFates(beside)).toEqual([lost, '2', 'null conflict unknown']);
  });

  it('refuses a match type it does not know', () => {
    const input = { ...IDS, keywords: [{ text: 'a', match: 'loose' as never }] };
    const build = () => createKeywords.build(BASE_CONTEXT, input);
    expect(refusalProblems({ code: 'not_supported', field: 'keywords' }, build)).toEqual([]);
  });

  it('takes 100 keywords', () => {
    const texts = Array.from({ length: 100 }, (_, i) => `word ${i}`);
    const request = createKeywords.build(BASE_CONTEXT, { ...IDS, keywords: keywords(...texts) });
    expect(JSON.parse(request.body as string).Keywords).toHaveLength(100);
  });
});

describe('addNegativeKeywords', () => {
  const ids = (...list: (string | null)[]) => [{ Ids: list }];
  const done = ids('9000000801', '9000000802', '9000000803');

  it('refuses an entry that is no text, and loses no answer about one', () => {
    for (const list of [withHole('free', 'jobs'), ['free', null, 'jobs'], ['free', 5, 'jobs']]) {
      const input = { campaignId: IDS.campaignId, texts: list as string[] };
      expect(() => addNegativeKeywords.build(BASE_CONTEXT, input)).toThrow(/^missing_field: /);
      const json = { NegativeKeywordIds: done, NestedPartialErrors: [] };
      expect(addNegativeKeywords.parse(BASE_CONTEXT, input, answered(json))).toEqual({
        ok: true,
        value: ['free', '', 'jobs'].map((text) => ({ text, error: null })),
      });
    }
  });

  it('names the word in the middle', () => {
    const json = {
      NegativeKeywordIds: ids('9000000801', null, '9000000803'),
      NestedPartialErrors: [
        collection({
          BatchErrors: [batch(1, 4335, 'CampaignServiceNegativeKeywordAlreadyExists')],
        }),
      ],
    };
    expect(wordFates(json)).toEqual(['done', '4335 conflict not_applied', 'done']);
  });

  it('never says of a word that it is there when the error does not name it', () => {
    const exists = batch(0, 4335, 'CampaignServiceNegativeKeywordAlreadyExists');
    const json = (error: object) => ({
      NegativeKeywordIds: ids(null, null, '9000000803'),
      NestedPartialErrors: [collection({ BatchErrors: [error] })],
    });
    for (const Index of [9, -1, null, undefined]) {
      expect(wordFates(json({ ...exists, Index }))).toEqual(Array(3).fill('4335 conflict unknown'));
    }
    expect(wordFates(json(exists))).toEqual([
      '4335 conflict not_applied',
      'unreadable unknown unknown',
      'done',
    ]);
  });

  it('never says of several words that they are there when only the campaign has the code', () => {
    const exists = collection({ Code: 4335, BatchErrors: null });
    const json = (NestedPartialErrors: object[], ...list: (string | null)[]) => ({
      NegativeKeywordIds: ids(...list),
      NestedPartialErrors,
    });
    expect(wordFates(json([exists], null, null, null))).toEqual(
      Array(3).fill('4335 conflict unknown'),
    );
    // A word that is named keeps its own error.
    const named = { ...exists, BatchErrors: [batch(1, 4335, 'Exists')] };
    expect(wordFates(json([named], null, null, null))).toEqual([
      '4335 conflict unknown',
      '4335 conflict not_applied',
      '4335 conflict unknown',
    ]);
    // Another refusal of the campaign holds for every word.
    expect(wordFates(json([collection({ Code: 1100 })], null, null, null))).toEqual(
      Array(3).fill('1100 notFound not_applied'),
    );
    const parse = (texts: string[], ...list: null[]) =>
      addNegativeKeywords.parse(
        BASE_CONTEXT,
        { campaignId: IDS.campaignId, texts },
        answered(json([exists], ...list)),
      );
    const unsaid = { error: { code: '4335', outcome: 'unknown' } };
    expect(parse(['free', 'jobs'], null, null)).toMatchObject({ value: [unsaid, unsaid] });
    // With one word there is no other that it could mean.
    const one = { campaignId: IDS.campaignId, texts: ['free'] };
    const answer = addNegativeKeywords.parse(BASE_CONTEXT, one, answered(json([exists], null)));
    expect(answer).toMatchObject({
      value: [{ text: 'free', error: { code: '4335', outcome: 'not_applied' } }],
    });
  });

  it('takes one id for two words for neither of them, and two lists for one campaign for none', () => {
    const lost = 'unreadable unknown unknown';
    const json = { NegativeKeywordIds: ids('1', '2', '1'), NestedPartialErrors: [] };
    expect(wordFates(json)).toEqual([lost, 'done', lost]);
    const two = { NegativeKeywordIds: [...done, ...done], NestedPartialErrors: [] };
    expect(wordFates(two)).toEqual(['whole unknown NegativeKeywordIds']);
  });

  it('cannot read a refused campaign without one place for each word', () => {
    const NestedPartialErrors = [
      collection({ Code: 1100, ErrorCode: 'CampaignServiceInvalidCampaignId', BatchErrors: [] }),
    ];
    for (const NegativeKeywordIds of [[], ids(), null]) {
      expect(wordFates({ NegativeKeywordIds, NestedPartialErrors })).toEqual([
        'whole unknown NegativeKeywordIds',
      ]);
    }
  });

  it('takes a name alone as an error of the campaign', () => {
    const json = {
      NegativeKeywordIds: ids(null, null, null),
      NestedPartialErrors: [collection({ ErrorCode: 'CampaignServiceInvalidCampaignId' })],
    };
    expect(wordFates(json)).toEqual(
      Array(3).fill('CampaignServiceInvalidCampaignId notFound not_applied'),
    );
  });

  it('leaves it open where the campaign has an error and a word an id', () => {
    const json = {
      NegativeKeywordIds: done,
      NestedPartialErrors: [collection({ Code: 1100, BatchErrors: null })],
    };
    expect(wordFates(json)).toEqual(Array(3).fill('1100 notFound unknown'));
  });

  it('does not read an entry that names nothing as "no error"', () => {
    for (const entry of [collection({}), collection({ Code: 0, BatchErrors: [null] })]) {
      const json = { NegativeKeywordIds: done, NestedPartialErrors: [entry] };
      expect(wordFates(json)).toEqual(Array(3).fill('unreadable unknown unknown'));
    }
  });

  it('puts the whole answer in error for words that cannot be read', () => {
    for (const BatchErrors of ['refused', ['refused']]) {
      const json = {
        NegativeKeywordIds: done,
        NestedPartialErrors: [collection({ BatchErrors })],
      };
      expect(wordFates(json)).toEqual(['whole unknown NestedPartialErrors']);
    }
  });

  it('lets the ids decide when the list of errors is missing', () => {
    expect(wordFates({ NegativeKeywordIds: done })).toEqual(['done', 'done', 'done']);
    expect(wordFates({ NegativeKeywordIds: ids('9000000801', null, '9000000803') })).toEqual([
      'done',
      'unreadable unknown unknown',
      'done',
    ]);
  });

  it('puts the whole answer in error for a list of errors that cannot be read', () => {
    for (const NestedPartialErrors of ['refused', {}, ['refused']]) {
      const json = { NegativeKeywordIds: done, NestedPartialErrors };
      expect(wordFates(json)).toEqual(['whole unknown NestedPartialErrors']);
    }
  });

  it('names the list of the answer for a word whose error cannot be read', () => {
    const json = {
      NegativeKeywordIds: ids('9000000801', null, '9000000803'),
      NestedPartialErrors: [collection({ BatchErrors: [{ Index: 1 }] })],
    };
    const input = { campaignId: IDS.campaignId, texts: ['free', 'jobs', 'cheap'] };
    const answer = addNegativeKeywords.parse(BASE_CONTEXT, input, answered(json));
    expect(answer.ok && answer.value.map(({ error }) => error?.field ?? null)).toEqual([
      null,
      'NestedPartialErrors',
      null,
    ]);
  });
});

describe('the notes of the keywords', () => {
  it('are one for each operation and say what a caller must know', () => {
    expect(Object.keys(KEYWORD_NOTES)).toEqual(['createKeywords', 'addNegativeKeywords']);
    expect(KEYWORD_NOTES.createKeywords?.note).toContain('campaignId (the ad group decides');
    expect(KEYWORD_NOTES.addNegativeKeywords?.note).toContain('it is then excluded');
    expect(KEYWORD_NOTES.addNegativeKeywords?.note).toMatch(
      /only when its error names the word or when one word was sent.*With the outcome unknown/,
    );
    for (const { note } of Object.values(KEYWORD_NOTES)) {
      expect(note).toContain('One id for two of them');
      expect(note).toMatch(/without a usable Index .* with the outcome unknown/);
    }
  });

  it('say what is open when the campaign of negative words is refused', () => {
    const { confirmed, note } = KEYWORD_NOTES.addNegativeKeywords ?? {};
    expect(confirmed).toBe(false);
    expect(note).toMatch(/campaign itself is refused.*list of ids is empty.*unreadable/);
  });
});

it('an id beside the error of the whole request leaves the outcome open', () => {
  const answer = (json: object): WireResponse => ({
    status: 200,
    headers: {},
    body: new TextEncoder().encode(JSON.stringify({ ...json, OperationErrors: [{ Code: 1042 }] })),
  });
  const outcomes = (ids: unknown) => [
    createKeywords.parse(
      BASE_CONTEXT,
      { campaignId: '1', adGroupId: '2', keywords: [{ text: 'a', match: 'exact' }] },
      answer({ KeywordIds: ids }),
    ),
    addNegativeKeywords.parse(
      BASE_CONTEXT,
      { campaignId: '1', texts: ['a'] },
      answer({ NegativeKeywordIds: ids }),
    ),
  ];
  for (const ids of [['7'], [{ Ids: ['7'] }], 'x']) {
    for (const result of outcomes(ids)) {
      expect(result).toMatchObject({ ok: false, error: { class: 'policy', outcome: 'unknown' } });
    }
  }
  for (const ids of [null, [], [null]]) {
    for (const result of outcomes(ids)) {
      expect(result).toMatchObject({ ok: false, error: { outcome: 'not_applied' } });
    }
  }
});
