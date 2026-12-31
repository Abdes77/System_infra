// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { accountOf } from '../src/account-of.ts';
import {
  type ReadTargetsOutput,
  readTargets,
  type SetTargetsInput,
  setIntent,
  setTargets,
  TARGETING_NOTES,
  type TargetType,
} from '../src/targeting.ts';
import type { WirePlace, WireTargeting } from '../src/wire.ts';
import { BASE_CONTEXT as CTX, loadFixtures, refusalProblems, runFixtures } from './fixtures.ts';

runFixtures('setTargets', setTargets, accountOf);
runFixtures('readTargets', readTargets, accountOf);
runFixtures('setIntent', setIntent, accountOf);

const CAMPAIGN = '9000000301';
const place = (id: string): WirePlace => ({ kind: 'platform', id, label: `Place ${id}` });
const radius = (change: object = {}): WirePlace => ({
  kind: 'radius',
  latitude: 42.1015,
  longitude: -72.5898,
  km: 5,
  ...change,
});
const TARGETING: WireTargeting = {
  places: [place('43000001')],
  excludedPlaces: [place('43000002')],
  languages: [],
  ageMin: null,
  ageMax: null,
  gender: 'all',
  targets: [],
};
const inputOf = (change: Partial<WireTargeting> = {}, hasPlace = false): SetTargetsInput => ({
  campaignId: CAMPAIGN,
  targeting: { ...TARGETING, ...change },
  hasPlace,
});
const bodyOf = (input: SetTargetsInput) => JSON.parse(String(setTargets.build(CTX, input).body));
const refused = (code: string, field: string, input: SetTargetsInput) =>
  expect(refusalProblems({ code, field }, () => setTargets.build(CTX, input))).toEqual([]);
const reply = (json: unknown, status = 200) => ({
  status,
  headers: {},
  body: new TextEncoder().encode(JSON.stringify(json)),
});

const READ: Record<TargetType, object> = {
  Location: { Type: 'LocationCriterion', LocationId: '43000001', DisplayName: 'Springfield' },
  Radius: {
    Type: 'RadiusCriterion',
    LatitudeDegrees: 42.1015,
    LongitudeDegrees: -72.5898,
    Radius: '2',
    RadiusUnit: 'Kilometers',
  },
  LocationIntent: { Type: 'LocationIntentCriterion', IntentOption: 'PeopleIn' },
};
/** What `readTargets` makes of one row that differs from a good one. */
const read = (type: TargetType, row: object = {}, criterion: object = {}) =>
  readTargets.parse(
    CTX,
    { campaignId: CAMPAIGN, type },
    reply({
      CampaignCriterions: [
        {
          Id: '9000001001',
          CampaignId: CAMPAIGN,
          Type: 'BiddableCampaignCriterion',
          Status: 'Active',
          Criterion: { ...READ[type], ...criterion },
          ...row,
        },
      ],
      PartialErrors: [],
    }),
  );
const answered = (answer: ReturnType<typeof read>): ReadTargetsOutput => {
  if (!answer.ok) throw new Error(answer.error.message);
  return answer.value;
};
const UNREADABLE = { ok: false, error: { class: 'unknown', code: 'unreadable' } };

