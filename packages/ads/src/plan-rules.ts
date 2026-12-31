// The rules of a plan that has the right shape (Q41.105, Q41.106). The platform rows are what the wires
// refuse (`autobuild/specs/part-41/NOTES.md`, section 8) and what would advertise to more people than
// meant. Where a row leaves a doubt, the plan is refused; docs/DECISIONS.md (TADKS04) names the places.
import { isRate } from '@erp/money';
import { eastAsianWidth } from 'get-east-asian-width';
import { CAPABILITIES, type Capability } from './capabilities.ts';
import { convertUp } from './convert.ts';
import type {
  AdPlan,
  AdsPlatform,
  Category,
  Goal,
  PlanAd,
  PlanCampaign,
  PlanLeadForm,
  PlanPlace,
} from './model.ts';
import type { PlanContext, PlanProblem, PlanProblemCode } from './plan.ts';

/** Notes one problem; an `error` unless said. */
type Report = (
  code: PlanProblemCode,
  path: string,
  reason?: string,
  severity?: PlanProblem['severity'],
) => void;

/** What the rules of one campaign look at. */
interface Scope {
  campaign: PlanCampaign;
  /** JSON pointer of the campaign. */
  at: string;
  goal: Goal;
  capability: Capability;
  forms: readonly PlanLeadForm[];
  domains: readonly string[];
  report: Report;
}

// ---------- texts ----------

const CONTROL = /\p{Cc}/u;
/** Neither a space nor a character that shows nothing: U+FE0F, U+3164 and U+2800 are not `\p{Cf}`. */
const VISIBLE = /[^\s\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2800]/u;
/** Not `\p{Emoji}`, which holds the digits. */
const EMOJI = /\p{Extended_Pictographic}|\p{Emoji_Modifier}|\p{Regional_Indicator}|\u20e3/u;

const isBlank = (text: string) => !VISIBLE.test(text);

const COUNTS_WIDE: readonly AdsPlatform[] = ['google', 'microsoft', 'tiktok'];

/** Code points; at Google, Microsoft and TikTok a wide one is two. Unknown platform: the higher count. */
function textLength(text: string, platform: AdsPlatform | undefined): number {
  const wide = platform === undefined || COUNTS_WIDE.includes(platform);
  let length = 0;
  for (const character of text) {
    length += wide ? eastAsianWidth(character.codePointAt(0) as number) : 1;
  }
  return length;
}

const fits = (text: string, chars: number, platform: AdsPlatform | undefined) =>
  !isBlank(text) && textLength(text, platform) <= chars;

function isKeyword(text: string, platform: AdsPlatform): boolean {
  return fits(text, 80, platform) && !CONTROL.test(text) && text.trim().split(/\s+/u).length <= 10;
}

/** Two keywords that differ only in capitals or spaces are one to a platform. */
const sameKeyword = (text: string) =>
  text.normalize('NFC').trim().replace(/\s+/gu, ' ').toLowerCase();

/** Reports at `path(i)` every entry that was there before. */
function reportRepeats(
  values: readonly string[],
  code: PlanProblemCode,
  path: (index: number) => string,
  report: Report,
): void {
  const seen = new Set<string>();
  for (const [i, value] of values.entries()) {
    if (seen.has(value)) report(code, path(i));
    seen.add(value);
  }
}

// ---------- addresses ----------

