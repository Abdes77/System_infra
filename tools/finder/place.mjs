// The one rule that decides whether a row of the release becomes a place of the catalogue, and how
// (autobuild/SPEC.md Q39.202, docs/design/part-39.md 9.2). Pure: no file, no network, no clock.
// Run under `tsx`: squares.mjs imports the format as TypeScript.
import { categoryOf } from './categories.mjs';
import { NO_REMOVALS, recordKey } from './removals.mjs';
import { roundCoordinate } from './squares.mjs';

/** @typedef {import('../../packages/server/src/finder/catalogue/format.ts').CataloguePlace} CataloguePlace */
/** @typedef {'country' | 'closed' | 'confidence' | 'removed' | 'dataset' | 'licence' | 'name' | 'position' | 'id'} DropReason */
/** @typedef {{ place: CataloguePlace } | { dropped: DropReason, dataset?: string, licence?: string }} Ruled */

export const MIN_CONFIDENCE = 0.6;
const NAME_LENGTH = 200;
/** Of street, city, region and postal code, so that one row cannot fill a file. */
const FIELD_LENGTH = 200;
const SITE_LENGTH = 500;
/** Of a text of a row nothing beyond this is looked at. */
const READ_LENGTH = 2000;

/** `@` and the two characters that NFKC turns into it, which folding a name would do. */
const AT = /[@\uff20\ufe6b]/u;
const ATS = /[@\uff20\ufe6b]/gu;
/** An e-mail address, also with one space around its `@`. Its last part begins with a letter: `Bar @ No.10` is none. */
const ADDRESS =
  /[^\s@\uff20\ufe6b,;:<>()[\]"]+\s?[@\uff20\ufe6b]\s?[^\s@\uff20\ufe6b,;:<>()[\]"]+\.\p{L}[^\s@\uff20\ufe6b.,;:<>()[\]"]+/gu;
/** Also encoded more than once (`%2540`). */
const ENCODED_AT = /%(25)*(40|ef%(25)*bc%(25)*a0|ef%(25)*b9%(25)*ab)/i;
/** A user of a site that many share, or a point on a map: `/@kalum`. Without it the address is another's. */
const HANDLE = /\/(@|%40)/i;
/** Digits beyond the 15 of an international number and a `00` before it are not one number. */
const PHONE_DIGITS = 17;

/**
 * A text of the row as the place holds it, or null: without control characters, without e-mail
 * addresses and any `@`, trimmed, at most `length` characters.
 */
function textOf(value, length) {
  if (typeof value !== 'string') return null;
  let text = value
    .slice(0, READ_LENGTH)
    .toWellFormed()
    .replace(/\p{Cc}/gu, '');
  if (AT.test(text))
    text = text
      .replace(ADDRESS, ' ')
      .replace(ATS, ' ')
      .replace(/\s{2,}/g, ' ');
  text = text.trim();
  // No text is longer in characters than in code units.
  if (text.length > length) text = [...text].slice(0, length).join('').trim();
  // A text of characters that are not seen is no text.
  return text.replace(/\p{Cf}/gu, '').trim() === '' ? null : text;
}

/** The first `http(s)` website as scheme, host and path; no query, fragment or user name. */
function siteOf(websites) {
  for (const website of websites ?? []) {
    if (typeof website !== 'string' || !/^\s*https?:\/\//i.test(website)) continue;
    const url = URL.parse(website.trim());
    // A host without a dot is no website: `http://http://kalum.example`, `http://none`.
    if (url === null || !url.hostname.includes('.') || HANDLE.test(url.pathname)) continue;
    const root = `${url.protocol}//${url.host}`;
    // A path that holds an address is left out.
    const path = AT.test(url.pathname) || ENCODED_AT.test(url.pathname) ? '/' : url.pathname;
    if (root.length >= SITE_LENGTH || AT.test(root)) continue;
    return root.length + path.length > SITE_LENGTH ? `${root}/` : `${root}${path}`;
  }
  return null;
}

/** The first number: its digits, with the `+` that leads it; no extension and no second number after it. */
function phoneOf(phones) {
  for (const phone of phones ?? []) {
    if (typeof phone !== 'string' || AT.test(phone)) continue;
    const [, lead, number] = /^([^0-9]*)([^\p{L}+;#]*)/u.exec(phone);
    const digits = number.replace(/[^0-9]/g, '');
    if (digits === '' || digits.length > PHONE_DIGITS) continue;
    return lead.includes('+') ? `+${digits}` : digits;
  }
  return null;
}

/** The first dataset of the row that may not be taken, `(none)` for a source without a name. */
function refusedDataset(sources, datasets) {
  // A row that names no source at all has none that is on the list.
  if (!sources?.length) return '(none)';
  for (const source of sources) {
    const name = source?.dataset ?? '(none)';
    // AllThePlaces is out whatever the list says.
    if (name === 'AllThePlaces' || !datasets.some((d) => d.dataset === name && d.take === true))
      return name;
  }
  return null;
}

/**
 * The first licence of the row that is not the one its dataset is on the list with. A source that names
 * none is as the list says. The spelling is the list's: in release 2026-12-16.0 every row has it so
 * (docs/research/finder-places.md, "Licences in the rows"). Another spelling of the same licence would
 * be named here once it was seen; until then its rows are left out and counted.
 */
function otherLicence(sources, datasets) {
  for (const { dataset, license } of sources) {
    if ((license ?? null) === null) continue;
    if (!datasets.some((d) => d.dataset === dataset && d.licence === license))
      return { dataset, licence: license };
  }
  return null;
}

/** Whether staff took the place out: by its id, or by the record of any source the row names. */
function isRemoved({ id, sources }, { placeIds, records }) {
  if (placeIds.size > 0 && (placeIds.has(id) || placeIds.has(textOf(id, FIELD_LENGTH))))
    return true;
  if (records.size === 0) return false;
  return (sources ?? []).some(
    (source) =>
      typeof source?.dataset === 'string' &&
      typeof source.record_id === 'string' &&
      records.has(recordKey(source.dataset, source.record_id)),
  );
}

/** The categories of the alternates, without repeats, `own` and those nothing maps. */
function otherCategoriesOf(alternates, own) {
  const keys = new Set();
  for (const primary of alternates ?? []) {
    const { key, mapped } = categoryOf({ primary });
    if (mapped && key !== own) keys.add(key);
  }
  return [...keys];
}

/**
 * One row of the release as a place, or why it is none. The reasons are asked in one order, and the
 * first one counts.
 * @param {any} row the release's own fields, and `longitude` and `latitude`
 * @param {{
 *   countries: string[], datasets: { dataset: string, licence: string, take: boolean }[],
 *   removed?: import('./removals.mjs').Removals,
 * }} rules
 * @returns {Ruled}
 */
export function toPlace(row, { countries, datasets, removed = NO_REMOVALS }) {
  const address = row.addresses?.[0];
  const country = address?.country;
  if (!countries.includes(country)) return { dropped: 'country' };
  if ((row.operating_status ?? 'open') !== 'open') return { dropped: 'closed' };
  const { confidence } = row;
  if (!(typeof confidence === 'number' && confidence >= MIN_CONFIDENCE))
    return { dropped: 'confidence' };
  if (isRemoved(row, removed)) return { dropped: 'removed' };
  const dataset = refusedDataset(row.sources, datasets);
  if (dataset !== null) return { dropped: 'dataset', dataset };
  const other = otherLicence(row.sources, datasets);
  if (other !== null) return { dropped: 'licence', ...other };
  const name = textOf(row.names?.primary, NAME_LENGTH);
  if (name === null) return { dropped: 'name' };
  const { latitude: lat, longitude: lng } = row;
  if (
    !(Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180)
  )
    return { dropped: 'position' };
  // Never in the release; a place without one could not be packed.
  const id = textOf(row.id, FIELD_LENGTH);
  if (id === null) return { dropped: 'id' };

  const { key: category } = categoryOf({
    primary: row.taxonomy?.primary,
    hierarchy: row.taxonomy?.hierarchy,
    basic: row.basic_category,
  });
  const region = address.region;
  const prefix = `${country}-`;
  return {
    place: {
      id,
      name,
      category,
      otherCategories: otherCategoriesOf(row.taxonomy?.alternates, category),
      country,
      region: textOf(
        typeof region === 'string' && region.startsWith(prefix)
          ? region.slice(prefix.length)
          : region,
        FIELD_LENGTH,
      ),
      city: textOf(address.locality, FIELD_LENGTH),
      postalCode: textOf(address.postcode, FIELD_LENGTH),
      street: textOf(address.freeform, FIELD_LENGTH),
      lat: roundCoordinate(lat),
      lng: roundCoordinate(lng),
      site: siteOf(row.websites),
      phone: phoneOf(row.phones),
      confidence: Math.min(1000, Math.floor(confidence * 1000)),
      source: 'overture',
    },
  };
}
