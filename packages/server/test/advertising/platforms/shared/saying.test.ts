// @vitest-environment node
// The speaker's check, what is said: the toy passes, and each mistake of a speaker, a wire or a list is
// found by its own rule and by no other.
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import type { WireError, WireResponse } from '../../../../src/advertising/transport/wire-types.ts';
import type { RecordedFixture } from './fixtures.ts';
import type { AnyOperation } from './kit.ts';
import type { Heard, Json, SayResult } from './speaker.ts';
import { csvForm, type SayingSubject, sayingProblems } from './speaker-check.ts';
import { toySaying } from './toy/kit.ts';

const toy = toySaying();
const names = [...toy.kit.operations.keys()];
type Members = Record<string, Json>;
type Say = (heard: Heard, result: SayResult) => WireResponse;

const textOf = ({ body }: WireResponse) => new TextDecoder().decode(body);
const withText = (answer: WireResponse, text: string): WireResponse => ({
  ...answer,
  body: new TextEncoder().encode(text),
});
const without = (value: Members, name: string): Members =>
  Object.fromEntries(Object.entries(value).filter(([one]) => one !== name));

/** The toy with a speaker that says something else. */
const speaking = (change: (say: Say) => Say, more: Partial<SayingSubject> = {}): SayingSubject => ({
  ...toy,
  ...more,
  speakerFor(fixture, foreign) {
    const speaker = toy.speakerFor(fixture, foreign);
    return { ...speaker, say: change(speaker.say) };
  },
});
/** Its good answers to one operation have another body. */
const answering = (operation: string, change: (body: Members) => Members) =>
  speaking((say) => (heard, result) => {
    const answer = say(heard, result);
    if (!result.ok || heard.operation !== operation || answer.status !== 200) return answer;
    return withText(answer, JSON.stringify(change(JSON.parse(textOf(answer)))));
  });
/** Its wire reads errors in another way: every operation, or one. */
function reading(
  change: (error: WireError, status: number) => WireError,
  only = names,
  subject = toy,
): SayingSubject {
  const operations = new Map<string, AnyOperation>(
    [...subject.kit.operations].map(([name, good]) => [
      name,
      {
        ...good,
        parse(ctx, input, response) {
          const read = good.parse(ctx, input, response);
          if (read.ok || !only.includes(name)) return read;
          return { ok: false, error: change(read.error, response.status) };
        },
      },
    ]),
  );
  return { ...subject, kit: { ...subject.kit, operations } };
}
const recorded = (name: string): RecordedFixture => {
  const found = toy.fixtures.find((one) => one.name === name);
  if (!found) throw new Error(`no ${name}`);
  return found;
};
const withFixtures = (...more: RecordedFixture[]) => {
  const own = new Set(more.map(({ name }) => name));
  return [...toy.fixtures.filter(({ name }) => !own.has(name)), ...more];
};

/** Something is found, and each finding is one of this rule. */
function foundOnly(subject: SayingSubject, rule: RegExp, ...where: string[]) {
  const problems = sayingProblems(subject);
  expect(problems).not.toEqual([]);
  for (const one of problems) expect(one).toMatch(rule);
  for (const one of where) expect(problems.join('\n')).toContain(one);
}

it('the toy passes', () => {
  expect(sayingProblems(toy)).toEqual([]);
});

