// The `google_business` connector (autobuild/SPEC.md Q41.1541, Q41.2301, Q41.2302): a tenant's
// Google Business Profile, with a sign-in of its own beside `google_ads`. The first host is part of
// the owner of the connection's secret box, so the order of the hosts never changes.
//
// Google has one scope for this interface, and it can write too. So every request here is a GET that
// `get` builds on a host and path of this file: an input is digits in the path or one encoded value
// of the query, and any other member is refused. Every operation is `internal` and none has `rows`: a
// workflow, a data source or a script finds none of them.
//
// Ids, titles, cities and the facts of `facts.ts` leave the connector and nothing else: the name of a
// personal account is a person's name.
import type { JsonObject } from '@erp/config';
import type { EgressResponse } from '@erp/egress';
import { z } from 'zod';
import { cleanText, readLocation } from '../../advertising/business-profile/facts.ts';
import { ConnectorInputError, type ConnectorOperation, defineConnector } from '../registry.ts';
import { AUTH, answerOf, bodyOf, calendarFields, optionalText, textOf } from './calendar-inputs.ts';

const INFORMATION_HOST = 'mybusinessbusinessinformation.googleapis.com';
const ACCOUNTS_HOST = 'mybusinessaccountmanagement.googleapis.com';

/** The most one request may take. The reading job adds it up to stay under the limit of a run. */
export const REQUEST_TIMEOUT_MS = 5_000;

const MAX_ID = 25;
const MAX_PAGE_TOKEN = 1_000;
const LISTED = 'name,title,storefrontAddress,metadata';
const READ =
  'name,languageCode,title,categories,storefrontAddress,serviceArea,phoneNumbers,websiteUri,regularHours,serviceItems,profile,openInfo,metadata';

const L = (key: string) => `connectors:google_business.${key}`;
const { field } = calendarFields(L);
const idField = (name: string) => field(name, MAX_ID, { pattern: `[0-9]{1,${MAX_ID}}` });
const pageTokenField = field('pageToken', MAX_PAGE_TOKEN, { required: false });

// --- Requests ---

function onlyMembers(input: JsonObject, names: readonly string[]): void {
  if (Object.keys(input).some((name) => !names.includes(name))) {
    throw new ConnectorInputError('unknown_member', 'input');
  }
}

function idOf(input: JsonObject, name: string): string {
  const id = textOf(input, name, MAX_ID);
  if (!/^[0-9]+$/.test(id)) throw new ConnectorInputError('invalid_id', name);
  return id;
}

/** `&pageToken=...`, or nothing for the first page. */
function pageOf(input: JsonObject): string {
  const pageToken = optionalText(input, 'pageToken', MAX_PAGE_TOKEN);
  return pageToken === null ? '' : `&${new URLSearchParams({ pageToken })}`;
}

const get = (host: string, target: string): ReturnType<ConnectorOperation['build']> => ({
  method: 'GET',
  url: `https://${host}/v1/${target}`,
  headers: AUTH,
  policy: { timeoutMs: REQUEST_TIMEOUT_MS },
});

// --- Answers ---

/** `accounts/<id>` or `locations/<id>` with an id that the operations take. */
const nameIn = (list: string) => z.string().regex(new RegExp(`^${list}/[0-9]{1,${MAX_ID}}$`));
const idIn = (name: string): string => name.slice(name.indexOf('/') + 1);
/** An optional member of another type counts as missing. */
const nextPageToken = z.string().catch('');

const AccountPage = z.object({
  // Google leaves an empty list out, and the person's own account is always the first: an answer
  // without one is not the answer of a person who has none.
  accounts: z.array(z.object({ name: nameIn('accounts') })).min(1),
  nextPageToken,
});

const LocationPage = z.object({
  locations: z
    .array(
      z.object({
        name: nameIn('locations'),
        title: z.unknown().optional(),
        storefrontAddress: z.object({ locality: z.unknown().optional() }).catch({}),
        metadata: z.object({ hasVoiceOfMerchant: z.unknown().optional() }).catch({}),
      }),
    )
    .default([]),
  nextPageToken,
});