describe('the order: places, read, intent, read', () => {
  it("puts the id of Microsoft's own intent into the PUT", () => {
    const wide = loadFixtures('readTargets').find((f) => f.file === 'answer-intent-wide.json');
    if (wide?.kind !== 'answer') throw new Error('no fixture');
    const input = { campaignId: CAMPAIGN, type: 'LocationIntent' } as const;
    const { intent } = answered(readTargets.parse(CTX, input, wide.response));
    expect(intent?.option).toBe('other');

    const criterionId = String(intent?.criterionId);
    const request = setIntent.build(CTX, { campaignId: CAMPAIGN, criterionId });
    expect(request.method).toBe('PUT');
    expect(JSON.parse(String(request.body))).toEqual({
      CriterionType: 'Targets',
      CampaignCriterions: [
        {
          Type: 'BiddableCampaignCriterion',
          CampaignId: CAMPAIGN,
          Id: '9000001050',
          Criterion: { Type: 'LocationIntentCriterion', IntentOption: 'PeopleIn' },
        },
      ],
    });
  });

  it('never sends an intent with the places', () => {
    const builds = loadFixtures('setTargets').filter((f) => f.kind === 'build');
    expect(builds.length).toBeGreaterThan(0);
    for (const { ctx, input } of builds) {
      const { body } = setTargets.build(ctx, input as SetTargetsInput);
      expect(String(body)).not.toContain('Intent');
    }
  });

  it('builds nothing without a wanted place while hasPlace is false', () => {
    refused('no_place', 'targeting.places', inputOf({ places: [] }));
    refused('no_place', 'targeting.places', inputOf({ places: [], excludedPlaces: [] }));
    refused('no_place', 'targeting.places', inputOf({ places: [], excludedPlaces: [] }, true));
    // Only the word itself counts, not a value that looks like it.
    refused('no_place', 'targeting.places', {
      ...inputOf({ places: [] }),
      hasPlace: 'false' as unknown as boolean,
    });
    expect(bodyOf(inputOf({ places: [] }, true)).CampaignCriterions).toHaveLength(1);
  });
});

describe('every member of the input of setTargets', () => {
  // The types make this list complete: a new member of the contract does not compile without a line.
  const changed: Record<keyof WireTargeting, SetTargetsInput> = {
    places: inputOf({ places: [place('43000003')] }),
    excludedPlaces: inputOf({ excludedPlaces: [] }),
    languages: inputOf({ languages: ['en'] }),
    ageMin: inputOf({ ageMin: 0 }),
    ageMax: inputOf({ ageMax: 65 }),
    gender: inputOf({ gender: 'male' }),
    targets: inputOf({ targets: [{ facet: 'audience', id: '1', label: 'Visitors' }] }),
  };
  const fate = (input: SetTargetsInput) => {
    try {
      return JSON.stringify(bodyOf(input)) === JSON.stringify(bodyOf(inputOf()))
        ? 'not sent'
        : 'sent';
    } catch {
      return 'refused';
    }
  };

  it('is sent, refused or named in the note', () => {
    const fates = Object.entries(changed).map(([name, input]) => [name, fate(input)]);
    expect(Object.fromEntries(fates)).toEqual({
      places: 'sent',
      excludedPlaces: 'sent',
      languages: 'not sent',
      ageMin: 'refused',
      ageMax: 'refused',
      gender: 'refused',
      targets: 'refused',
    });
    expect(TARGETING_NOTES.setTargets?.note).toMatch(/Not sent: languages/);
  });

  it('refuses what is no id', () => {
    refused('bad_id', 'campaignId', { ...inputOf(), campaignId: '' });
    refused('bad_id', 'targeting.places', inputOf({ places: [place('US')] }));
    refused('bad_id', 'targeting.excludedPlaces', inputOf({ excludedPlaces: [place('')] }));
    const run = () => setIntent.build(CTX, { campaignId: CAMPAIGN, criterionId: '' });
    expect(refusalProblems({ code: 'bad_id', field: 'criterionId' }, run)).toEqual([]);
  });

  it('refuses a hole and what is no place, and builds nothing of them', () => {
    const excludedPlaces = [place('43000002')];
    const hole = new Array(1) as WirePlace[];
    for (const list of [hole, [undefined], [null], ['43000001'], [[]], [place('1'), null]]) {
      const places = list as WirePlace[];
      for (const hasPlace of [false, true]) {
        refused('bad_place', 'targeting.places', inputOf({ places, excludedPlaces }, hasPlace));
        refused(
          'bad_place',
          'targeting.excludedPlaces',
          inputOf({ excludedPlaces: places }, hasPlace),
        );
      }
    }
  });

  it('refuses a radius that is no number', () => {
    for (const change of [
      { km: Number.NaN },
      { km: -1 },
      { km: '5' },
      { latitude: Number.NaN },
      { latitude: '42' },
      { longitude: null },
    ]) {
      refused('bad_place', 'targeting.places', inputOf({ places: [radius(change)] }));
    }
  });
});

