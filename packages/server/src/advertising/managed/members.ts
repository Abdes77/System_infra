// What a platform must be told about the customer (Q41.1215): the one list of the members, for the data
// itself (details.ts) and for the task that names those that are missing (tasks.ts).

/** The members, named as the columns of `tenant.ads_advertisers` and in their order. */
export const DETAIL_MEMBERS = [
  'legal_name',
  'country',
  'street',
  'city',
  'region',
  'postal_code',
  'phone',
  'website_url',
  'time_zone',
  'trade',
] as const;
export type DetailMember = (typeof DETAIL_MEMBERS)[number];

/** Those that can be missing: the phone need not be there. */
export const REQUIRED_MEMBERS: readonly DetailMember[] = DETAIL_MEMBERS.filter(
  (member) => member !== 'phone',
);
