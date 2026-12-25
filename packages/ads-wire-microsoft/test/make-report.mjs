// Makes the packed files in the fixtures of `downloadReport` and `placesFile`: a report is a CSV file
// in a zip, the places file a CSV file in GZip. The texts are written by hand from Microsoft's pages
// (guides/reports, guides/geographical-location-codes); all values are invented.
//
// `node packages/ads-wire-microsoft/test/make-report.mjs` puts the bytes, as base64, into the member
// `response.base64` of each fixture named here. The same texts always give the same bytes:
// `fixtures.test.ts` makes them again and compares.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync, strToU8, zipSync } from 'fflate';

/** A zip holds local time without a zone, so the time is made from local parts: the same anywhere. */
const FILE_TIME = new Date(2027, 0, 4, 12, 0, 0);

const zipOf = (...texts) =>
  zipSync(
    Object.fromEntries(texts.map((text, i) => [`3000000000000090${i + 1}.csv`, strToU8(text)])),
    { mtime: FILE_TIME },
  );
/** `mtime` 0: GZip's word for "no time". */
const gzipOf = (text) => gzipSync(strToU8(text), { mtime: 0 });
/** The first half of a file, as after a broken transfer. */
const cut = (bytes) => bytes.slice(0, Math.floor(bytes.length / 2));

const CAMPAIGNS =
  '"TimePeriod","AccountId","CampaignId","Spend","Impressions","Clicks","ConversionsQualified","Revenue"\n';
const ONE_ROW = `${CAMPAIGNS}"2027-01-04","9000000101","9000000301","12.50","400","31","4.00","900.00"\n`;