describe('a broken speaker is found', () => {
  it('that renames a member the wire does not read', () => {
    const renamed = answering('getObject', ({ currency = null, ...body }) => ({
      ...body,
      currency_code: currency,
    }));
    foundOnly(
      renamed,
      /^getObject.*: body\.currency(_code is in none that is recorded| is missing)$/,
      'getObject/answer.json',
      'getObject, given "yen"',
    );
  });

  it('that says an amount as text, which the wire reads all the same', () => {
    const asText = answering('toyAds.extra', (body) => ({
      ...body,
      balance_minor: String(body.balance_minor),
    }));
    foundOnly(asText, /^toyAds\.extra.*: body\.balance_minor is a string, not a number$/);
  });

  it('that drops the cursor of the next page', () => {
    const dropped = answering('listAccounts', (body) => ({ ...body, next: null }));
    foundOnly(
      dropped,
      /^(listAccounts|manager\.findAccounts).*"nextCursor" is read as null, not as "c\d"$/,
      'listAccounts, given "a page in the middle"',
    );
    foundOnly(
      answering('listAccounts', (body) => without(body, 'next')),
      /^(listAccounts|manager\.findAccounts).*: (body\.next is missing|is read as the error unread)/,
    );
  });

  it('that swaps two columns of a CSV', () => {
    const swap = (text: string) => text.replace(/^(\w+),(\w+)/gm, '$2,$1');
    const swapped = speaking((say) => (heard, result) => {
      const answer = say(heard, result);
      const isFile = heard.operation === 'readFigures' && result.ok;
      return isFile ? withText(answer, swap(textOf(answer))) : answer;
    });
    foundOnly(
      swapped,
      /^readFigures.*: (is read as the error unreadable|body is the columns campaign_id,day,spend,clicks, not the columns day,campaign_id,spend,clicks$)/,
      'the columns campaign_id,day',
    );
  });

  it('that gives an error the form of an answer', () => {
    const inside = speaking((say) => (heard, result) => {
      const answer = say(heard, result);
      if (result.ok) return answer;
      return withText(answer, JSON.stringify({ id: null, ...JSON.parse(textOf(answer)) }));
    });
    foundOnly(inside, /has the form of no recorded error: body\.id is in none that is recorded$/);
    const asSuccess = speaking((say) => (heard, result) => {
      const answer = say(heard, result);
      return result.ok ? answer : { ...answer, status: 200 };
    });
    foundOnly(
      asSuccess,
      /, the error \w+( at \w+)?: (the status 200 is in no recorded error|its \w+ is read as)/,
      'createAdGroup, the error DOWN: the status 200',
    );
  });

  it('that has members of several recorded errors together', () => {
    const both = speaking(
      (say) => (heard, result) =>
        say(heard, result.ok || !result.retryAfterMs ? result : { ...result, field: 'name' }),
    );
    foundOnly(both, /TOO_MANY_CALLS: (it has the form of no recorded error|its field is read)/);
  });

  it('that says what it was given for a day in UTC, seen from the east alone', () => {
    const inUtc = speaking((say) => (heard, result) => {
      const answer = say(heard, result);
      if (!result.ok || heard.operation !== 'toyAds.extra') return answer;
      const { endDay } = result.value as { endDay: string };
      const body = { ...JSON.parse(textOf(answer)), ends_at: `${endDay}T23:59:59.000Z` };
      return withText(answer, JSON.stringify(body));
    });
    foundOnly(
      inUtc,
      /^toyAds\.extra.*for an account in Asia\/Tokyo: "endDay" is read as "2027-0[27]-0[15]"/,
      'toyAds.extra/answer.json',
    );
  });

  it('that says a code nobody knows', () => {
    const any = speaking((say) => (heard, result) => {
      const isStrange = !result.ok && /^\d+$|^NO_/.test(result.code);
      return say(heard, isStrange ? { ok: false, code: 'DOWN' } : result);
    });
    foundOnly(any, /: the code (NO_SUCH_CODE|987654321), which nobody knows, is said$/, ...names);
  });

  it('that cannot say something, or says what is neither JSON nor CSV', () => {
    const mute = speaking((say) => (heard, result) => {
      if (result.ok && heard.operation === 'getObject') throw new Error('no words');
      return say(heard, result);
    });
    foundOnly(mute, /^getObject.*: is not said: no words$|^lost: getObject .* no value has it$/);
    const page = speaking((say) => (heard, result) => {
      const answer = say(heard, result);
      return heard.operation === 'createAdGroup' && result.ok ? withText(answer, '<p>') : answer;
    });
    foundOnly(page, /^createAdGroup.*: (body is |the body is |is read as the error unreadable)/);
  });

  it.each(names)('that answers %s with its first recorded answer, whatever it is asked', (name) => {
    const first = (operation: string) =>
      toy.fixtures.find((one) => one.operation === operation && one.kind === 'answer')
        ?.response as WireResponse;
    const same = speaking(
      (say) => (heard, result) =>
        result.ok && heard.operation === (toy.kit.sameRequest[name] ?? name)
          ? first(heard.operation)
          : say(heard, result),
    );
    expect(sayingProblems(same).join('\n')).toMatch(
      new RegExp(`^${name}, given ".*is read as`, 'm'),
    );
  });

  it('that answers everything with the first recorded answer', () => {
    const problems = sayingProblems(
      speaking(() => ({ operation }) => {
        const one = toy.fixtures.find((f) => f.operation === operation && f.response);
        return one?.response as WireResponse;
      }),
    ).join('\n');
    for (const { operation, code } of toy.errors) {
      expect(problems).toContain(`${operation}, the error ${code}`);
    }
  });
});

