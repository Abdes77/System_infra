// What every campaign of ours has, whatever is asked for (Q41.613), and the fields of each kind.
// Google's own defaults would reach further than the plan or show words and pictures nobody
// checked, so each of them is switched off by name.
import type { CampaignLetter } from '../ids.ts';
import type { JsonObject } from '../read.ts';

/**
 * Only people who are in the chosen places. Google's default also reaches people who are merely
 * interested in them, so this is sent for every kind and never left out.
 */
export const IN_THE_PLACES = {
  positiveGeoTargetType: 'PRESENCE',
  negativeGeoTargetType: 'PRESENCE',
} as const;

/** Only Google's own search pages: no partner sites and no other websites. */
export const GOOGLE_SEARCH_ONLY = {
  targetGoogleSearch: true,
  targetSearchNetwork: false,
  targetContentNetwork: false,
  targetPartnerSearchNetwork: false,
} as const;

const WRITTEN_BY_GOOGLE = [
  'TEXT_ASSET_AUTOMATION',
  'FINAL_URL_EXPANSION_TEXT_ASSET_AUTOMATION',
] as const;

/**
 * The texts, pages, pictures and videos Google would make by itself, all that a campaign of the
 * kind takes. Demand Gen has none here: there they are switched off on the ad.
 */
export const MADE_BY_GOOGLE = {
  S: WRITTEN_BY_GOOGLE,
  P: [
    ...WRITTEN_BY_GOOGLE,
    'GENERATE_ENHANCED_YOUTUBE_VIDEOS',
    'GENERATE_IMAGE_ENHANCEMENT',
    'GENERATE_IMAGE_EXTRACTION',
    'AUTOMATED_VIDEO_CRAWL',
  ],
} as const;

/** Political advertising is refused, so this declaration holds for every campaign we make. */
export const NOT_POLITICAL = 'DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING';

const optedOut = (types: readonly string[]): JsonObject[] =>
  types.map((assetAutomationType) => ({
    assetAutomationType,
    assetAutomationStatus: 'OPTED_OUT',
  }));

/** The fields of a new campaign that only its kind decides. */
export function kindFields(letter: CampaignLetter): JsonObject {
  switch (letter) {
    case 'S':
      return {
        advertisingChannelType: 'SEARCH',
        networkSettings: GOOGLE_SEARCH_ONLY,
        // AI Max would also treat every keyword as a broad one.
        aiMaxSetting: { enableAiMax: false },
        assetAutomationSettings: optedOut(MADE_BY_GOOGLE.S),
      };
    case 'P':
      return {
        advertisingChannelType: 'PERFORMANCE_MAX',
        // On by itself, and then a name and a logo must come in the same request.
        brandGuidelinesEnabled: false,
        assetAutomationSettings: optedOut(MADE_BY_GOOGLE.P),
      };
    case 'D':
      return {
        advertisingChannelType: 'DEMAND_GEN',
        // With true, Google's default, places and languages are the ad group's and those of the
        // campaign would limit nothing.
        demandGenCampaignSettings: { upgradedTargeting: false },
      };
    default:
      throw new TypeError('letter is not of a kind the wire makes');
  }
}
