// The places of a campaign and the people counted as "in" them. A campaign without a wanted place, or
// with Microsoft's own wide intent, is shown worldwide at our cost: every doubt here is an error.
import { changeResult, faultOf, holdsNothing, nestedErrors, unreadable } from './errors.ts';
import type { WireNote } from './note.ts';
import { MAX_LIST_BYTES, readRows } from './objects.ts';
import { campaignRequest, idFrom, idText, isObject, readJson, refuse } from './request.ts';
import type { WireOperation, WirePlace, WireTargeting } from './wire.ts';

type Row = Record<string, unknown>;
type Radius = Extract<WirePlace, { kind: 'radius' }>;

export interface SetTargetsInput {
  campaignId: string;
  targeting: WireTargeting;
  /** The caller's word that `readTargets` has just shown a wanted place or radius in force. */
  hasPlace: boolean;
}
export interface SetTargetsOutput {
  /** One for each row: the wanted places, then the excluded ones, each in the order of the input. */
  criterionIds: string[];
}
const TARGET_TYPES = ['Location', 'Radius', 'LocationIntent'] as const;
export type TargetType = (typeof TARGET_TYPES)[number];
export interface ReadTargetsInput {
  campaignId: string;
  type: TargetType;
}
export interface TargetPlace {
  criterionId: string;
  place: WirePlace;
  excluded: boolean;
  /** Only `excluded: false` with `inForce: true` proves that the campaign is limited. */
  inForce: boolean;
}
export interface ReadTargetsOutput {
  type: TargetType;
  /** `[]` for `LocationIntent`. */
  places: TargetPlace[];
  /** null for the other two types, and when there is no such row: then the wide intent holds. */
  intent: { criterionId: string; option: 'PeopleIn' | 'other' } | null;
}
export interface SetIntentInput {
  campaignId: string;
  /** The id that `readTargets` gave in `intent`. */
  criterionId: string;
}

const PATH = 'CampaignCriterions';
const LIST = 'CampaignCriterions';
const IDS = 'CampaignCriterionIds';
const WANTED = 'BiddableCampaignCriterion';
const EXCLUDED = 'NegativeCampaignCriterion';
const MAX_ROWS = 100;
/** Microsoft's largest radius in each unit. */
const MAX_KM = 800;
const MAX_MILES = 500;
const KM_PER_MILE = 1.609344;

const within = (value: unknown, limit: number): value is number =>
  typeof value === 'number' && Math.abs(value) <= limit;
const isLatitude = (value: unknown) => within(value, 85);
const isLongitude = (value: unknown) => within(value, 180);

// ---------- requests ----------

function radiusCriterion({ latitude, longitude, km }: Radius): Row {
  const field = 'targeting.places';
  if (!isLatitude(latitude) || !isLongitude(longitude)) {
    refuse('bad_place', field, 'A latitude goes from -85 to 85, a longitude from -180 to 180.');
  }
  if (!within(km, MAX_KM) || km <= 0) {
    refuse('bad_place', field, 'A radius is more than 0 and at most 800 kilometres.');
  }
  return {
    Type: 'RadiusCriterion',
    LatitudeDegrees: latitude,
    LongitudeDegrees: longitude,
    Radius: String(Math.ceil(km)),
    RadiusUnit: 'Kilometers',
  };
}

const locationCriterion = (id: string, field: string): Row => ({
  Type: 'LocationCriterion',
  LocationId: idText(id, field),
});

/** Refused, because in a search campaign these only change bids and shut nobody out. */
function refuseLimits({ ageMin, ageMax, gender, targets }: WireTargeting): void {
  const given = { ageMin: ageMin !== null, ageMax: ageMax !== null, gender: gender !== 'all' };
  for (const [name, isGiven] of Object.entries({ ...given, targets: targets.length > 0 })) {
    if (isGiven) {
      refuse('not_supported', `targeting.${name}`, 'Search campaigns are limited by place only.');
    }
  }
}

function rowsOf({ campaignId, targeting, hasPlace }: SetTargetsInput): Row[] {
  const { places, excludedPlaces } = targeting;
  const CampaignId = idText(campaignId, 'campaignId');
  refuseLimits(targeting);
  // `for of` sees a hole too, which `map` passes over: it would go out as `null`.
  for (const [name, list] of Object.entries({ places, excludedPlaces })) {
    for (const place of list) {
      if (!isObject(place)) refuse('bad_place', `targeting.${name}`, 'This entry is no place.');
    }
  }
  const count = places.length + excludedPlaces.length;
  if (count === 0 || (places.length === 0 && hasPlace !== true)) {
    refuse('no_place', 'targeting.places', 'Without a wanted place the campaign runs worldwide.');
  }
  if (count > MAX_ROWS) {
    refuse('too_many', 'targeting.places', 'Microsoft takes at most 100 places in one request.');
  }
  return [
    ...places.map((place) => ({
      Type: WANTED,
      CampaignId,
      Criterion:
        place.kind === 'platform'
          ? locationCriterion(place.id, 'targeting.places')
          : radiusCriterion(place),
      CriterionBid: { Type: 'BidMultiplier', Multiplier: 0 },
    })),
    ...excludedPlaces.map((place) => {
      const field = 'targeting.excludedPlaces';
      if (place.kind !== 'platform') {
        refuse('not_supported', field, 'Microsoft cannot exclude a radius.');
      }
      return { Type: EXCLUDED, CampaignId, Criterion: locationCriterion(place.id, field) };
    }),
  ];
}