describe('a broken wire is found', () => {
  it('that drops the blamed field', () => {
    foundOnly(
      reading((error) => ({ ...error, field: null })),
      /^createAdGroup, the error INVALID_FIELD at daily_budget: its field is read as null, not as "daily_budget"$/,
    );
  });
  it('that writes a message of its own', () => {
    foundOnly(
      reading((error) => ({ ...error, message: 'Something went wrong.' })),
      /: its message is read as "Something went wrong\.", not as "/,
      ...toy.errors.map(({ operation, code }) => `${operation}, the error ${code}`),
    );
  });
  it('that loses the wait', () => {
    foundOnly(
      reading((error) => ({ ...error, retryAfterMs: null })),
      /TOO_MANY_CALLS: its retryAfterMs is read as null, not as [36]0000$/,
      'createAdGroup',
      'readFigures',
    );
  });
  it('that reads another class', () => {
    foundOnly(
      reading((error) => ({ ...error, class: 'invalid' }), ['getObject']),
      /^getObject, the error \w+: its class is read as "invalid", not as "(auth|transient)"$/,
    );
  });

  const eager = reading(
    (error, status) => ({ ...error, outcome: status === 503 ? 'not_applied' : error.outcome }),
    ['createAdGroup'],
  );
  const believed: SayingSubject = {
    ...eager,
    errors: toy.errors.map((one) =>
      one.operation === 'createAdGroup' ? { ...one, outcome: 'not_applied' as const } : one,
    ),
  };
  it('that reads a 5xx as not_applied, also where the table believes it', () => {
    foundOnly(eager, /^createAdGroup, the error DOWN: .*not_applied/, 'send the change again');
    foundOnly(believed, /^createAdGroup, the error DOWN: the status 503 is read as not_applied/);
  });
  it('but not where that operation has such a refusal on record', () => {
    const down = recorded('createAdGroup/error-down.json');
    const error = { ...down.error, outcome: 'not_applied' as const };
    expect(sayingProblems({ ...believed, fixtures: withFixtures({ ...down, error }) })).toEqual([]);
    // What is on record elsewhere says nothing of a change.
    const other = { ...recorded('sendResults/error-down.json'), error };
    foundOnly({ ...believed, fixtures: withFixtures(other) }, /^createAdGroup, the error DOWN: /);
  });
});