describe('setTargets never says done for fewer places', () => {
  const parse = (json: unknown, status?: number) =>
    setTargets.parse(CTX, inputOf(), reply(json, status));
  const IDS = ['9000001001', '9000001002'];
  const REFUSAL = { Code: 1464, ErrorCode: 'CampaignServiceInvalidLocationId', Message: 'No.' };

  it.each([
    ['an id 0', { CampaignCriterionIds: ['9000001001', 0] }],
    ['an id that lost digits', { CampaignCriterionIds: ['9000001001', 2 ** 53] }],
    ['more ids than rows', { CampaignCriterionIds: [...IDS, '9000001003'] }],
    [
      'a row without an id beside one id too many',
      { CampaignCriterionIds: ['9000001001', null, '9000001003'] },
    ],
    ['a refusal without a row', { CampaignCriterionIds: IDS, NestedPartialErrors: [REFUSAL] }],
    [
      'a refusal of a row that was not sent',
      { CampaignCriterionIds: IDS, NestedPartialErrors: [{ ...REFUSAL, Index: 7 }] },
    ],
    [
      'an error without a code',
      { CampaignCriterionIds: IDS, NestedPartialErrors: [{ Index: 0, BatchErrors: [] }] },
    ],
    ['a refusal without ids', { NestedPartialErrors: [{ ...REFUSAL, Index: 0 }] }],
    ['ids beside a fault', { CampaignCriterionIds: IDS, OperationErrors: [REFUSAL] }],
  ])('%s', (_what, json) => {
    expect(parse(json)).toMatchObject({ ok: false, error: { outcome: 'unknown' } });
  });

  it('nor "not applied" when a fault names rows that were added', () => {
    const fault = { OperationErrors: [REFUSAL] };
    expect(parse(fault, 400)).toMatchObject({ ok: false, error: { outcome: 'not_applied' } });
    const both = parse({ ...fault, CampaignCriterionIds: ['9000001001', null] }, 400);
    expect(both).toMatchObject({ ok: false, error: { code: '1464', outcome: 'unknown' } });
  });

  it('nor when ids of another form stand beside a fault', () => {
    const json = { CampaignCriterionIds: { Id: '9000001001' }, OperationErrors: [REFUSAL] };
    expect(parse(json)).toMatchObject({ ok: false, error: { code: '1464', outcome: 'unknown' } });
  });

  it('nor when one id stands for two rows', () => {
    for (const ids of [
      ['1', '1'],
      [1, '1'],
    ]) {
      expect(parse({ CampaignCriterionIds: ids, NestedPartialErrors: [] })).toMatchObject({
        ok: false,
        error: { code: 'unreadable', field: 'CampaignCriterionIds', outcome: 'unknown' },
      });
    }
  });

  it('gives the ids in the order of the rows', () => {
    const answer = parse({ CampaignCriterionIds: [9000001001, '9000001002'] });
    expect(answer).toEqual({ ok: true, value: { criterionIds: IDS } });
  });
});

