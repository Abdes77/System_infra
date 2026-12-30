// The read-back of a pause under way (step TADSS07e): the first of the two reads that leave without
// the features of the workspace. A pause leaves at every stage (`reduces.ts`), so whoever sent one
// must also learn whether it took effect, or the ads run on and nobody knows.
//
// The caller names the change in `readBackOf`. That proves nothing: this file looks the change up in
// the workspace's own journal and compares it with the request. True only for the read of the one
// campaign that the change pauses or removes, and only between two moments: `noteOpenStep` notes the
// step right before it leaves, and the note goes when the step is recorded. Before it there is
// nothing to read back; after it the door is shut again, without a clock.
//
// What the journal can not show: a process that ended between the note and the pause. Then the read
// says "still active" of the workspace's own campaign, and the pause is sent again. That spends
// nothing, and nobody else's data is read.
//
// The list holds the wires' `getObject` of a campaign (`packages/ads-wire-*`) word for word, and with
// it LinkedIn's `readState`, which is the same request. One thing is free: the order of the fields in
// Google's query, which its wire does not promise (`GOOGLE_FIELDS`). It is about campaigns alone,
// because a stop pauses campaigns. Figures are the other purpose: `figures-read.ts`.
import type { ChangeRow } from '../changes/journal.ts';
import type { AccountRef, SendInput } from './index.ts';
import type { BuiltAdsPlatform } from './platforms.ts';
import { addressParts, bodyText } from './request.ts';
import type { AdsPlatform, WireRequest } from './wire-types.ts';

/** A request in its parts, as written. */
export interface Parts {
  method: string;
  /** Host and path. */
  address: string;
  query: string | null;
  /** The names in lower case, in order, with a comma between them: one that is there twice shows. */
  headers: string;
  /** Null without one. */
  body: string | null;
}

/** Null: not readable, or a body that is no JSON in the one form `JSON.stringify` writes. */
export function partsOf(request: WireRequest): Parts | null {
  try {
    const at = addressParts(request.url);
    const names = Object.keys(request.headers).map((name) => name.toLowerCase());
    if (at === null || names.some((name) => !/^[a-z-]+$/.test(name))) return null;
    const body = request.body === undefined ? null : bodyText(request.body);
    // A member written twice, of which the platform may read the one we do not see.
    if (request.body !== undefined && JSON.stringify(JSON.parse(body ?? '')) !== body) return null;
    const address = `${at.host}${at.path}`;
    return { method: request.method, address, query: at.query, headers: names.sort().join(), body };
  } catch {
    return null;
  }
}

/** A request of a wire: each part is a pattern, null for a part it does not have. */
export interface Form {
  method: 'GET' | 'POST';
  address: RegExp;
  query: RegExp | null;
  body: RegExp | null;
}

const HOLES = {
  account: String.raw`\d{1,30}`,
  id: String.raw`\d{1,30}`,
  /** Names with `, ` between them; `GOOGLE_FIELDS` says which. */
  fields: '[a-z_.]+(?:, [a-z_.]+)*',
};

/** A form from its texts, word for word but for each `<name>`: there stands what `holes` says. */
export function formOf(
  method: Form['method'],
  address: string,
  { query, body }: { query?: string; body?: string },
  holes: Readonly<Record<string, string>> = HOLES,
): Form {
  const pattern = (text: string): RegExp =>
    new RegExp(
      `^${text
        .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        .replace(/<(\w+)>/g, (_, name: string) => `(?<${name}>${holes[name] ?? '(?!)'})`)}$`,
    );
  return {
    method,
    address: pattern(address),
    query: query === undefined ? null : pattern(query),
    body: body === undefined ? null : pattern(body),
  };
}

/** A value in an address, encoded as the wires do it; each `<name>` stays. */
export const encoded = (value: string): string =>
  encodeURIComponent(value).replace(/%3C(\w+)%3E/g, '<$1>');

/** All headers of a wire's read. Another one could make another request of it. */
const HEADERS: Readonly<Record<BuiltAdsPlatform, RegExp>> = {
  google: /^authorization,content-type(?:,login-customer-id)?$/,
  meta: /^authorization$/,
  microsoft: /^authorization,content-type,customeraccountid,customerid,developertoken$/,
  tiktok: /^access-token$/,
  linkedin: /^authorization,linkedin-version,x-restli-protocol-version$/,
};

/** What stands at each `<name>` of the form when the whole request has it, else null. */
export function readAs(
  platform: BuiltAdsPlatform,
  form: Form,
  parts: Parts,
): Readonly<Record<string, string>> | null {
  if (parts.method !== form.method || !HEADERS[platform].test(parts.headers)) return null;
  const found: Record<string, string> = {};
  for (const part of ['address', 'query', 'body'] as const) {
    const [pattern, text] = [form[part], parts[part]];
    if (pattern === null && text === null) continue;
    const hit = pattern === null || text === null ? null : pattern.exec(text);
    if (hit === null) return null;
    Object.assign(found, hit.groups);
  }
  return found;
}