describe('the table of errors', () => {
  const withErrors = (change: (all: SayingSubject['errors']) => SayingSubject['errors']) => ({
    ...toy,
    errors: change(toy.errors),
  });
  it('names an error for every operation, and no other operation', () => {
    foundOnly(
      withErrors((all) => all.filter(({ operation }) => operation !== 'getObject')),
      /^getObject has no error$/,
    );
    foundOnly(
      withErrors((all) => all.map((one, at) => (at > 0 ? one : { ...one, operation: 'x' }))),
      /^x, the error INVALID_FIELD at daily_budget: there is no such operation$/,
    );
  });
  it('has the message where the recorded one has it, also at another operation', () => {
    const silent = withErrors((all) => all.map(({ message: _, ...one }) => one));
    foundOnly(
      silent,
      /: the entry has no message, and \S+ has one$/,
      'getObject, the error DOWN: the entry has no message, and createAdGroup/error-down.json',
    );
  });
  it('may have one code with two outcomes, each held to the request it was recorded for', () => {
    const several = recorded('createAdGroup/error-budget.json');
    const input = { ...several.input, name: 'Several' };
    const error = { ...several.error, outcome: 'unknown' as const };
    const name = 'createAdGroup/error-several.json';
    const good = toy.kit.operations.get('createAdGroup') as AnyOperation;
    const wire: AnyOperation = {
      ...good,
      parse(ctx, asked, response) {
        const read = good.parse(ctx, asked, response);
        const isSeveral = (asked as { name: string }).name === 'Several';
        return read.ok || !isSeveral ? read : { ok: false, error: { ...read.error, ...error } };
      },
    };
    const both: SayingSubject = {
      ...toy,
      kit: { ...toy.kit, operations: new Map(toy.kit.operations).set('createAdGroup', wire) },
      fixtures: withFixtures({ ...several, name, input, error }),
      errors: [
        ...toy.errors,
        ...toy.errors.slice(0, 1).map((one) => ({ ...one, outcome: 'unknown' as const })),
      ],
    };
    expect(sayingProblems(both)).toEqual([]);
    foundOnly(
      { ...toy, errors: both.errors },
      /^createAdGroup, the error INVALID_FIELD at daily_budget: its outcome is read as "not_applied"/,
    );
  });
  it('is not for what is read as a success', () => {
    const gone = { operation: 'getObject', code: 'NOT_FOUND', class: 'notFound' } as const;
    foundOnly(
      withErrors((all) => [...all, { ...gone, outcome: 'not_applied', message: 'x' }]),
      /^getObject, the error NOT_FOUND: it is read as a success, with null$/,
    );
  });

  describe('of a batch that is refused whole', () => {
    const unsent = {
      ...{ class: 'invalid', code: 'no_consent', message: 'not sent', field: 'consent' },
      ...{ retryAfterMs: null, outcome: 'not_applied' },
    } as const;
    /** A wire that gives the error to each entry it sent; the first it never sends. */
    const spread = (change: (error: WireError, at: number) => WireError): SayingSubject => {
      const good = toy.kit.operations.get('sendResults') as AnyOperation;
      const each: AnyOperation = {
        ...good,
        parse(ctx, input, response) {
          const read = good.parse(ctx, input, response);
          if (read.ok) return read;
          const errors = [unsent, change(read.error, 1), change(read.error, 2)];
          return { ok: true, value: errors.map((error, at) => ({ key: `r${at}`, error })) };
        },
      };
      const { response, ...down } = recorded('sendResults/error-down.json');
      const read = each.parse(down.ctx, down.input, response as WireResponse);
      const value = read.ok ? read.value : null;
      return {
        ...toy,
        kit: { ...toy.kit, operations: new Map(toy.kit.operations).set('sendResults', each) },
        fixtures: withFixtures({ ...down, response, value, error: null }),
      };
    };
    it('is held to each entry that was sent', () => {
      expect(sayingProblems(spread((error) => error))).toEqual([]);
      const once = spread((error, at) => (at === 1 ? error : { ...error, class: 'invalid' }));
      foundOnly(
        once,
        /^sendResults, the error DOWN: for another entry, its class is read as "invalid"/,
      );
    });
  });
});