describe('readTargets', () => {
  const inForce = (Status: unknown) => answered(read('Location', { Status })).places[0]?.inForce;

  it('takes only Active for "in force"', () => {
    expect(inForce('Active')).toBe(true);
    for (const status of ['Paused', 'Deleted', 'active', '', null, undefined]) {
      expect(inForce(status)).toBe(false);
    }
  });

  it('takes only the exact word for PeopleIn', () => {
    const option = (IntentOption: unknown) =>
      answered(read('LocationIntent', {}, { IntentOption })).intent?.option;
    expect(option('PeopleIn')).toBe('PeopleIn');
    for (const word of ['PeopleInOrSearchingForOrViewingPages', 'peoplein', null, undefined]) {
      expect(option(word)).toBe('other');
    }
  });

  it('refuses every row that is no answer to the question', () => {
    for (const type of ['Location', 'Radius', 'LocationIntent'] as const) {
      expect(read(type).ok).toBe(true);
      expect(read(type, { Criterion: null })).toMatchObject(UNREADABLE);
      expect(read(type, { Id: 0 })).toMatchObject(UNREADABLE);
      expect(read(type, { Type: null })).toMatchObject(UNREADABLE);
      expect(read(type, { CampaignId: '9000000302' })).toMatchObject(UNREADABLE);
      expect(read(type, {}, { Type: 'AgeCriterion' })).toMatchObject(UNREADABLE);
    }
    const Type = 'NegativeCampaignCriterion';
    expect(read('LocationIntent', { Type })).toMatchObject(UNREADABLE);
  });

  it('reads a row without the id of the campaign, and one without a name', () => {
    const { places } = answered(read('Location', { CampaignId: null }, { DisplayName: null }));
    expect(places[0]?.place).toEqual({ kind: 'platform', id: '43000001', label: '' });
  });

  it('never guesses a radius', () => {
    for (const criterion of [
      { Radius: null },
      { Radius: '0' },
      { Radius: 'wide' },
      { LatitudeDegrees: null },
      { LatitudeDegrees: '42.1' },
      { LongitudeDegrees: 181 },
      { RadiusUnit: null },
    ]) {
      expect(read('Radius', {}, criterion)).toMatchObject(UNREADABLE);
    }
  });

  it('takes no radius for a limit that nobody can have set', () => {
    for (const [Radius, RadiusUnit] of [
      ['801', 'Kilometers'],
      [501, 'Miles'],
      ['40075', 'Kilometers'],
      [40_075, 'Kilometers'],
      ['9999999999999999999', 'Kilometers'],
      ['9999999999999999999', 'Miles'],
    ]) {
      expect(read('Radius', {}, { Radius, RadiusUnit })).toMatchObject(UNREADABLE);
    }
    for (const [Radius, RadiusUnit, km] of [
      ['800', 'Kilometers', 800],
      ['500', 'Miles', 804.672],
    ]) {
      const { places } = answered(read('Radius', {}, { Radius, RadiusUnit }));
      expect(places[0]).toMatchObject({ place: { km }, inForce: true });
    }
  });

  it('asks only for a type it can read', () => {
    for (const type of ['Targets', 'Age', 'location', '', null, undefined, {}, 'constructor']) {
      const run = () => readTargets.build(CTX, { campaignId: CAMPAIGN, type: type as TargetType });
      expect(refusalProblems({ code: 'not_supported', field: 'type' }, run)).toEqual([]);
    }
  });

  it('turns miles into kilometres with three decimals', () => {
    const km = (Radius: unknown, RadiusUnit: string) =>
      answered(read('Radius', {}, { Radius, RadiusUnit })).places[0]?.place;
    expect(km('1', 'Miles')).toMatchObject({ km: 1.609 });
    expect(km(500, 'Miles')).toMatchObject({ km: 804.672 });
    expect(km(3, 'Kilometers')).toMatchObject({ km: 3 });
  });
});

it('notes say what a caller must know', () => {
  expect(Object.keys(TARGETING_NOTES)).toEqual(['setTargets', 'readTargets', 'setIntent']);
  for (const { note } of Object.values(TARGETING_NOTES)) {
    expect(note).toMatch(/setTargets; readTargets .*; setIntent .*; readTargets again/);
    expect(note).toMatch(/Never set the campaign active before .* in force .* PeopleIn/);
  }
  expect(TARGETING_NOTES.setTargets?.note).toMatch(
    /financial services, insurance, education, employment and housing/,
  );
  expect(TARGETING_NOTES.setTargets?.note).toContain('an entry that is no place');
  expect(TARGETING_NOTES.readTargets?.note).toContain('worldwide');
  expect(TARGETING_NOTES.readTargets?.note).toContain('over 800 km or 500 miles');
  expect(TARGETING_NOTES.setIntent?.note).toContain('only readTargets proves');
});
