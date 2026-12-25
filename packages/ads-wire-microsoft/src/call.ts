// The telephone number of a campaign: a call extension, and its place at the campaign. An ad of
// Microsoft carries no number itself.
// The full data (`/max`) knows the ranges of numbers of each country. The small one of `hash.ts` has them
// only where countries share a calling code (+1) and else looks at the general form: an ad would show a
// number that no line can have. Neither knows a range that is newer than the library.
import {
  type CountryCode,
  getCountryCallingCode,
  parsePhoneNumberFromString,
} from 'libphonenumber-js/max';
import { changeResult, faultOf, holdsNothing, nestedErrors, unreadable } from './errors.ts';
import type { WireNote } from './note.ts';
import { campaignRequest, idFrom, idText, isObject, readJson, refuse } from './request.ts';
import type { WireOperation } from './wire.ts';

export interface CreatePhoneInput {
  /** Two capital letters. */
  country: string;
  /** E.164. */
  phone: string;
}
export interface AttachPhoneInput {
  campaignId: string;
  /** The id that `createPhone` gave. */
  extensionId: string;
}

/** `CallAdExtension.CountryCode`: Microsoft shows a number in these only. */
const COUNTRIES: readonly CountryCode[] = [
  ...(['AR', 'AT', 'AU', 'BR', 'CA', 'CH', 'CL', 'CO', 'DE', 'DK', 'ES'] as const),
  ...(['FI', 'FR', 'GB', 'HK', 'ID', 'IE', 'IN', 'IT', 'MX', 'MY', 'NL'] as const),
  ...(['NO', 'NZ', 'PE', 'PH', 'SE', 'SG', 'TH', 'TW', 'US', 'VE', 'VN'] as const),
];

/** The digits of the national way of writing. A refusal never quotes the number. */
function nationalDigits(phone: string, country: CountryCode): string {
  const number = parsePhoneNumberFromString(phone);
  // The parser also takes spaces, brackets and an extension; E.164 has none.
  if (number?.number !== phone || !number.isValid()) {
    return refuse('bad_phone', 'phone', 'The number is not a valid one in the form +12025550100.');
  }
  if (number.countryCallingCode !== getCountryCallingCode(country)) {
    refuse('bad_phone', 'phone', 'The number does not belong to the country.');
  }
  return number.formatNational().replace(/[^0-9]/g, '');
}

const createPhone: WireOperation<CreatePhoneInput, { id: string }> = {
  effect: 'change',
  build(ctx, input) {
    const country =
      COUNTRIES.find((code) => code === input.country) ??
      refuse('unknown_country', 'country', 'Microsoft shows no telephone number in this country.');
    return campaignRequest(ctx, 'POST', 'AdExtensions', {
      AccountId: idText(ctx.accountId, 'accountId'),
      AdExtensions: [
        {
          Type: 'CallAdExtension',
          CountryCode: country,
          PhoneNumber: nationalDigits(input.phone, country),
          IsCallOnly: false,
          IsCallTrackingEnabled: false,
        },
      ],
    });
  },
  parse(_ctx, _input, response) {
    const body = readJson(response);
    const { AdExtensionIdentities: list, NestedPartialErrors: errors } = isObject(body)
      ? body
      : ({} as Record<string, unknown>);
    const error =
      faultOf(response, 'NestedPartialErrors') ?? nestedErrors(errors, 1, response)[0] ?? null;
    if (error !== null) {
      // Something stands beside the error, so the number may be there.
      return { ok: false, error: holdsNothing(list) ? error : { ...error, outcome: 'unknown' } };
    }
    const first: unknown = Array.isArray(list) && list.length === 1 ? list[0] : null;
    const id = isObject(first) ? idFrom(first.Id) : null;
    return id === null
      ? { ok: false, error: unreadable('AdExtensionIdentities') }
      : { ok: true, value: { id } };
  },
};

const attachPhone: WireOperation<AttachPhoneInput, { id: string }> = {
  effect: 'change',
  build: (ctx, { campaignId, extensionId }) =>
    campaignRequest(ctx, 'POST', 'AdExtensionsAssociations/Set', {
      AccountId: idText(ctx.accountId, 'accountId'),
      AdExtensionIdToEntityIdAssociations: [
        {
          AdExtensionId: idText(extensionId, 'extensionId'),
          EntityId: idText(campaignId, 'campaignId'),
        },
      ],
      AssociationType: 'Campaign',
    }),
  parse(_ctx, { campaignId }, response) {
    const answer = changeResult(response, 'PartialErrors', 1);
    if (!answer.ok) return answer;
    const error = answer.errors[0] ?? null;
    return error === null ? { ok: true, value: { id: campaignId } } : { ok: false, error };
  },
};

export const microsoftCall = { createPhone, attachPhone };

// ---------- notes ----------

const PAGES = 'https://learn.microsoft.com/en-us/advertising/campaign-management-service';

export const CALL_NOTES: Record<string, WireNote> = {
  createPhone: {
    page: `${PAGES}/addadextensions?view=bingads-13`,
    read: '2026-12-22',
    confirmed: false,
    note:
      'Makes a call extension of the account; it is shown only after attachPhone. The digits of the ' +
      'national way of writing are sent (2025550155, in the United Kingdom with the leading 0). That this ' +
      'is the form Microsoft wants is not confirmed. Calls go to our own number: no tracking number, and ' +
      'the ad keeps its landing page. No hours are sent, so the number is shown at all times. Refused, ' +
      'without quoting the number: one that is not in E.164 or not in the ranges of numbers of its country, one whose calling code is not ' +
      'that of the country, and a country that is not one of the 33 in which Microsoft shows numbers. A ' +
      'number of another country with the same calling code (all of +1 for US and CA) and a number that costs ' +
      'the caller more are not refused here. The ranges are those of the installed libphonenumber-js: a ' +
      'number in a very new area code is refused until the library knows it. Nothing ' +
      'marks an extension as ours: a repeat, also after the outcome unknown, makes a second number that ' +
      'nobody sees.',
  },
  attachPhone: {
    page: `${PAGES}/setadextensionsassociations?view=bingads-13`,
    read: '2026-12-22',
    confirmed: false,
    note:
      'Only for a campaign without a number: a campaign holds one at most, and whether a second one ' +
      'replaces the first or is refused is not confirmed. A number stands at a campaign, never at an ad ' +
      'group. The answer holds no state and its form is not confirmed; id is the id of the campaign.',
  },
};
