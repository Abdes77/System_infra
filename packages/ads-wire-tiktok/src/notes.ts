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
export const WIRE_NOTES: Readonly<Record<string, WireNote>> = {};