// ---------- answers ----------

/** The place of a row; null when it cannot be read. */
function placeOf(type: TargetType, criterion: Row): WirePlace | null {
  if (type === 'Location') {
    const id = idFrom(criterion.LocationId);
    const label = criterion.DisplayName;
    return id === null
      ? null
      : { kind: 'platform', id, label: typeof label === 'string' ? label : '' };
  }
  const { LatitudeDegrees: latitude, LongitudeDegrees: longitude, RadiusUnit: unit } = criterion;
  // Digits only and not 0, as text or as a number: the same form as an id.
  const size = Number(idFrom(criterion.Radius));
  if (!isLatitude(latitude) || !isLongitude(longitude) || size === 0) return null;
  if (unit !== 'Kilometers' && unit !== 'Miles') return null;
  // No request can have set it, and a circle around half the earth is no limit.
  if (!within(size, unit === 'Miles' ? MAX_MILES : MAX_KM)) return null;
  const km = unit === 'Miles' ? Number((size * KM_PER_MILE).toFixed(3)) : size;
  return { kind: 'radius', latitude: latitude as number, longitude: longitude as number, km };
}

/** What every row has, whatever its type; null for a row that is no answer to the question. */
function readRow(row: unknown, { campaignId, type }: ReadTargetsInput) {
  if (!isObject(row) || !isObject(row.Criterion)) return null;
  const { Criterion: criterion, CampaignId: owner } = row;
  const criterionId = idFrom(row.Id);
  const excluded = row.Type === EXCLUDED;
  if (criterionId === null || (!excluded && row.Type !== WANTED)) return null;
  if (criterion.Type !== type && criterion.Type !== `${type}Criterion`) return null;
  // The row of another campaign says nothing about this one.
  if (owner !== undefined && owner !== null && idFrom(owner) !== campaignId) return null;
  return { criterionId, criterion, excluded, inForce: row.Status === 'Active' };
}

// ---------- operations ----------

export const setTargets: WireOperation<SetTargetsInput, SetTargetsOutput> = {
  effect: 'change',
  build: (ctx, input) =>
    campaignRequest(ctx, 'POST', PATH, { CriterionType: 'Targets', [LIST]: rowsOf(input) }),
  parse(_ctx, { targeting }, response) {
    const count = targeting.places.length + targeting.excludedPlaces.length;
    const body = readJson(response);
    const { [IDS]: list, NestedPartialErrors: errors } = isObject(body) ? body : ({} as Row);
    const ids: unknown[] = Array.isArray(list) ? list : [];
    const fault = faultOf(response, 'NestedPartialErrors');
    if (fault !== null) {
      return { ok: false, error: holdsNothing(list) ? fault : { ...fault, outcome: 'unknown' } };
    }
    const refused = nestedErrors(errors, count, response).find((error) => error !== null);
    // The other rows are in force.
    if (refused) return { ok: false, error: { ...refused, outcome: 'unknown' } };
    const criterionIds = ids.map(idFrom).filter((id) => id !== null);
    // One id for two rows says that one of them is not there.
    return ids.length === count && new Set(criterionIds).size === count
      ? { ok: true, value: { criterionIds } }
      : { ok: false, error: unreadable(IDS) };
  },
};

export const readTargets: WireOperation<ReadTargetsInput, ReadTargetsOutput> = {
  effect: 'read',
  build(ctx, { campaignId, type }) {
    if (!TARGET_TYPES.includes(type))
      refuse('not_supported', 'type', 'This type is not read here.');
    return campaignRequest(
      ctx,
      'POST',
      `${PATH}/QueryByIds`,
      { CampaignId: idText(campaignId, 'campaignId'), [IDS]: null, CriterionType: type },
      MAX_LIST_BYTES,
    );
  },
  parse(_ctx, input, response) {
    const { type } = input;
    const answer = readRows(response, LIST);
    if ('fault' in answer) return { ok: false, error: answer.fault };
    if (answer.partial !== null) return { ok: false, error: answer.partial };
    const doubt = { ok: false, error: unreadable(LIST) } as const;
    // Which of two rows of intent holds is not known.
    if (answer.rows === null || (type === 'LocationIntent' && answer.rows.length > 1)) return doubt;

    const value: ReadTargetsOutput = { type, places: [], intent: null };
    for (const entry of answer.rows) {
      const row = readRow(entry, input);
      if (row === null) return doubt;
      const { criterionId, criterion, excluded, inForce } = row;
      if (type === 'LocationIntent') {
        if (excluded) return doubt;
        const holds = inForce && criterion.IntentOption === 'PeopleIn';
        value.intent = { criterionId, option: holds ? 'PeopleIn' : 'other' };
      } else {
        const place = placeOf(type, criterion);
        if (place === null) return doubt;
        value.places.push({ criterionId, place, excluded, inForce });
      }
    }
    return { ok: true, value };
  },
};

