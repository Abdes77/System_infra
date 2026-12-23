// The leads of Meta, Google, LinkedIn and TikTok as their wires hand them over, each with the record values that
// must come out of it. Written before the code that maps them, which has to give `expect` exactly.
//
// The rules behind `expect`:
// - Names of questions are compared without case, `_` and blanks. Known: `full_name`, `name`;
//   `first_name` with `last_name`; `email`, `work_email`; `phone`, `phone_number`,
//   `work_phone_number`; `postal_code`, `zip_code`, `post_code`; `city`; `message`.
// - The first answer that can be read fills its member; a further one for the same member goes to
//   `left`. An empty answer is nothing: it fills nothing and is not listed in `left`.
// - A value is kept as written: nothing is trimmed, cut, cleaned or set in lower case. Only a phone
//   number is rewritten, to `+<digits>`.
// - A phone number is read only when the whole value is one (digits, blanks, `( ) - . /`, a leading
//   `+` or `00`); a national one needs the country.
// - Only when no field is known by name: a single value that is an e-mail address is the e-mail, a
//   single value that is a phone number the phone. Two of a kind: neither.
// - `left` holds, in the order of the lead's fields, every other answer under its question as
//   written.
// - Without a name it is the e-mail, else the phone, else the text the caller passes in (`UNNAMED`).
import { readFileSync } from 'node:fs';

export type LeadPlatform = 'meta' | 'google' | 'linkedin' | 'tiktok';

export interface LeadField {
  name: string;
  value: string;
}

/** The members of the wires' `WireLead`. */
export interface FixtureLead {
  id: string;
  formId: string;
  at: string;
  campaignId: string | null;
  adGroupId: string | null;
  adId: string | null;
  fields: LeadField[];
  clickId: string | null;
  test: boolean;
}

export interface ExpectedLead {
  name: string;
  email: string | null;
  phone: string | null;
  postalCode: string | null;
  city: string | null;
  message: string | null;
  left: LeadField[];
}

export interface LeadFixture {
  id: string;
  title: string;
  /** The wire fixture the shape was taken from, its vendor page and the date read there. */
  source: string;
  /** The country national phone numbers are read with; null when none is known. */
  country: string | null;
  lead: FixtureLead;
  expect: ExpectedLead;
}

/** The text a case without name, e-mail and phone expects as its name. */
export const UNNAMED = 'Unnamed';

export function leadFixtures(platform: LeadPlatform): LeadFixture[] {
  const file = JSON.parse(readFileSync(new URL(`./${platform}.json`, import.meta.url), 'utf8')) as {
    platform: LeadPlatform;
    cases: LeadFixture[];
  };
  if (file.platform !== platform) throw new Error(`${platform}.json is of ${file.platform}`);
  return file.cases;
}