/** One report by the fixture it stands in. */
const REPORTS = {
  'answer.json': zipOf(
    `${CAMPAIGNS}"2027-01-02","9000000101","9000000301","12.50","400","31","4.00","900.00"
"2027-01-02","9000000101","9000000302","0.29","7","1","0.00","0.00"
"2027-01-04","9000000101","9000000301","1.15","52","2","1.00","45.5"
`,
  ),
  'answer-account.json': zipOf(
    `"TimePeriod","AccountId","Spend","Impressions","Clicks","ConversionsQualified","Revenue"
"2027-01-04","9000000101","12.79","407","32","4.00","900.00"
`,
  ),
  'answer-ad-group.json': zipOf(
    `"TimePeriod","AccountId","AdGroupId","Spend","Impressions","Clicks","ConversionsQualified","Revenue"
"2027-01-04","9000000101","9000000401","12.50","400","31","4.00","900.00"
`,
  ),
  'answer-ad.json': zipOf(
    `"TimePeriod","AccountId","AdId","Spend","Impressions","Clicks","ConversionsQualified","Revenue"
"2027-01-04","9000000101","9000000501","12.50","400","31","4.00","900.00"
`,
  ),
  'answer-keyword.json': zipOf(
    `"TimePeriod","AccountId","KeywordId","Spend","Impressions","Clicks","ConversionsQualified","Revenue"
"2027-01-04","9000000101","9000000601","12.50","400","31","4.00","900.00"
`,
  ),
  'answer-columns-in-another-order.json': zipOf(
    `"Clicks","Revenue","CampaignId","Impressions","TimePeriod","ConversionsQualified","AccountId","Spend"
"31","900.00","9000000301","400","2027-01-04","4.00","9000000101","12.50"
`,
  ),
  'answer-same-day-and-id-twice.json': zipOf(
    `${CAMPAIGNS}"2027-01-04","9000000101","9000000301","0.10","10","1","0.25","0.10"
"2027-01-04","9000000101","9000000302","12.50","400","31","4.00","900.00"
"2027-01-04","9000000101","9000000301","0.20","20","2","0.25","0.20"
`,
  ),
  'answer-commas-between-thousands.json': zipOf(
    `${CAMPAIGNS}"2027-01-02","9000000101","9000000301","1,234.56","1,234","1,234","1,234.56","900.00"
"2027-01-04","9000000101","9000000301","1,234","1,234,567","12,345","1,234","900.00"
`,
  ),
  'answer-commas-in-revenue.json': zipOf(
    `${CAMPAIGNS}"2027-01-02","9000000101","9000000301","12.50","400","31","4.00","1,234.56"
"2027-01-04","9000000101","9000000301","12.50","400","31","4.00","1,234"
`,
  ),
  'answer-fraction-of-leads.json': zipOf(
    `${CAMPAIGNS}"2027-01-04","9000000101","9000000301","12.50","400","31","4.50","900.00"
"2027-01-04","9000000101","9000000302","12.50","400","31","4.49","900.00"
"2027-01-04","9000000101","9000000303","12.50","400","31","0.5","900.00"
`,
  ),
  'answer-currency-without-digits.json': zipOf(
    `${CAMPAIGNS}"2027-01-04","9000000101","9000000301","1235","400","31","4.00","90000"
`,
  ),
  'answer-only-a-head.json': zipOf(CAMPAIGNS),
  'answer-byte-order-mark.json': zipOf(`\uFEFF${ONE_ROW}`),
  'answer-leads-dashes.json': zipOf(
    `${CAMPAIGNS}"2027-01-04","9000000101","9000000301","12.50","400","31","--","900.00"
`,
  ),
  'answer-leads-empty.json': zipOf(
    `${CAMPAIGNS}"2027-01-04","9000000101","9000000301","12.50","400","31","","900.00"
`,
  ),
  'answer-other-figures-dashes.json': zipOf(
    `${CAMPAIGNS}"2027-01-04","9000000101","9000000301","12.50","--","--","4.00","--"
`,
  ),
  'answer-other-figures-empty.json': zipOf(
    `${CAMPAIGNS}"2027-01-04","9000000101","9000000301","12.50","","","4.00",""
`,
  ),
  'error-spend-dashes.json': zipOf(
    `${CAMPAIGNS}"2027-01-02","9000000101","9000000301","12.50","400","31","4.00","900.00"
"2027-01-04","9000000101","9000000301","--","400","31","4.00","900.00"
`,
  ),
  'error-spend-empty.json': zipOf(
    `${CAMPAIGNS}"2027-01-02","9000000101","9000000301","12.50","400","31","4.00","900.00"
"2027-01-04","9000000101","9000000301","","400","31","4.00","900.00"
`,
  ),
  'error-number-with-a-sign.json': zipOf(
    `${CAMPAIGNS}"2027-01-04","9000000101","9000000301","12.50","400","31","4.00","-900.00"
`,
  ),
  'error-comma-that-parts-no-thousands.json': zipOf(
    `${CAMPAIGNS}"2027-01-04","9000000101","9000000301","12,5","400","31","4.00","900.00"
`,
  ),
  'error-conversions-for-qualified.json': zipOf(
    `"TimePeriod","AccountId","CampaignId","Spend","Impressions","Clicks","Conversions","Revenue"
"2027-01-04","9000000101","9000000301","12.50","400","31","0","900.00"
`,
  ),
  'error-without-days.json': zipOf(
    `"AccountId","CampaignId","Spend","Impressions","Clicks","ConversionsQualified","Revenue"
"9000000101","9000000301","12.50","400","31","4.00","900.00"
`,
  ),
  'error-foreign-account.json': zipOf(
    `${CAMPAIGNS}"2027-01-04","9000000101","9000000301","12.50","400","31","4.00","900.00"
"2027-01-04","9000000102","9000000302","12.50","400","31","4.00","900.00"
`,
  ),
  'error-day-before-the-range.json': zipOf(
    `${CAMPAIGNS}"2027-01-01","9000000101","9000000301","12.50","400","31","4.00","900.00"
"2027-01-02","9000000101","9000000301","12.50","400","31","4.00","900.00"
`,
  ),
  'error-day-after-the-range.json': zipOf(
    `${CAMPAIGNS}"2027-01-04","9000000101","9000000301","12.50","400","31","4.00","900.00"
"2027-01-05","9000000101","9000000301","12.50","400","31","4.00","900.00"
`,
  ),
  'error-two-files.json': zipOf(ONE_ROW, ONE_ROW),
  'error-no-file.json': zipOf(),
  'error-broken-zip.json': cut(zipOf(ONE_ROW)),
};