export const setIntent: WireOperation<SetIntentInput, { id: string }> = {
  effect: 'change',
  build: (ctx, { campaignId, criterionId }) =>
    campaignRequest(ctx, 'PUT', PATH, {
      CriterionType: 'Targets',
      [LIST]: [
        {
          Type: WANTED,
          CampaignId: idText(campaignId, 'campaignId'),
          Id: idText(criterionId, 'criterionId'),
          Criterion: { Type: 'LocationIntentCriterion', IntentOption: 'PeopleIn' },
        },
      ],
    }),
  parse(_ctx, { criterionId }, response) {
    const answer = changeResult(response, 'NestedPartialErrors', 1);
    if (!answer.ok) return answer;
    const error = answer.errors[0] ?? null;
    return error === null ? { ok: true, value: { id: criterionId } } : { ok: false, error };
  },
};

// ---------- notes ----------

const PAGES = 'https://learn.microsoft.com/en-us/advertising/campaign-management-service';
const ORDER =
  'The order, on a paused campaign: setTargets; readTargets for the places (Location, Radius) and for ' +
  'the intent (LocationIntent); setIntent with the id of that intent; readTargets again for both. Never ' +
  'set the campaign active before the last read shows a wanted place in force (excluded false, inForce ' +
  'true) and the intent PeopleIn.';

export const TARGETING_NOTES: Record<string, WireNote> = {
  setTargets: {
    page: `${PAGES}/addcampaigncriterions?view=bingads-13`,
    read: '2026-12-22',
    confirmed: false,
    note:
      `${ORDER} No intent is ever sent here: Microsoft adds its own wide one with the first place, and ` +
      'whether an explicit one in the first call would be kept is not confirmed. Not sent: languages ' +
      '(createCampaign sent them), the label of a place. Kilometres are rounded up to whole ones, so ' +
      'a radius reads back larger than it was asked for: compare with the rounded one. Refused: no place ' +
      'at all; an entry that is no place; excluded places alone while hasPlace is false, because then the campaign runs in the rest ' +
      'of the world; more than 100 rows; an excluded radius; ageMin, ageMax, a gender and targets, which ' +
      'only change bids in search campaigns; a radius of 0 or over 800 km; a latitude beyond 85 or a ' +
      'longitude beyond 180 degrees. hasPlace true is the word of the caller that readTargets has just ' +
      'shown a wanted place or radius in force. Done only when every row has an id of its own and none an error. ' +
      'When Microsoft refuses any row, the answer is the error of the first one with the outcome unknown, ' +
      'because the other rows are in force: read back and send only the missing rows. Which code says ' +
      'that a place is there already is not confirmed (4517, 4521, 1043 and 807 are possible, all of ' +
      'class conflict). An ad group with a place of its own ignores those of the campaign; we make none. ' +
      "Microsoft's rule for financial services, insurance, education, employment and housing: place counts as a " +
      'personal trait there and may not be used to personalise advertising, and no size of a place is ' +
      'excepted. The wire does not see the category; the planner decides which places may be used.',
  },
  readTargets: {
    page: `${PAGES}/getcampaigncriterionsbyids?view=bingads-13`,
    read: '2026-12-22',
    confirmed: false,
    note:
      `${ORDER} One type in each request. An empty list is an answer: no places in Location and none in ` +
      'Radius means that the campaign is shown worldwide, and no row of intent (intent null) means the wide ' +
      'one. A row that is not Active stays in the list with inForce false. An excluded place is no proof ' +
      'that the campaign is limited. An intent that is not known, or not in force, is other. That Location ' +
      'gives wanted and excluded places together is our reading. Miles come back as kilometres with three ' +
      'decimals; a radius over 800 km or 500 miles, which Microsoft does not take, cannot be read. Refused: ' +
      'another type than the three. A list that is null, missing or holds null, a row that cannot be read, of another type ' +
      'or of another campaign, two rows of intent and a partial error are errors, never a shorter list. ' +
      'What comes for a campaign without a row is not confirmed: code 4526 is an error of class notFound, ' +
      'and it means "open to the world" as well. A place that Microsoft has deprecated can lose its effect ' +
      'while it is still in this list. The answer may have 8,388,608 bytes, because there is no paging.',
  },
  setIntent: {
    page: `${PAGES}/updatecampaigncriterions?view=bingads-13`,
    read: '2026-12-22',
    confirmed: false,
    note:
      `${ORDER} Limits the campaign to people who are in its places. criterionId is the id that ` +
      'readTargets gave in intent, never the id of the campaign. No bid is sent, because Microsoft allows ' +
      'none for an intent. The answer holds no state and its form is not confirmed: only readTargets ' +
      'proves the change.',
  },
};
