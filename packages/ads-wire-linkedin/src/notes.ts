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
};
