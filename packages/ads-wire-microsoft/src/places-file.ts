// The ids of places, from the file in which Microsoft lists them all: one request for its address,
// one for the file. It serves the search box; what is sent to Microsoft later is the id alone.
import { faultOf, unreadable } from './errors.ts';
import type { WireNote } from './note.ts';
import { campaignRequest, downloadRequest, idFrom, isDay, readJson, refuse } from './request.ts';
import {
  fileError,
  gunzipLimited,
  MAX_FILE_BYTES,
  MAX_UNPACKED_BYTES,
  readTable,
  storeError,
} from './unpack.ts';
import countries from './vendor/countries.json' with { type: 'json' };
import type { WireAnswer, WireOperation } from './wire.ts';

export interface PlacesFileUrlInput {
  /** Only English: the country is read from the English names. */
  language: 'en';
}
export interface PlacesFileUrlOutput {
  url: string;
  /** UTC instant, ISO text: the file is worth fetching when this is later than last time. */
  modified: string;
}
export interface PlacesFileInput {
  url: string;
  /** ISO 3166-1 alpha-2, or null for all. */
  country: string | null;
  /** A part of the label, in capitals or not, or null for all. */
  text: string | null;
}
export interface PlaceRow {
  id: string;
  label: string;
  /** Microsoft's word: `City`, `PostalCode` and others, new ones too. */
  kind: string;
  /** Empty when the name does not tell it. */
  country: string;
}

// ---------- the address ----------

const UTC_TIME = /^([0-9-]{10})(T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]+)?)(?:Z|\+00:00)?$/;

/** The member is UTC by its name, so a time without a zone gets its `Z`. */
function utcFrom(value: unknown): string | null {
  const [, day = '', time = ''] = UTC_TIME.exec(typeof value === 'string' ? value : '') ?? [];
  return isDay(day) && !Number.isNaN(Date.parse(`${day}${time}Z`)) ? `${day}${time}Z` : null;
}

export const placesFileUrl: WireOperation<PlacesFileUrlInput, PlacesFileUrlOutput> = {
  effect: 'read',
  build(ctx, { language }) {
    if (language !== 'en') {
      refuse('unknown_language', 'language', 'The places file is read in English only.');
    }
    return campaignRequest(ctx, 'POST', 'GeoLocationsFileUrl/Query', {
      Version: '2.0',
      LanguageLocale: language,
      CompressionType: 'GZip',
    });
  },
  parse(_ctx, _input, response) {
    const fault = faultOf(response, null);
    if (fault !== null) return { ok: false, error: fault };
    const { FileUrl: url, LastModifiedTimeUtc } = readJson(response) as Record<string, unknown>;
    const modified = utcFrom(LastModifiedTimeUtc);
    if (typeof url !== 'string' || url === '') return { ok: false, error: unreadable('FileUrl') };
    return modified === null
      ? { ok: false, error: unreadable('LastModifiedTimeUtc') }
      : { ok: true, value: { url, modified } };
  },
};

// ---------- the file ----------

const CODE_OF_COUNTRY = new Map(Object.entries(countries));
const COLUMNS = ['Location Id', 'Bing Display Name', 'Location Type', 'Status'];

const refused = (field: string | null): WireAnswer<never> => ({
  ok: false,
  error: fileError('places_unreadable', "Microsoft's file of places could not be read.", field),
});

const isPacked = (bytes: Uint8Array) => bytes[0] === 0x1f && bytes[1] === 0x8b;

export const placesFile: WireOperation<PlacesFileInput, PlaceRow[]> = {
  effect: 'read',
  build(_ctx, { url, country }) {
    // `us` would find only the places without a country, and look like an answer.
    if (country !== null && !/^[A-Z]{2}$/.test(country)) {
      refuse('unknown_country', 'country', 'A country is written with two capital letters.');
    }
    return downloadRequest(url, MAX_FILE_BYTES);
  },
  parse(_ctx, input, { status, body }) {
    const error = storeError(status);
    if (error !== null) return { ok: false, error };
    const csv = isPacked(body) ? gunzipLimited(body, MAX_UNPACKED_BYTES) : body;
    if (csv === 'unreadable') return refused(null);
    if (csv === 'too_large' || csv.length > MAX_UNPACKED_BYTES) {
      const message = "Microsoft's file of places is larger than 64 MiB.";
      return { ok: false, error: fileError('places_too_large', message, null) };
    }

    const wanted = (input.text ?? '').toLowerCase();
    const places: PlaceRow[] = [];
    const read = readTable(csv, COLUMNS, (value) => {
      const id = idFrom(value('Location Id'));
      if (id === null) return 'Location Id';
      if (value('Status') !== 'Active') return null;
      const parts = value('Bing Display Name').split('|');
      const label = parts.join(', ');
      const country = CODE_OF_COUNTRY.get(parts.at(-1) ?? '') ?? '';
      const isInCountry = input.country === null || country === '' || country === input.country;
      if (isInCountry && label.toLowerCase().includes(wanted)) {
        places.push({ id, label, kind: value('Location Type'), country });
      }
      return null;
    });
    return read.ok ? { ok: true, value: places } : refused(read.field);
  },
};

// ---------- notes ----------

const PAGES = 'https://learn.microsoft.com/en-us/advertising';

export const PLACES_NOTES: Record<string, WireNote> = {
  placesFileUrl: {
    page: `${PAGES}/campaign-management-service/getgeolocationsfileurl?view=bingads-13`,
    read: '2026-12-22',
    confirmed: true,
    note:
      'Asks for the English file, version 2.0, packed with GZip; another language is refused, because ' +
      'the country is read from the English names. The address works for about 15 minutes. Fetch the file ' +
      'only when modified is later than last time; Microsoft advises to look once or twice a month.',
  },
  placesFile: {
    page: `${PAGES}/guides/geographical-location-codes?view=bingads-13`,
    read: '2026-12-22',
    confirmed: false,
    note:
      'Fetched without any secret. Neither the size of the file nor its host stands on a page: only ' +
      '*.blob.core.windows.net is taken, another host shows as unexpected_host, and the limits are 8 MiB ' +
      'packed and 64 MiB unpacked (places_too_large). A packed file that is cut off is places_unreadable; ' +
      'one that came unpacked and was cut at the end of a row cannot be told from a whole one. Only rows ' +
      'with the status Active are given out. The file has no column for the country: it is read from the ' +
      'last part of the English name, which Microsoft advises against, so it serves the search box and ' +
      'the id decides. Where that part is no name of the table Country Codes, country is empty and the ' +
      'row is given out under every country asked for. The codes are those of that table: it has AN for ' +
      'Bonaire, Curaçao, Saba, Sint Eustatius and Sint Maarten, and lacks some countries. Several ids can ' +
      'have the same label. Refused: a country that is not two capital letters.',
  },
};
