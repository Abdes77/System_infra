// Good inputs for creating a campaign and an ad set, changed one part at a time by the tests.
import type {
  CreateAdGroupInput,
  CreateCampaignInput,
  WireBid,
  WirePlace,
  WireRequest,
  WireTargeting,
} from '../src/wire.ts';

const NAME = 'Spring [k3x9m2p7q4wd]';
const MARKER = 'k3x9m2p7q4wd';

export const place = (id: string): WirePlace => ({ kind: 'platform', id, label: 'A place' });
export const radius = (km: number): WirePlace => ({
  kind: 'radius',
  latitude: 40.7128,
  longitude: -74.006,
  km,
});
export const bid = (more: Partial<WireBid> = {}): WireBid => ({
  strategy: 'max_clicks',
  targetMinor: null,
  maxClickMinor: null,
  ...more,
});
export const targeting = (more: Partial<WireTargeting> = {}): WireTargeting => ({
  places: [place('country:US')],
  excludedPlaces: [],
  languages: [],
  ageMin: null,
  ageMax: null,
  gender: 'all',
  targets: [],
  ...more,
});
export const campaignInput = (more: Partial<CreateCampaignInput> = {}): CreateCampaignInput => ({
  name: NAME,
  marker: MARKER,
  kind: 'feed',
  goal: 'visits',
  status: 'paused',
  dailyMinor: 2_500,
  startDay: '2027-01-04',
  endDay: '2027-01-31',
  bid: bid(),
  targeting: targeting(),
  categories: [],
  negativeKeywords: [],
  localServices: false,
  requestId: 'c0000000000000000000000000000001',
  ...more,
});
export const adGroupInput = (more: Partial<CreateAdGroupInput> = {}): CreateAdGroupInput => ({
  campaignId: '4001',
  name: NAME,
  marker: MARKER,
  status: 'active',
  campaignKind: 'feed',
  goal: 'visits',
  dailyMinor: null,
  startDay: '2027-01-04',
  endDay: '2027-01-31',
  bid: bid(),
  targeting: targeting(),
  categories: [],
  requestId: 'a0000000000000000000000000000001',
  ...more,
});

/** The body of a request as Meta reads it. */
export function bodyOf({ body }: WireRequest) {
  if (typeof body !== 'string') throw new Error('the body is no text');
  return JSON.parse(body);
}