describe('what is given', () => {
  it('has a value beside the recorded ones for every operation that says something', () => {
    foundOnly(
      { ...toy, given: [], lost: {} },
      /^\S+ has no value in `given` beside the recorded ones$/,
      ...names,
    );
    const { input, value } = recorded('createAdGroup/answer.json');
    const again = { name: 'again', operation: 'createAdGroup', input, value: value as Json };
    foundOnly(
      { ...toy, given: [...toy.given.filter((one) => one.operation !== again.operation), again] },
      /^createAdGroup has no value/,
    );
  });

  it('has one that no recorded answer is read as, or the first one would do for a speaker', () => {
    const { input, value, response } = recorded('getObject/answer.json');
    // The wire takes the kind from its input, so the value is another one and the answer is the same.
    const given = {
      ...{ name: 'the kind alone', operation: 'getObject' },
      ...{
        input: { ...input, kind: 'campaign' },
        value: { ...(value as Members), kind: 'campaign' },
      },
    };
    const first = speaking(
      (say) => (heard, result) =>
        result.ok && heard.operation === 'getObject' && result.value !== null
          ? (response as WireResponse)
          : say(heard, result),
      {
        fixtures: toy.fixtures.filter(({ name }) => name !== 'getObject/answer-campaign.json'),
        given: [...toy.given.filter(({ operation }) => operation !== 'getObject'), given],
        lost: {},
      },
    );
    foundOnly(
      first,
      /^getObject has only values in `given` that a recorded answer is read as too$/,
    );
  });

  it('is read as `reads` says, with the count as it stands', () => {
    const plain = toy.given.map(({ reads: _, ...one }) => one);
    foundOnly(
      { ...toy, given: plain },
      /^(sendResults, given "one is not counted"|manager\.findAccounts, given "one of two is ours"): "/,
      '"[0].error" is read as {"class":"unknown"',
    );
    const uncounted = toy.given.map(({ received: _, ...one }) => one);
    foundOnly({ ...toy, given: uncounted }, /^sendResults, given "one is not counted": /);
  });

  it('may leave the text of an error to the wire only where it is recorded so', () => {
    const silent = (value: unknown): Json =>
      JSON.parse(JSON.stringify(value), (key, part) => (key === 'message' ? undefined : part));
    /** The toy needs a text to say. */
    const spoken = (value: Json): Json =>
      (value as Members[]).map((one) => ({
        ...one,
        error: one.error ? { message: 'No hash.', ...(one.error as Members) } : null,
      }));
    const said = speaking((say) => (heard, result) => {
      const isBatch = result.ok && heard.operation === 'sendResults';
      return say(heard, isBatch ? { ...result, value: spoken(result.value) } : result);
    });
    const inPart = recorded('sendResults/answer-in-part.json');
    const fixtures = withFixtures({ ...inPart, value: silent(inPart.value) });
    expect(sayingProblems({ ...said, fixtures })).toEqual([]);
    foundOnly(
      { ...said, given: toy.given.map((one) => ({ ...one, value: silent(one.value) })) },
      /^sendResults, given "the first one fails": "\[0\]\.error\.message" is read as "No hash\."/,
    );
  });

  it('is no number where the wire reads none', () => {
    const good = toy.kit.operations.get('toyAds.extra') as AnyOperation;
    const none = { balanceMinor: Number.NaN, endDay: '2027-01-31' };
    const operations = new Map([
      ['toyAds.extra', { ...good, parse: () => ({ ok: true as const, value: none }) }],
    ]);
    const extra = recorded('toyAds.extra/answer.json');
    const fixtures = withFixtures({ ...extra, value: { ...none, balanceMinor: null } });
    expect(sayingProblems({ ...toy, kit: { ...toy.kit, operations }, fixtures })).toContain(
      'toyAds.extra/answer.json: "balanceMinor" is read as "NaN", not as null',
    );
  });

  it('belongs to an operation, and an operation has a recorded answer', () => {
    const [first] = toy.given;
    foundOnly(
      { ...toy, given: [...toy.given, { ...first, operation: 'x' } as never] },
      /^x, given "another ad group": there is no build fixture of x$/,
    );
    const fixtures = toy.fixtures.filter(({ name }) => name !== 'createAdGroup/answer.json');
    foundOnly(
      { ...toy, fixtures },
      /^createAdGroup(, given "another ad group": the status 201 is in no recorded answer| has no answer fixture)$/,
    );
  });

  it('may be a fixture that is not held, but not one that holds or is an error', () => {
    const answer = recorded('createAdGroup/answer.json');
    const wrong = { ...toy, fixtures: withFixtures({ ...answer, value: { id: '5001', more: 1 } }) };
    foundOnly(wrong, /^createAdGroup\/answer\.json: "more" is read as nothing, not as 1$/);
    const notHeld = { 'createAdGroup/answer.json': 'a reason' };
    expect(sayingProblems({ ...wrong, notHeld })).toEqual([]);
    foundOnly({ ...toy, notHeld }, /^notHeld: createAdGroup\/answer\.json is named for nothing/);
    foundOnly(
      { ...toy, notHeld: { 'getObject/error-token.json': 'a reason' } },
      /^notHeld: getObject\/error-token\.json is named for nothing, it is an error$/,
    );
  });
});