/** The reasons of a 403 by which Google refuses our whole project and not this tenant. */
const PROJECT_REASONS: ReadonlySet<string> = new Set([
  'SERVICE_DISABLED',
  'RATE_LIMIT_EXCEEDED',
  'RESOURCE_QUOTA_EXCEEDED',
]);
const Refusal = z.object({
  error: z.object({
    details: z.array(z.object({ reason: z.string().catch('') }).catch({ reason: '' })),
  }),
});

function readError(res: EgressResponse): JsonObject | null {
  if (res.status !== 403) return null;
  const reason = Refusal.safeParse(bodyOf(res)).data?.error.details.find((detail) =>
    PROJECT_REASONS.has(detail.reason),
  )?.reason;
  return reason === undefined ? null : { reason };
}

// --- The connector ---

export const googleBusiness = defineConnector({
  key: 'google_business',
  feature: 'advertising.business_profile',
  nameKey: L('name'),
  hosts: {
    fixed: [INFORMATION_HOST, ACCOUNTS_HOST, 'oauth2.googleapis.com', 'accounts.google.com'],
  },
  settings: [],
  secrets: [],
  oauth: {
    flow: 'code',
    authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    // No `revokeUrl`: Google's revocation ends every scope of our project for that person, so
    // removing the profile would cut the same person's Google Ads and our power to pause there.
    scopes: ['https://www.googleapis.com/auth/business.manage'],
    // Without both, Google gives no refresh token on a repeated sign-in.
    extraParams: { access_type: 'offline', prompt: 'consent' },
    clientIdEnv: 'OAUTH_GOOGLE_BUSINESS_ID',
    clientSecretEnv: 'OAUTH_GOOGLE_BUSINESS_SECRET',
    clientAuth: 'body',
  },
  operations: [
    {
      key: 'list_accounts',
      labelKey: L('operations.list_accounts.label'),
      internal: true,
      input: [pageTokenField],
      output: [],
      build(_conn, input) {
        onlyMembers(input, ['pageToken']);
        return get(ACCOUNTS_HOST, `accounts?pageSize=20${pageOf(input)}`);
      },
      read(res) {
        const page = answerOf(AccountPage, res);
        return {
          accounts: page.accounts.map((account) => idIn(account.name)),
          next: page.nextPageToken || null,
        };
      },
      readError,
    },
    {
      key: 'list_locations',
      labelKey: L('operations.list_locations.label'),
      internal: true,
      input: [idField('account'), pageTokenField],
      output: [],
      build(_conn, input) {
        onlyMembers(input, ['account', 'pageToken']);
        const account = idOf(input, 'account');
        return get(
          INFORMATION_HOST,
          `accounts/${account}/locations?pageSize=100&readMask=${LISTED}${pageOf(input)}`,
        );
      },
      read(res) {
        const page = answerOf(LocationPage, res);
        return {
          locations: page.locations.map((location) => ({
            id: idIn(location.name),
            title: cleanText(location.title, 100) ?? '',
            city: cleanText(location.storefrontAddress.locality, 60),
            verified: location.metadata.hasVoiceOfMerchant === true,
          })),
          next: page.nextPageToken || null,
        };
      },
      readError,
    },
    {
      key: 'get_location',
      labelKey: L('operations.get_location.label'),
      internal: true,
      input: [idField('location')],
      output: [],
      build(_conn, input) {
        onlyMembers(input, ['location']);
        return get(INFORMATION_HOST, `locations/${idOf(input, 'location')}?readMask=${READ}`);
      },
      read(res) {
        try {
          const { facts, ...location } = readLocation(bodyOf(res));
          return { ...location, facts: { ...facts } };
        } catch (error) {
          // The message is a code of `readLocation`, never a text of the answer.
          if (error instanceof RangeError)
            throw new ConnectorInputError('invalid_answer', error.message);
          throw error;
        }
      },
      readError,
    },
  ],
  test: { operation: 'list_accounts', input: {} },
});