const PLACES = 'Location Id,Bing Display Name,Location Type,Replaces,Status,AdWords Location Id\n';

/** One places file by the fixture it stands in. */
const PLACES_FILES = {
  'answer.json': gzipOf(
    `${PLACES}190,United States,Country,,Active,2840
90000001,Springfield|Massachusetts|United States,City,,Active,
90000002,Oldtown|Massachusetts|United States,City,,Pending Deprecation,1000002
90000003,Goneville|Massachusetts|United States,City,,Deprecated,1000003
90000004,Laval|Quebec|Canada,City,,Active,1000004
`,
  ),
  'answer-country.json': gzipOf(
    `${PLACES}190,United States,Country,,Active,2840
90000001,Springfield|Massachusetts|United States,City,,Active,
90000004,Laval|Quebec|Canada,City,,Active,1000004
90000005,United States Street|Ontario|Canada,Neighborhood,,Active,
`,
  ),
  'answer-text.json': gzipOf(
    `${PLACES}90000001,Springfield|Massachusetts|United States,City,,Active,
90000006,Boston|Massachusetts|United States,City,,Active,1000006
90000007,West Springfield|Massachusetts|United States,City,,Active,
90000008,Springfield|Ontario|Canada,City,,Active,
`,
  ),
  'answer-text-over-two-parts.json': gzipOf(
    `${PLACES}90000001,Springfield|Massachusetts|United States,City,,Active,
90000009,Springfield|Illinois|United States,City,,Active,
`,
  ),
  'answer-country-and-text.json': gzipOf(
    `${PLACES}90000001,Springfield|Massachusetts|United States,City,,Active,
90000006,Boston|Massachusetts|United States,City,,Active,1000006
90000008,Springfield|Ontario|Canada,City,,Active,
`,
  ),
  'answer-last-name-is-no-country.json': gzipOf(
    `${PLACES}90000001,Springfield|Massachusetts|United States,City,,Active,
90000010,Harbour|Example Island,City,,Active,
90000004,Laval|Quebec|Canada,City,,Active,1000004
`,
  ),
  'answer-comma-in-a-name.json': gzipOf(
    `${PLACES}90000011,"Nassau|Bahamas, The",City,,Active,1000011
`,
  ),
  'answer-other-letters.json': gzipOf(
    `${PLACES}90000012,São Paulo|Brazil,City,,Active,1000012
`,
  ),
  'answer-other-columns.json': gzipOf(
    `Status,Location Type,New Column,Bing Display Name,AdWords Location Id,Replaces,Location Id
Active,City,something,Springfield|Massachusetts|United States,,,90000001
`,
  ),
  'error-column-missing.json': gzipOf(
    `Location Id,Bing Display Name,Location Type,Replaces,AdWords Location Id
90000001,Springfield|Massachusetts|United States,City,,
`,
  ),
  'error-row-without-id.json': gzipOf(
    `${PLACES}90000001,Springfield|Massachusetts|United States,City,,Active,
,Boston|Massachusetts|United States,City,,Active,1000006
`,
  ),
  'error-cut-file.json': cut(
    gzipOf(
      `${PLACES}190,United States,Country,,Active,2840
90000001,Springfield|Massachusetts|United States,City,,Active,
90000004,Laval|Quebec|Canada,City,,Active,1000004
`,
    ),
  ),
};

/** The bytes by the path of the fixture under `fixtures/`. */
export const packedFiles = Object.fromEntries([
  ...Object.entries(REPORTS).map(([file, bytes]) => [`downloadReport/${file}`, bytes]),
  ...Object.entries(PLACES_FILES).map(([file, bytes]) => [`placesFile/${file}`, bytes]),
]);

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const fixtures = join(dirname(fileURLToPath(import.meta.url)), 'fixtures');
  for (const [file, bytes] of Object.entries(packedFiles)) {
    const path = join(fixtures, file);
    const text = readFileSync(path, 'utf8');
    const member = /"base64": "[^"]*"/;
    if (!member.test(text)) throw new Error(`${file} has no member "base64"`);
    writeFileSync(
      path,
      text.replace(member, `"base64": "${Buffer.from(bytes).toString('base64')}"`),
    );
  }
}