describe('what is lost', () => {
  const losing = (lost: SayingSubject['lost']) => ({ ...toy, lost: { ...toy.lost, ...lost } });
  it.each<[string, SayingSubject['lost'], RegExp]>([
    ['is named', { getObject: [] }, /^getObject, given .*"bidMinor" is read as null, not as 250$/],
    [
      'is in a value',
      { getObject: ['bidMinor', 'word'] },
      /^lost: getObject names "word" for nothing: no value has it$/,
    ],
    [
      'is not read as it was given',
      { readFigures: ['[].clicks'] },
      /^lost: readFigures names "\[\]\.clicks"( for nothing: it is read as it was|, and \d+ of it stands)/,
    ],
    ['belongs to an operation', { x: ['a'] }, /^lost: x is no operation$/],
  ])('%s', (_what, lost, rule) => foundOnly(losing(lost), rule));

  it('is looked for in a file that is cut off too, and the check goes on', () => {
    const cut = speaking((say) => (heard, result) => {
      const answer = say(heard, result);
      const isFile = result.ok && heard.operation === 'readFigures';
      return isFile
        ? withText(answer, `${textOf(answer).trimEnd()}\n"2026-12-09,1,1.00,1`)
        : answer;
    });
    const problems = sayingProblems({ ...cut, lost: { ...toy.lost, readFigures: ['[].clicks'] } });
    expect(problems.join('\n')).toMatch(/^readFigures\/answer\.json: .*is read as/m);
  });

  it('is not said, in whatever form', () => {
    const said = speaking((say) => (heard, result) => {
      const bid = result.ok ? (result.value as { bidMinor?: number } | null)?.bidMinor : null;
      if (!bid) return say(heard, result);
      const body = JSON.parse(textOf(say(heard, result)));
      const parent_id = (bid / 100).toFixed(2);
      return withText(say(heard, result), JSON.stringify({ ...body, parent_id }));
    });
    const problems = sayingProblems(said).join('\n');
    expect(problems).toContain(
      'lost: getObject names "bidMinor", and 250 of it stands in an answer at body.parent_id',
    );
  });
});

