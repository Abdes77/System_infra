// Writes `fixtures/v26-fields.json`: the names of the members, enum values and lists our requests
// and queries can use, taken from Google's two definition documents. It opens no connection. How to
// make it again (from the repository's root; the downloads stay in `.tmp/`):
//   curl -o .tmp/tadg/ads.json 'https://googleads.googleapis.com/$discovery/rest?version=v26'
//   curl -o .tmp/tadg/dm.json 'https://datamanager.googleapis.com/$discovery/rest?version=v1'
//   node packages/ads-wire-google/test/extract-fields.mjs .tmp/tadg/ads.json .tmp/tadg/dm.json
//   pnpm exec biome check --write packages/ads-wire-google/test/fixtures/v26-fields.json
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const TARGET = fileURLToPath(new URL('./fixtures/v26-fields.json', import.meta.url));

/** `GoogleAdsGoogleadsV26Common__Metrics`, or nested `GoogleAdsGoogleadsV26Resources_Campaign_…`. */
const PREFIX = /^GoogleAdsGoogleadsV\d+[A-Z][a-z]+_+/;

const ADS_START = [
  ...[
    'SearchGoogleAdsRequest',
    'MutateGoogleAdsRequest',
    'MutateAssetsRequest',
    'MutateCampaignCriteriaRequest',
    'MutateAdGroupCriteriaRequest',
    'MutateAccountBudgetProposalRequest',
    'CreateCustomerClientRequest',
  ].map((name) => `Services__${name}`),
  // `Metrics` exists in `Services` too; queries mean this one.
  ...['Metrics', 'Segments'].map((name) => `Common__${name}`),
  ...[
    'Customer',
    'CustomerClient',
    'Campaign',
    'CampaignBudget',
    'AdGroup',
    'AssetGroup',
    'AdGroupAd',
    'AdGroupCriterion',
    'GeoTargetConstant',
    'UserInterest',
    'Asset',
    'LeadFormSubmissionData',
    'SearchTermView',
    'KeywordView',
    'ConversionAction',
    'AccountBudget',
  ].map((name) => `Resources__${name}`),
];
const DATA_MANAGER_START = ['IngestEventsRequest'];

/** What we never send is cut: `MutateOperation` reaches nearly the whole API. */
const ONLY = {
  MutateOperation: [
    'campaignBudgetOperation',
    'campaignOperation',
    'campaignCriterionOperation',
    'adGroupOperation',
    'adGroupAdOperation',
    'adGroupCriterionOperation',
    'assetOperation',
    'assetGroupOperation',
    'assetGroupAssetOperation',
    'campaignAssetOperation',
    'adGroupAssetOperation',
    'conversionActionOperation',
  ],
};

const sorted = (record) =>
  Object.fromEntries(Object.entries(record).sort(([a], [b]) => (a < b ? -1 : 1)));

/** All types reached from `start`, and beside them the names of the members that are lists. */
function extract(document, start) {
  const types = {};
  const lists = {};
  const from = {};
  const queue = [...start];
  for (let full = queue.shift(); full !== undefined; full = queue.shift()) {
    const name = full.replace(PREFIX, '');
    if (from[name] === full) continue;
    if (from[name] !== undefined) throw new Error(`two types are called ${name}`);
    from[name] = full;
    const schema = document.schemas[full];
    if (schema?.type !== 'object') throw new Error(`${full} is not a type of the definition`);
    const properties = schema.properties ?? {};
    const only = ONLY[name] ?? Object.keys(properties);
    const members = {};
    const repeated = [];
    for (const member of only) {
      const property = properties[member];
      if (property === undefined) throw new Error(`${name} has no ${member}`);
      const list = property.type === 'array';
      const value = list ? property.items : property;
      if (list) repeated.push(member);
      if (value.type === 'array' || value.type === 'object' || value.type === 'any') {
        throw new Error(`${name}.${member} has a form this script does not know`);
      }
      if (value.$ref !== undefined) queue.push(value.$ref);
      members[member] = value.$ref?.replace(PREFIX, '') ?? value.enum ?? null;
    }
    types[name] = sorted(members);
    if (repeated.length > 0) lists[name] = repeated.sort();
  }
  return { types: sorted(types), lists: sorted(lists) };
}

const [adsFile, dataManagerFile] = process.argv.slice(2);
if (adsFile === undefined || dataManagerFile === undefined) {
  throw new Error('usage: node extract-fields.mjs <ads.json> <datamanager.json>');
}
const adsDocument = JSON.parse(readFileSync(adsFile, 'utf8'));
const dataManagerDocument = JSON.parse(readFileSync(dataManagerFile, 'utf8'));
if (adsDocument.id !== 'googleads:v26' || dataManagerDocument.id !== 'datamanager:v1') {
  throw new Error('the documents are not googleads v26 and datamanager v1, in this order');
}
const source = ({ rootUrl, version, revision }) => ({
  page: `${rootUrl}$discovery/rest?version=${version}`,
  revision,
});
const ads = extract(
  adsDocument,
  ADS_START.map((name) => `GoogleAdsGoogleadsV26${name}`),
);
const dataManager = extract(dataManagerDocument, DATA_MANAGER_START);
const result = {
  sources: { ads: source(adsDocument), dataManager: source(dataManagerDocument) },
  ads: ads.types,
  dataManager: dataManager.types,
  lists: { ads: ads.lists, dataManager: dataManager.lists },
};
writeFileSync(TARGET, `${JSON.stringify(result, null, 2)}\n`);
