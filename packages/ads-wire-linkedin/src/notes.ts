// Q41.1004: what is known about each operation, by its name (manager operations as
// `manager.<name>`, the hook as `leadHook`). Each operation brings its own entry.
interface WireNote {
  /** The vendor's documentation page. */
  page: string;
  /** Day the page was read (YYYY-MM-DD). */
  read: string;
  confirmed: boolean;
  note: string;
}

const DOC = 'https://learn.microsoft.com/en-us/linkedin/marketing/';
const VIEW = '?view=li-lms-2026-11';
const ACCOUNTS = `${DOC}integrations/ads/account-structure/create-and-manage-accounts${VIEW}`;
const CAMPAIGNS = `${DOC}integrations/ads/account-structure/create-and-manage-campaigns${VIEW}`;
const CREATIVES = `${DOC}integrations/ads/account-structure/create-and-manage-creatives${VIEW}`;
const TARGETING = `${DOC}integrations/ads/advertising-targeting/ads-targeting${VIEW}`;
const PAGE_ROLES = `${DOC}community-management/organizations/organization-access-control-by-role${VIEW}`;

export const WIRE_NOTES: Record<string, WireNote> = {
  listAccounts: {
    page: ACCOUNTS,
    read: '2026-12-22',
    confirmed: true,
    note: 'Business accounts, active and closed, 100 a page; test accounts come too. LinkedIn gives no time zone and no cap: budget days and figures are in UTC.',
  },
  getAccount: {
    page: ACCOUNTS,
    read: '2026-12-22',
    confirmed: true,
    note: 'The account of the context, read as in listAccounts.',
  },
  listIdentities: {
    page: PAGE_ROLES,
    read: '2026-12-22',
    confirmed: true,
    note: 'LinkedIn names no greatest count, so 100 rows a page are asked for and not promised, and an organization can come again on a later page. The answer has no names (name is the id), and brand pages (urn:li:organizationBrand) are left out, because we send urn:li:organization only. An older form of the organization URN is read too, although no page shows it for page roles.',
  },
  listObjects: {
    page: CAMPAIGNS,
    read: '2026-12-22',
    confirmed: true,
    note: 'A campaign is a campaign group, an ad group a LinkedIn campaign, an ad a creative; 100 a page, every status but REMOVED. An unknown status is active, a budget in another currency or with too many decimals null. The landing address of an ad is not in a list.',
  },
  getObject: {
    page: CREATIVES,
    read: '2026-12-22',
    confirmed: true,
    note: 'Not found is null. LinkedIn says that some restricted interfaces of its ads answer 404 too. The landing address comes only here, for an ad.',
  },
  findByMarker: {
    page: CAMPAIGNS,
    read: '2026-12-22',
    confirmed: true,
    note: 'The pages of listObjects, newest first, kept when the name ends with the marker: read them to the end before "not there". The search by name is not used, because no page says whether it finds a part of a name and creatives have none.',
  },
  findTargets: {
    page: TARGETING,
    read: '2026-12-22',
    confirmed: false,
    note: 'At most 100 rows, with English names. country is not sent and does not filter: LinkedIn has no parameter for it. Job functions, seniorities and firm sizes have no search at LinkedIn, so the whole facet is asked for and the names are filtered here. No finder is documented for audiences (audienceMatchingSegments), nor for places without a query: the request is sent all the same, and a refusal by LinkedIn is an error.',
  },
};