/** The host as a browser writes it, or null for what is no host. */
function hostOf(domain: string): string | null {
  if (domain === '' || /[\s/\\?#@:]/u.test(domain)) return null;
  try {
    return new URL(`https://${domain}`).hostname;
  } catch {
    return null;
  }
}

/**
 * The longest address of a plan; 1,800 at the others. `landingUrl` adds at most 79 characters and the platform's
 * name: 83 at Meta, 87 at LinkedIn, 88 at Microsoft, 85 at Google, TikTok and Amazon. What a platform takes with
 * them: Meta 1,000, LinkedIn 500, Microsoft 2,048. No limit is known at TikTok, Google and Amazon.
 */
const LONGEST_ADDRESS: Partial<Record<AdsPlatform, number>> = { meta: 900, linkedin: 400 };

function checkUrl(
  address: string,
  at: string,
  platform: AdsPlatform | undefined,
  domains: readonly string[],
  report: Report,
): void {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    report('url', at);
    return;
  }
  // From the text, because `URL` repairs a missing slash and drops `:443` and an empty user name.
  // `https` in small letters and no half of an emoji (`\p{Cs}`): Meta's wire sends neither.
  const plain = /^https:\/\/[^\s/\\?#@:%]+(?:[/?#]|$)/u.test(address);
  const longest = (platform && LONGEST_ADDRESS[platform]) ?? 1800;
  // As sent: `ä` is six there.
  const length = Math.max(address.length, url.href.length);
  if (!plain || /[\s{}\\\p{Cc}\p{Cs}]/u.test(address) || length > longest) report('url', at);
  const host = url.hostname;
  if (host !== '' && !domains.some((d) => host === d || host.endsWith(`.${d}`))) {
    report('url_domain', at);
  }
}

// ---------- a campaign ----------

function checkBudget({ campaign, at, capability, report }: Scope, ctx: PlanContext): void {
  const { dailyMinor, kind, accountId } = campaign;
  const path = `${at}/dailyMinor`;
  const cents = capability.minDailyUsdCents[kind];
  const account = ctx.accounts.find(({ id }) => id === accountId);
  if (dailyMinor === 0) {
    report('budget_below_minimum', path);
    return;
  }
  if (cents === undefined || account === undefined) return;
  const { currency } = account;
  let smallest: number | null = cents;
  if (currency !== 'USD') {
    const rate = Object.hasOwn(ctx.usdRates, currency) ? ctx.usdRates[currency] : undefined;
    if (!isRate(rate)) {
      report('budget_below_minimum', path, 'no_rate', 'warning');
      return;
    }
    smallest = convertUp(cents, 'USD', currency, rate);
  }
  // Null: more than any budget can be.
  if (smallest === null || dailyMinor < smallest) report('budget_below_minimum', path);
}

function checkDates({ campaign, at, report }: Scope, today: string | undefined): void {
  const { startDay, endDay } = campaign;
  if (today !== undefined) {
    const daysAhead = (Date.parse(startDay) - Date.parse(today)) / 86_400_000;
    if (!(daysAhead >= 0 && daysAhead <= 365)) report('dates', `${at}/startDay`);
  }
  if (endDay !== null && endDay < startDay) report('dates', `${at}/endDay`);
}

function takesClickLimit({ platform, bid }: PlanCampaign, goal: Goal): boolean {
  if (platform === 'microsoft' || platform === 'amazon') return false;
  if (platform !== 'meta') return bid.strategy === 'max_clicks';
  return bid.strategy !== 'target_cost' && goal !== 'leads' && goal !== 'calls';
}

function checkBid({ campaign, at, goal, capability, report }: Scope): void {
  const { platform, kind, bid } = campaign;
  const noClicks = kind === 'performance_max' || (platform === 'tiktok' && goal === 'leads');
  if (!capability.bids.includes(bid.strategy) || (bid.strategy === 'max_clicks' && noClicks)) {
    report('bid_not_supported', `${at}/bid/strategy`);
  }
  const targetFits =
    bid.strategy === 'target_cost' ? (bid.targetMinor ?? 0) > 0 : bid.targetMinor === null;
  if (!targetFits) report('bid_not_supported', `${at}/bid/targetMinor`);
  const limit = bid.maxClickMinor;
  if (limit !== null && (limit === 0 || !takesClickLimit(campaign, goal))) {
    report('bid_not_supported', `${at}/bid/maxClickMinor`);
  }
}

// ---------- who sees it ----------

const RESTRICTED: readonly Category[] = ['housing', 'employment', 'credit'];

/** The only ages these two take; no end is `null`. */
const AGE_STEPS: Partial<Record<AdsPlatform, { from: readonly number[]; to: readonly number[] }>> =
  {
    google: { from: [18, 25, 35, 45, 55, 65], to: [24, 34, 44, 54, 64] },
    tiktok: { from: [18, 25, 35, 45, 55], to: [24, 34, 44, 54] },
  };

function radiusFits(
  place: PlanPlace,
  excluded: boolean,
  { platform, kind }: PlanCampaign,
): boolean {
  const { radiusKm, latitude, longitude } = place;
  if (radiusKm === null && latitude === null && longitude === null) return true;
  if (radiusKm === null || latitude === null || longitude === null) return false;
  if (radiusKm < 1 || radiusKm > 80) return false;
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return false;
  if (excluded || platform === 'tiktok' || platform === 'linkedin') return false;
  return platform !== 'google' || kind === 'search';
}

function checkPlaces({ campaign, at, report }: Scope, restricted: boolean): void {
  const { places, excludedPlaces } = campaign.targeting;
  if (places.length === 0) report('place_missing', `${at}/targeting/places`);
  for (const list of ['places', 'excludedPlaces'] as const) {
    for (const [i, place] of campaign.targeting[list].entries()) {
      const path = `${at}/targeting/${list}/${i}`;
      for (const member of ['region', 'city', 'postalCode'] as const) {
        const name = place[member];
        // Without its name it would be read as the whole country.
        if (name !== null && isBlank(name)) report('place_missing', `${path}/${member}`);
      }
      if (!radiusFits(place, list === 'excludedPlaces', campaign)) report('place_radius', path);
      if (!restricted) continue;
      if (place.postalCode !== null) report('targeting_restricted', `${path}/postalCode`);
      if (place.radiusKm !== null && place.radiusKm < 25) {
        report('targeting_restricted', `${path}/radiusKm`);
      }
    }
  }
  if (excludedPlaces.length > 0) {
    const path = `${at}/targeting/excludedPlaces`;
    if (campaign.platform === 'tiktok') report('facet_not_supported', path);
    if (campaign.platform === 'meta' && restricted) report('targeting_restricted', path);
  }
}

function checkAges({ campaign, at, report }: Scope): void {
  const { platform, targeting } = campaign;
  const { ageMin, ageMax } = targeting;
  const steps = AGE_STEPS[platform];
  const wrong = (age: number, allowed: readonly number[] | undefined) =>
    platform === 'microsoft' || age < 18 || age > 65 || allowed?.includes(age) === false;
  if (ageMin !== null && wrong(ageMin, steps?.from)) {
    report('facet_not_supported', `${at}/targeting/ageMin`);
  }
  if (ageMax !== null && (wrong(ageMax, steps?.to) || (ageMin !== null && ageMin > ageMax))) {
    report('facet_not_supported', `${at}/targeting/ageMax`);
  }
}

function checkTargeting(scope: Scope): void {
  const { campaign, at, capability, report } = scope;
  const { platform, kind, categories, targeting } = campaign;
  const { ageMin, ageMax, gender, languages, targets } = targeting;
  const limits = categories.filter((category) => RESTRICTED.includes(category));
  const restricted = limits.length > 0;
  checkPlaces(scope, restricted);
  checkAges(scope);
  if (platform === 'google' && kind === 'search' && languages.length > 0) {
    report('facet_not_supported', `${at}/targeting/languages`);
  }
  if (gender !== 'all' && platform === 'microsoft') {
    report('facet_not_supported', `${at}/targeting/gender`);
  }
  if (restricted) {
    if (ageMin !== null) report('targeting_restricted', `${at}/targeting/ageMin`);
    if (ageMax !== null) report('targeting_restricted', `${at}/targeting/ageMax`);
    if (gender !== 'all') report('targeting_restricted', `${at}/targeting/gender`);
  }
  const targetsAllowed = platform !== 'google' || kind === 'demand_gen';
  // A second restricted category takes the exception away.
  const jobsOnly = platform === 'linkedin' && limits.every((category) => category === 'employment');
  for (const [i, { facet, words }] of targets.entries()) {
    const path = `${at}/targeting/targets/${i}`;
    if (!targetsAllowed || !capability.facets.includes(facet) || isBlank(words)) {
      report('facet_not_supported', path);
    }
    if (restricted && !(jobsOnly && facet === 'job_function')) report('targeting_restricted', path);
  }
  for (const [i, category] of categories.entries()) {
    if (category === 'political') report('political_not_allowed', `${at}/categories/${i}`);
  }
}

// ---------- ads ----------

const TEXT_LISTS = ['headlines', 'longHeadlines', 'descriptions', 'primaryTexts', 'paths'] as const;

/** Meta's wire takes one of each: one ad per variant. */
const ONE_AT_META: readonly string[] = ['headlines', 'descriptions', 'primaryTexts'];

function checkTexts({ campaign, capability, report }: Scope, ad: PlanAd, at: string): void {
  const { platform, kind } = campaign;
  const rules = capability.texts[kind] ?? {};
  for (const field of TEXT_LISTS) {
    const lines = ad[field];
    const rule = rules[field] ?? { min: 0, max: 0, chars: 0 };
    const max =
      platform === 'meta' && ONE_AT_META.includes(field) ? Math.min(rule.max, 1) : rule.max;
    if (lines.length < rule.min || lines.length > max) report('text_count', `${at}/${field}`);
    if (rule.max === 0) continue;
    for (const [i, line] of lines.entries()) {
      if (!fits(line, rule.chars, platform)) report('text_length', `${at}/${field}/${i}`);
    }
  }
  const { descriptions, businessName } = ad;
  if (kind === 'performance_max' && descriptions.length > 0) {
    const hasShort = descriptions.some((line) => fits(line, 60, platform));
    if (!hasShort) report('text_length', `${at}/descriptions`);
  }
  if (isBlank(businessName)) report('text_count', `${at}/businessName`);
  else if (!fits(businessName, rules.businessName?.chars ?? 100, platform)) {
    report('text_length', `${at}/businessName`);
  }
}

/** The most files of an ad; 0: not used there. Not named: no limit of ours. */
const MOST_FILES: Record<AdsPlatform, { images?: number; logos: number; videos?: number }> = {
  google: { images: 20, logos: 5, videos: 0 },
  meta: { images: 1, logos: 0, videos: 1 },
  microsoft: { logos: 0, videos: 0 },
  // Each video is one entry of the ad, and it takes 50.
  tiktok: { logos: 0, videos: 50 },
  linkedin: { images: 1, logos: 0, videos: 0 },
  amazon: { logos: 0 },
};

function checkMedia({ campaign, capability, report }: Scope, ad: PlanAd, at: string): void {
  const { platform, kind } = campaign;
  const rule = capability.media[kind];
  if (rule === undefined) return;
  const withLogo = kind === 'performance_max' || kind === 'demand_gen';
  const most = { ...MOST_FILES[platform], ...(withLogo ? {} : { logos: 0 }) };
  const has = (field: 'images' | 'logos', ratio: string) =>
    ad[field].some((f) => f.ratio === ratio);

  const bothShapes = has('images', '1.91:1') && has('images', '1:1');
  if (ad.images.length < rule.minImages || (kind === 'performance_max' && !bothShapes)) {
    report('media_missing', `${at}/images`);
  }
  if (withLogo && !(kind === 'performance_max' ? has('logos', '1:1') : ad.logos.length > 0)) {
    report('media_missing', `${at}/logos`);
  }
  if (ad.videos.length < rule.minVideos) report('media_missing', `${at}/videos`);

  for (const field of ['images', 'logos', 'videos'] as const) {
    const limit = most[field];
    if (limit === 0 && ad[field].length > 0) {
      report('media_ratio', `${at}/${field}`, 'not_used');
      continue;
    }
    if (limit !== undefined && ad[field].length > limit) {
      report('media_ratio', `${at}/${field}`, 'too_many');
    }
    // A logo is a square.
    const ratios = field === 'logos' ? ['1:1'] : rule.ratios;
    for (const [i, { ratio }] of ad[field].entries()) {
      if (!ratios.includes(ratio)) report('media_ratio', `${at}/${field}/${i}/ratio`);
    }
  }
}

/** Their lead campaigns collect leads in a form only, and their other campaigns take none. */
const FORM_FOR_LEADS: readonly AdsPlatform[] = ['meta', 'tiktok', 'linkedin'];

function checkLeadForm(
  { campaign, goal, capability, forms, report }: Scope,
  ad: PlanAd,
  at: string,
) {
  const { platform, accountId } = campaign;
  const { leadFormKey } = ad;
  const byForm = FORM_FOR_LEADS.includes(platform);
  const known =
    leadFormKey === null
      ? !(byForm && goal === 'leads')
      : capability.leadForms &&
        !(byForm && goal !== 'leads') &&
        forms.some((form) => form.key === leadFormKey && form.accountId === accountId);
  if (!known) report('lead_form_unknown', `${at}/leadFormKey`);
}

function checkAd(scope: Scope, ad: PlanAd, at: string): void {
  const { campaign, goal, capability, domains, report } = scope;
  const { platform, kind } = campaign;
  checkUrl(ad.finalUrl, `${at}/finalUrl`, platform, domains, report);
  // What a kind asks that the platform does not have is not known.
  if (capability.kinds.includes(kind)) {
    checkTexts(scope, ad, at);
    checkMedia(scope, ad, at);
  }
  checkLeadForm(scope, ad, at);
  if (ad.phone === null ? goal === 'calls' : !/^\+[1-9]\d{6,14}$/.test(ad.phone)) {
    report('phone_missing', `${at}/phone`);
  }
  if (kind !== 'product' && ad.productIds.length > 0) {
    report('kind_not_supported', `${at}/productIds`);
  }
}

/** The name of a campaign or an ad group; the marker comes behind it. */
function checkName(name: string, at: string, platform: AdsPlatform, report: Report): void {
  const bytes = new TextEncoder().encode(name).length;
  if (isBlank(name) || [...name].length > 80 || (platform === 'linkedin' && bytes > 180)) {
    report('text_length', at);
  } else if (CONTROL.test(name) || (platform === 'tiktok' && EMOJI.test(name))) {
    report('text_length', at, 'characters');
  }
}

function checkAdGroups(scope: Scope): void {
  const { campaign, at, capability, report } = scope;
  const { platform, kind, adGroups } = campaign;
  if (adGroups.length > capability.maxAdGroups) report('ads_count', `${at}/adGroups`);
  reportRepeats(
    adGroups.map(({ key }) => key),
    'key_duplicate',
    (i) => `${at}/adGroups/${i}/key`,
    report,
  );
  for (const [g, { name, keywords, ads }] of adGroups.entries()) {
    const path = `${at}/adGroups/${g}`;
    checkName(name, `${path}/name`, platform, report);
    if (kind === 'search' && keywords.length === 0) report('keywords_missing', `${path}/keywords`);
    if (kind !== 'search' && keywords.length > 0) {
      report('keywords_not_supported', `${path}/keywords`);
    }
    const seen = new Set<string>();
    for (const [i, { text, match }] of keywords.entries()) {
      const same = `${match}:${sameKeyword(text)}`;
      if (!isKeyword(text, platform) || seen.has(same)) {
        report('keyword_text', `${path}/keywords/${i}/text`);
      }
      seen.add(same);
    }
    const most = kind === 'performance_max' ? 1 : 6;
    if (ads.length < 1 || ads.length > most) report('ads_count', `${path}/ads`);
    reportRepeats(
      ads.map(({ key }) => key),
      'key_duplicate',
      (i) => `${path}/ads/${i}/key`,
      report,
    );
    for (const [i, ad] of ads.entries()) checkAd(scope, ad, `${path}/ads/${i}`);
  }
}

function checkCampaign(scope: Scope, ctx: PlanContext): void {
  const { campaign, at, goal, capability, report } = scope;
  const { platform, accountId } = campaign;
  const account = ctx.accounts.find(({ id }) => id === accountId);
  if (account === undefined) report('account_unknown', `${at}/accountId`);
  else if (account.platform !== platform) report('account_platform', `${at}/accountId`);
  if (!capability.kinds.includes(campaign.kind)) report('kind_not_supported', `${at}/kind`);
  // Pay per lead has no day limit (design 4.2).
  if (campaign.localServices) report('kind_not_supported', `${at}/localServices`);
  // At the campaign, because the goal is the plan's and another campaign may do it.
  if (!capability.goals.includes(goal)) report('goal_not_supported', at);
  else if (goal === 'sales' && (platform === 'meta' || platform === 'tiktok')) {
    report('goal_not_supported', at, 'not_optimised', 'warning');
  }
  checkName(campaign.name, `${at}/name`, platform, report);
  checkBudget(scope, ctx);
  checkDates(scope, account?.today);
  checkBid(scope);
  checkTargeting(scope);
  const { negativeKeywords } = campaign;
  if (FORM_FOR_LEADS.includes(platform) && negativeKeywords.length > 0) {
    report('keywords_not_supported', `${at}/negativeKeywords`);
  }
  for (const [i, text] of negativeKeywords.entries()) {
    if (!isKeyword(text, platform)) report('keyword_text', `${at}/negativeKeywords/${i}`);
  }
  checkAdGroups(scope);
}

// ---------- lead forms ----------

function checkForm(
  form: PlanLeadForm,
  at: string,
  ctx: PlanContext,
  domains: readonly string[],
  report: Report,
): void {
  const platform = ctx.accounts.find(({ id }) => id === form.accountId)?.platform;
  if (platform === undefined) report('account_unknown', `${at}/accountId`);
  else if (!CAPABILITIES[platform].leadForms) report('lead_form_unknown', `${at}/accountId`);
  for (const [member, chars] of [
    ['name', 100],
    ['headline', 60],
    ['description', 200],
  ] as const) {
    if (!fits(form[member], chars, platform)) report('text_length', `${at}/${member}`);
  }
  checkUrl(form.privacyUrl, `${at}/privacyUrl`, platform, domains, report);
  checkUrl(form.thankYouUrl, `${at}/thankYouUrl`, platform, domains, report);
  const { fields } = form;
  // There are six fields, so different ones are never too many.
  if (fields.length === 0 || new Set(fields).size < fields.length) {
    report('text_count', `${at}/fields`);
  }
  if (platform === 'google' || platform === 'linkedin') {
    for (const [i, field] of fields.entries()) {
      if (field === 'message') report('text_count', `${at}/fields/${i}`);
    }
  }
}

/** Every problem of a plan of the right shape, in no order. Never throws. */
export function planRuleProblems(plan: AdPlan, ctx: PlanContext): PlanProblem[] {
  const problems: PlanProblem[] = [];
  const report: Report = (code, path, reason, severity = 'error') => {
    problems.push({ code, path, severity, params: reason === undefined ? {} : { reason } });
  };
  const domains = ctx.domains.map(hostOf).filter((host) => host !== null);
  for (const list of ['campaigns', 'leadForms'] as const) {
    reportRepeats(
      plan[list].map(({ key }) => key),
      'key_duplicate',
      (i) => `/${list}/${i}/key`,
      report,
    );
  }
  for (const [i, campaign] of plan.campaigns.entries()) {
    const scope: Scope = {
      campaign,
      at: `/campaigns/${i}`,
      goal: plan.goal,
      capability: CAPABILITIES[campaign.platform],
      forms: plan.leadForms,
      domains,
      report,
    };
    checkCampaign(scope, ctx);
  }
  for (const [i, form] of plan.leadForms.entries()) {
    checkForm(form, `/leadForms/${i}`, ctx, domains, report);
  }
  return problems;
}
