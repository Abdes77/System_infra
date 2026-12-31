// @vitest-environment node
// TikTok answers `code` 0 also when it did nothing, or something else. For every operation that
// changes something: an answer that names another object, none, both lists, or another value than
// was asked for is never a success.
import { describe, expect, it } from 'vitest';
import {
  answerFault,
  CHANGES,
  json,
  leavesOf,
  type Member,
  member,
  type ParseFixture,
  sentOf,
  treeOf,
  withAt,
} from './common.ts';

const OTHER = '7999999999999999999';
/** The way to each id that says what was changed or made. */
const IDS: Record<string, string[]> = {
  createAd: ['smart_plus_ad_id'],
  createAdGroup: ['adgroup_id'],
  createCampaign: ['campaign_id'],
  createConversion: ['event_set_id'],
  'manager.createAccount': ['advertiser_id'],
  'manager.moveBalance': ['transaction_infos'],
  setBid: ['adgroup_id'],
  setBudget: ['campaign_id'],
  setEndDay: ['adgroup_id'],
  setStatus: ['campaign_list', 'adgroup_list', 'smart_plus_ad_ids'],
  uploadImage: ['image_id'],
  uploadVideo: ['0', 'video_id'],
};
/** TikTok makes the id of these, so an answer cannot name another one than asked for. */
const MADE = /^create|manager\.createAccount|^upload/;
/** Fields that a request and its answer share and that do not say what was done. */
const SAYS_NOTHING = [
  'request_id', // of the answer it is the number of a log
  'file_name', // TikTok shortens it
  'schedule_start_time', // moves on to the time of the request
  'ad_text', // TikTok checks and may tidy the text; it costs nothing
  'call_to_action', // an empty list means that TikTok ignored it: `WIRE_NOTES.createAd`
  'ad_format',
  'placement_type', // `placements` beside it names them, and is compared
  'web_uri', // TikTok may store the cover again under another name
];
/** What an answer may state although its example does not. */
const TOLD_LATER = ['advertiser_id', 'campaign_id', 'operation_status', 'budget', 'bid_type'];

const cases = CHANGES.filter(([name]) => name !== 'sendResults');
const parse = ({ operation }: Member, { ctx, input }: ParseFixture, data: unknown) =>
  operation.parse(ctx, input, json(data));
const dataOf = (fixture: ParseFixture): Record<string, unknown> =>
  treeOf(fixture)?.data as Record<string, unknown>;

/** Another value of the same kind. A name must lose its marker: TikTok may tidy up the rest. */
function another(value: unknown, key = ''): unknown {
  if (/name$/.test(key)) return 'Somebody else [mk0000000000]';
  if (typeof value === 'boolean') return !value;
  if (typeof value === 'number') return value + 1;
  const text = String(value);
  if (/^\d+$/.test(text)) return OTHER;
  const pairs: Record<string, string> = { ENABLE: 'DISABLE', DISABLE: 'ENABLE', ON: 'OFF' };
  return pairs[text] ?? `${text.slice(0, -1)}_`;
}

describe('the operations that change something', () => {
  it('are the 13 of this file', () => {
    expect([...cases.map(([name]) => name), 'sendResults'].sort()).toEqual(
      [...Object.keys(IDS), 'sendResults'].sort(),
    );
  });
});