/**
 * What Google's read of one campaign asks for. Its wire writes the status last and its recorded
 * request does not, and the wire's own tests leave the order free: so each of these once, in any
 * order, and no other field.
 */
const GOOGLE_FIELDS =
  'campaign.id, campaign.campaign_budget, campaign.advertising_channel_type, campaign.name, campaign.status, campaign.end_date_time, campaign_budget.amount_micros, campaign_budget.total_amount_micros, campaign_budget.period, campaign_budget.explicitly_shared, campaign_budget.reference_count';
const sorted = (fields: string): string => fields.split(', ').sort().join();

const CAMPAIGN: Readonly<Record<BuiltAdsPlatform, Form>> = {
  google: formOf('POST', 'googleads.googleapis.com/v26/customers/<account>/googleAds:search', {
    body: '{"query":"SELECT <fields> FROM campaign WHERE campaign.id = <id> LIMIT 1"}',
  }),
  meta: formOf('GET', 'graph.facebook.com/v27.0/<id>', {
    query: `fields=${encoded('id,name,status,effective_status,daily_budget,lifetime_budget,stop_time,issues_info')}&appsecret_proof={{secret:appSecretProof}}`,
  }),
  microsoft: formOf(
    'POST',
    'campaign.api.bingads.microsoft.com/CampaignManagement/v13/Campaigns/QueryByIds',
    {
      body: '{"AccountId":"<account>","CampaignIds":["<id>"],"CampaignType":"App, Audience, DynamicSearchAds, Hotel, ObjectiveBased, PerformanceMax, Search, Shopping","ReturnAdditionalFields":"LifetimeBudgetFields, CpvCpmBiddingScheme, BidStrategyId, CostPerSaleBiddingScheme, CrossAccountBidStrategyFields, ManualCpc, ManualCpi, MaxConversionValueBiddingScheme, MaxConversionValueWithMaxCpc, TargetCpaInMaxConversion, TargetImpressionShareBiddingScheme, PmaxAppCampaign, PmaxXboxCampaign, UnifiedCampaignFields"}',
    },
  ),
  tiktok: formOf('GET', 'business-api.tiktok.com/open_api/v1.3/smart_plus/campaign/get/', {
    query: `advertiser_id=<account>&filtering=${encoded('{"primary_status":"STATUS_ALL","campaign_ids":["<id>"]}')}`,
  }),
  linkedin: formOf('GET', 'api.linkedin.com/rest/adAccounts/<account>/adCampaignGroups/<id>', {}),
};

/** The campaign that the request reads and does nothing else, as the platform names it; else null. */
export function campaignRead(platform: AdsPlatform, request: WireRequest): string | null {
  if (!Object.hasOwn(CAMPAIGN, platform)) return null;
  const built = platform as BuiltAdsPlatform;
  const parts = partsOf(request);
  const hit = parts && readAs(built, CAMPAIGN[built], parts);
  if (!hit) return null;
  if (hit.fields !== undefined && sorted(hit.fields) !== sorted(GOOGLE_FIELDS)) return null;
  return hit.id ?? null;
}

/**
 * The campaign that an id of the wire names. Google's holds the budget and a letter too; one in
 * another form is that of an ad group, an ad or a keyword, whose first number is no campaign.
 */
const campaignOf = (platform: AdsPlatform, objectId: string): string | undefined =>
  platform === 'google' ? /^(\d+)~\d+~[SPDO]$/.exec(objectId)?.[1] : objectId;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Whether the request is the read-back of the pause or removal `readBackOf`, which is under way. */
export async function readsBack(input: SendInput, row: AccountRef): Promise<boolean> {
  const { db, request, readBackOf } = input;
  const campaign = campaignRead(row.platform, request);
  if (campaign === null || typeof readBackOf !== 'string' || !UUID.test(readBackOf)) return false;
  const [change] = await db.read((tx) =>
    tx.query<Pick<ChangeRow, 'account_id' | 'action' | 'raising' | 'state' | 'open_step'>>(
      `select account_id, action, raising, state, open_step from tenant.ads_changes
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, readBackOf],
    ),
  );
  if (change === undefined || change.account_id !== row.id) return false;
  const { kind, status, objectId } = Object(change.action) as Record<string, unknown>;
  return (
    kind === 'set_status' &&
    (status === 'paused' || status === 'removed') &&
    change.raising === false &&
    (change.state === 'sending' || change.state === 'unknown') &&
    change.open_step !== null &&
    typeof objectId === 'string' &&
    campaignOf(row.platform, objectId) === campaign
  );
}