describe('the form of an answer', () => {
  it('counts ids that are names of members as one', () => {
    /** A batch: the entries stand by their ids, and the file by its own name. */
    const batch = (one: Members, value: Members) => ({ [String(value.id)]: one, 'a b.jpg': 1 });
    const answer = recorded('createAdGroup/answer.json');
    const read = toy.kit.operations.get('createAdGroup') as AnyOperation;
    const operation: AnyOperation = {
      ...read,
      parse: (_ctx, _input, response) => ({
        ok: true,
        value: { id: Object.keys(JSON.parse(textOf(response)))[0] },
      }),
    };
    const subject = (member: string): SayingSubject => ({
      ...speaking((say) => (heard, result) => {
        if (!result.ok || heard.operation !== 'createAdGroup') return say(heard, result);
        const body = batch({ [member]: 'ACTIVE' }, result.value as Members);
        return withText(say(heard, result), JSON.stringify(body));
      }),
      kit: { ...toy.kit, operations: new Map([['createAdGroup', operation]]) },
      fixtures: [
        recorded('createAdGroup/build.json'),
        {
          ...answer,
          response: withText(
            answer.response as WireResponse,
            JSON.stringify(batch({ status: 'PAUSED' }, answer.value as Members)),
          ),
        },
      ],
      given: toy.given.filter((one) => one.operation === 'createAdGroup'),
      ...{ errors: [], lost: {} },
    });
    expect(sayingProblems(subject('status'))).toEqual(['createAdGroup has no error']);
    expect(sayingProblems(subject('state'))).toContain(
      'createAdGroup/answer.json: body.<id>.state is in none that is recorded',
    );
  });

  it('is what the platform makes of a packed file', () => {
    const pack = (answer: WireResponse, change = (text: string) => text): WireResponse => ({
      ...answer,
      headers: { 'content-type': 'application/zip' },
      body: zipSync({ 'report.csv': strToU8(change(textOf(answer))) }),
    });
    const unpack = ({ body }: WireResponse) =>
      strFromU8(unzipSync(body)['report.csv'] as Uint8Array);
    const good = toy.kit.operations.get('readFigures') as AnyOperation;
    const operation: AnyOperation = {
      ...good,
      parse: (ctx, input, answer) =>
        good.parse(ctx, input, answer.status === 200 ? withText(answer, unpack(answer)) : answer),
    };
    const answer = recorded('readFigures/answer.json');
    const packed = (change?: (text: string) => string): SayingSubject => ({
      ...speaking((say) => (heard, result) => {
        const said = say(heard, result);
        return result.ok && heard.operation === 'readFigures' ? pack(said, change) : said;
      }),
      kit: { ...toy.kit, operations: new Map(toy.kit.operations).set('readFigures', operation) },
      fixtures: withFixtures({ ...answer, response: pack(answer.response as WireResponse) }),
    });
    const formOf: SayingSubject['formOf'] = (name, response) =>
      name === 'readFigures' ? { files: [csvForm(unpack(response))] } : undefined;
    expect(sayingProblems({ ...packed(), formOf })).toEqual([]);
    foundOnly(packed(), /^readFigures.*: the body is neither JSON nor CSV, and no `formOf` says/);
    foundOnly(
      { ...packed((text) => text.replace('spend,clicks', 'clicks,spend')), formOf },
      /^readFigures.*: (is read as the error|body\.files\[\] is the columns day,campaign_id,clicks)/,
    );
  });

  it.each<[string, string, number | undefined, string[]]>([
    ['every column', 'a,b\n1,2\n', undefined, ['a', 'b']],
    ['its own alone', 'lead id,created,"Which roof, please?"\n', 2, ['lead id', 'created']],
    [
      'quotes, a byte order mark and a row of another length',
      '\uFEFF"a ""b""",c\r\n1\r\n',
      5,
      ['a "b"', 'c'],
    ],
    [
      'a question over two lines',
      'id,"Which roof,\nplease?",city\n1,2,3\n',
      2,
      ['id', 'Which roof,\nplease?'],
    ],
    ['no file', '', undefined, []],
  ])('of a CSV: %s', (_what, text, own, columns) => {
    expect(csvForm(text, own)).toEqual({ columns });
  });
});