describe.each(cases)('%s', (name, one) => {
  it('takes no answer without the id, or with an empty one', () => {
    for (const fixture of one.answers) {
      const data = dataOf(fixture);
      expect(parse(one, fixture, data).ok, fixture.file).toBe(true);
      for (const nothing of [undefined, null, {}, [], '', 0]) {
        expect(parse(one, fixture, nothing).ok, `${fixture.file}: ${nothing}`).toBe(false);
      }
      const key = (IDS[name] as string[]).find((own) => Object.hasOwn(data, own)) as string;
      for (const none of [undefined, null, '', '0', 0, '000', [], {}, [null], ['0']]) {
        const answer = parse(one, fixture, withAt(data, [key], none));
        expect(answer.ok, `${fixture.file}: ${key} ${JSON.stringify(none)}`).toBe(false);
        expect(answerFault(name, answer)).toBeNull();
      }
    }
  });

  it('takes no answer that names another account', () => {
    for (const fixture of one.answers) {
      // Opening an account and uploading a file name no account of ours in the answer.
      if (/createAccount|^upload|createConversion/.test(name)) continue;
      for (const key of ['advertiser_id', ...(name === 'manager.moveBalance' ? ['bc_id'] : [])]) {
        const answer = parse(one, fixture, { ...dataOf(fixture), [key]: OTHER });
        expect(answer.ok, `${fixture.file}: another ${key}`).toBe(false);
        expect(!answer.ok && answer.error.outcome).toBe('unknown');
      }
    }
  });

  it('takes no answer that names another object in place of ours', () => {
    if (MADE.test(name)) return;
    for (const fixture of one.answers) {
      const data = dataOf(fixture);
      for (const [path, value] of leavesOf(data)) {
        if (!/_id$|_ids$/.test(path.filter((key) => !/^\d+$/.test(key)).at(-1) ?? '')) continue;
        if (path.at(-1) === 'transaction_id') continue; // TikTok makes it
        // The input does not say to which campaign the ad group belongs.
        if (name === 'setBid' && path.at(-1) === 'campaign_id') continue;
        const answer = parse(one, fixture, withAt(data, path, OTHER));
        expect(answer.ok, `${fixture.file}: another ${path.join('.')} than ${value}`).toBe(false);
      }
      // Ours beside another one is confirmed (`change.test.ts`): it did stop.
    }
  });

  it('takes no answer with an error list, whomever it names', () => {
    if (MADE.test(name) || name === 'manager.moveBalance') return;
    for (const fixture of one.answers) {
      const { id = '7300000000000000005' } = fixture.input as { id?: string };
      const keys = ['campaign_id', 'adgroup_id', 'smart_plus_ad_id'];
      for (const named of [id, OTHER, undefined]) {
        const entry = Object.fromEntries(keys.map((key) => [key, named]));
        for (const error_list of [[{ ...entry, error_message: 'No' }], [{}], [null], 'No', {}]) {
          const answer = parse(one, fixture, { ...dataOf(fixture), error_list });
          expect(answer.ok, `${fixture.file}: ${JSON.stringify(error_list)}`).toBe(false);
          expect(!answer.ok && answer.error.outcome).toBe('unknown');
        }
      }
    }
  });

  it('takes no answer with another value than was sent', () => {
    let compared = 0;
    for (const fixture of one.answers) {
      const { ctx, input } = fixture;
      const sent = leavesOf(sentOf(one.operation.build(ctx, input)));
      const nameOf = (path: string[]) => path.filter((key) => !/^\d+$/.test(key)).at(-1) ?? '';
      const data = dataOf(fixture);
      for (const [path, value] of leavesOf(data)) {
        const key = nameOf(path);
        if (SAYS_NOTHING.includes(key)) continue;
        const own = sent.some(([at, was]) => nameOf(at) === key && String(was) === String(value));
        if (!own) continue;
        compared += 1;
        const changed = another(value, key);
        const answer = parse(one, fixture, withAt(data, path, changed));
        expect(answer.ok, `${fixture.file}: ${path.join('.')} ${value} -> ${changed}`).toBe(false);
      }
      // What the example leaves out may stand in a real answer.
      for (const [[key = '', ...deeper], value] of sent) {
        const stated = deeper.length > 0 || Array.isArray(data) || Object.hasOwn(data, key);
        // This one lists what it changed; the test below puts the field there.
        if (name === 'setStatus' && key === 'operation_status') continue;
        if (stated || !TOLD_LATER.includes(key)) continue;
        // No answer of these names an account.
        if (/^upload|createConversion|createAccount/.test(name)) continue;
        const answer = parse(one, fixture, { ...data, [key]: another(value, key) });
        expect(answer.ok, `${fixture.file}: ${key} ${another(value, key)} added`).toBe(false);
      }
    }
    if (!/createAccount|createConversion|^upload/.test(name)) expect(compared).toBeGreaterThan(0);
  });
});

