/**
 * What a member of the wire was written from. `page` is TikTok's documentation page, `read` the
 * day it was read (YYYY-MM-DD), `confirmed` false when the page could not settle the point, with
 * the reason in `note`.
 */
export interface WireNote {
  page: string;
  read: string;
  confirmed: boolean;
  note: string;
}

/** Keys are the operation names, `manager.<name>` and `leadHook`. */
export const WIRE_NOTES: Readonly<Record<string, WireNote>> = {
  listAccounts: {
    page: 'https://business-api.tiktok.com/portal/docs?id=1739432717798401',
    read: '2026-12-22',
    confirmed: false,
    note: [
      'With a managerId: /advertiser/balance/get/ (doc 1739939106470913), one request per 50 accounts;',
      'only accounts the Business Center administers, and the user must be Finance Manager or Analyst.',
      'Without: /bc/get/ (doc 1737115687501826), /bc/asset/get/ per Business Center, then',
      '/advertiser/info/ (doc 1739593083610113) per account. Requests: one per 50 Business Centers, for',
      'each Business Center at least one and one per 50 accounts, and one per account; 3 Business',
      'Centers with 20 accounts each cost 64. An account in two Business Centers comes twice, perhaps',
      'usable only once. An account outside every Business Center does not come at all. Rows of',
      '/advertiser/balance/get/ also hold names and addresses of people; they are not read.',
      'Not confirmed: total_page of an empty list; whether a Business Center still lists a deleted',
      'account (40300 and 40301 are passed over); the code for an account the token is not for',
      '(it ends the list as an error).',
    ].join(' '),
  },
  getAccount: {
    page: 'https://business-api.tiktok.com/portal/docs?id=1739593083610113',
    read: '2026-12-22',
    confirmed: true,
    note: [
      'Always with fields, otherwise names, addresses and telephone numbers of people come too.',
      'Statuses: doc 1737174886619138. owner_bc_id comes only for an admin of the owning Business',
      'Center. It does not say the role of the user: only listAccounts knows an analyst.',
    ].join(' '),
  },
  listIdentities: {
    page: 'https://business-api.tiktok.com/portal/docs?id=1740218420781057',
    read: '2026-12-22',
    confirmed: false,
    note: [
      'One stage per identity_type, because page_info is right only with one. AUTH_CODE (single posts',
      'of others) is not asked for. Left out: is_gpppa true, and for the two linked types',
      'can_push_video false or an available_status other than AVAILABLE. Not confirmed: what these',
      'two fields hold for CUSTOMIZED_USER (the page speaks only of the linked types), so they are',
      'not read there.',
    ].join(' '),
  },
};