describe('one by one', () => {
  it('the budget of an ad group is never confirmed: TikTok answers with nothing in it', () => {
    const one = member('setBudget');
    const { ctx } = one.answers[0] as ParseFixture;
    const id = '7300000000000000005';
    const input = { kind: 'ad_group', id, dailyMinor: 2550 };
    const confirmed = { adgroup_id: id, budget: 25.5, budget_mode: 'BUDGET_MODE_DAY' };
    for (const data of [{}, null, undefined, confirmed, { budget: [confirmed] }, [confirmed]]) {
      const answer = one.operation.parse(ctx, input, json(data));
      expect(answer.ok).toBe(false);
      expect(!answer.ok && [answer.error.class, answer.error.outcome]).toEqual([
        'unknown',
        'unknown',
      ]);
    }
  });

  it('a stop is not confirmed by an object that runs, under either name of the field', () => {
    const one = member('setStatus');
    for (const fixture of one.answers) {
      const data = dataOf(fixture);
      const { status } = fixture.input as { status: string };
      const wrong = status === 'active' ? 'DISABLE' : 'ENABLE';
      for (const key of ['campaign_list', 'adgroup_list', 'smart_plus_ad_ids']) {
        if (!Object.hasOwn(data, key)) continue;
        const holder = key === 'smart_plus_ad_ids' ? [] : [key, '0'];
        for (const field of ['status', 'operation_status']) {
          const answer = parse(one, fixture, withAt(data, [...holder, field], wrong));
          expect(answer.ok, `${fixture.file}: ${field}`).toBe(false);
        }
      }
    }
  });

  it('an ad shown as somebody else, or with a video that is not ours, is not our ad', () => {
    const one = member('createAd');
    for (const fixture of one.answers) {
      const data = dataOf(fixture);
      const info = ['creative_list', '0', 'creative_info'];
      const changes: [string[], unknown][] = [
        [[...info, 'identity_id'], OTHER],
        [[...info, 'identity_type'], 'AUTH_CODE'],
        [[...info, 'video_info', 'video_id'], 'v0a0000g0000somebody0elses0000'],
        [['ad_configuration', 'identity_id'], OTHER],
        [['ad_name'], 'Somebody else [mk0000000000]'],
        [['landing_page_url_list'], [{ landing_page_url: 'https://elsewhere.example.com/' }]],
        [['page_list'], [{ page_id: OTHER }]],
        [['adgroup_id'], OTHER],
        [['campaign_id'], OTHER],
      ];
      for (const [path, value] of changes) {
        const answer = parse(one, fixture, withAt(data, path, value));
        expect(answer.ok, `${fixture.file}: ${path.join('.')}`).toBe(false);
        expect(!answer.ok && answer.error.code).toBe('answer_differs');
      }
    }
  });

  it('an ad without one of the videos sent is not the ad asked for', () => {
    const one = member('createAd');
    for (const fixture of one.answers) {
      const data = dataOf(fixture);
      const answerFor = (videoIds: string[], creative_list: unknown) => {
        const videos = videoIds.map((platformId) => ({ platformId, ratio: '9:16' }));
        const input = { ...(fixture.input as object), videos };
        return parse(one, { ...fixture, input }, { ...data, creative_list });
      };
      const shows = (video_id: string) => ({ creative_info: { video_info: { video_id } } });
      const [a, b] = ['v0a0000g0000video0a', 'v0a0000g0000video0b'];
      expect(answerFor([a, b], [shows(b), shows(a)]).ok).toBe(true);
      expect(answerFor([a, a], [shows(a)]).ok).toBe(true);
      // An entry that does not say which video it shows says nothing against ours.
      expect(answerFor([a, b], [shows(a), {}]).ok).toBe(true);
      for (const list of [[shows(a)], [shows(a), shows(a)], [{}], [], null, {}, 'x']) {
        const answer = answerFor([a, b], list);
        expect(answer.ok, `${fixture.file}: ${JSON.stringify(list)}`).toBe(false);
        expect(!answer.ok && [answer.error.code, answer.error.field]).toEqual([
          'answer_differs',
          'creative_list',
        ]);
      }
    }
  });

  it('an ad group aimed at other people or places is not the one asked for', () => {
    const one = member('createAdGroup');
    for (const fixture of one.answers) {
      const data = dataOf(fixture);
      const changes: [string[], unknown][] = [
        [['targeting_spec', 'location_ids'], ['6252002']],
        [['targeting_spec', 'location_ids'], []],
        [['targeting_spec', 'languages'], null],
        [['targeting_spec', 'languages'], ['xx']],
        [['placements'], ['PLACEMENT_TIKTOK', 'PLACEMENT_PANGLE']],
        [['adgroup_name'], 'Somebody else [mk0000000000]'],
        // Stated, but nothing in it that could be compared.
        [['targeting_spec'], null],
        [['targeting_spec'], []],
        [['targeting_spec'], 'x'],
      ];
      for (const [path, value] of changes) {
        const answer = parse(one, fixture, withAt(data, path, value));
        expect(answer.ok, `${fixture.file}: ${path.join('.')} ${value}`).toBe(false);
        expect(!answer.ok && answer.error.code).toBe('answer_differs');
      }
      // The same places in another order are the same places.
      const { location_ids } = data.targeting_spec as { location_ids: string[] };
      const turned = [...location_ids].reverse();
      const answer = parse(one, fixture, withAt(data, ['targeting_spec', 'location_ids'], turned));
      expect(answer.ok).toBe(true);
    }
  });

  it('results are confirmed for all that were sent, or for none', () => {
    const one = member('sendResults');
    for (const fixture of one.answers) {
      const { ctx, input } = fixture;
      const read = (code: number) =>
        one.operation.parse(ctx, input, {
          ...json({}),
          body: new TextEncoder().encode(`{"code":${code}}`),
        });
      const sent = read(0);
      const partly = read(20001);
      if (!sent.ok || !partly.ok) throw new Error('no answer per result');
      const errors = (value: unknown) => (value as { error: unknown }[]).map(({ error }) => error);
      const went = errors(sent.value).filter((error) => error === null).length;
      expect(errors(partly.value).filter((error) => error === null)).toHaveLength(0);
      const sentData = sentOf(one.operation.build(ctx, input)).data as unknown[];
      expect(went).toBe(sentData.length);
    }
  });
});
