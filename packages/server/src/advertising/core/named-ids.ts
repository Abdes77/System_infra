// What a request itself names (orders 456 and 510): every id in the input of an operation with the kind of
// thing it is used as. The core compares it with the step's `objectIds` before anything is built, because
// the door compares texts without a kind: two of our own ids in swapped places would pass there, and act on
// the wrong one of them.
//
// The kind comes from the operation and the path alone, never from what a value says beside the id. The one
// exception is the `kind` of the operation's own input, which says what its `id` is: the wire builds by it.
//
// Not here: what a wire takes from its context (the identity), from a cursor (the task of a lead file) or
// from an address it was handed (the picture of LinkedIn's upload). Those the door reads in the finished
// request and refuses unless `objectIds` has them. The operations of our manager have no line: a step
// cannot name them.
import type { ObjectId, ObjectIdKind } from '../binding.ts';
import type { WireObjectKind, WireOperations } from '../wire.ts';

type Rule =
  | ObjectIdKind
  /** `id` beside the input's own `kind`. */
  | 'its_kind'
  /** `parentId`: what an object of the input's own `kind` hangs under. */
  | 'its_parent'
  /** It names no object of an account, whatever its name says. What stands inside is looked at. */
  | 'nothing'
  /** No request may name one here. */
  | 'never';

/**
 * Each member with an id's name, by its path (`a.b`, `a[].b`). One outside any list must be in every input,
 * be it null: a name that was misspelt, or ids that an operation holds where nobody sees them, are no
 * empty list.
 */
type Line = Readonly<Record<string, Rule>>;

const TARGETING: Line = {
  'targeting.places[].id': 'place',
  'targeting.excludedPlaces[].id': 'place',
  'targeting.targets[].id': 'target',
};
const AD: Line = {
  campaignId: 'campaign',
  adGroupId: 'ad_group',
  'images[].platformId': 'image',
  'logos[].platformId': 'image',
  'videos[].platformId': 'video',
  leadFormId: 'lead_form',
  // Amazon's, which is not built: its products have no kind yet.
  productIds: 'never',
  requestId: 'nothing',
};
const AD_GROUP: Line = { campaignId: 'campaign', requestId: 'nothing', ...TARGETING };
const OBJECT: Line = { id: 'its_kind', parentId: 'its_parent' };

/** The same line for a part of an input. */
const under = (part: string, line: Line): Line =>
  Object.fromEntries(Object.entries(line).map(([path, rule]) => [`${part}.${path}`, rule]));

const OPERATIONS: Readonly<Record<keyof WireOperations, Line>> = {
  listAccounts: {},
  getAccount: {},
  listIdentities: {},
  listObjects: { parentId: 'its_parent' },
  getObject: OBJECT,
  findByMarker: { parentId: 'its_parent' },
  findTargets: {},
  readFigures: {},
  submitReport: {},
  pollReport: { reportId: 'report' },
  downloadReport: {},
  readSearchTerms: {},
  createCampaign: { requestId: 'nothing', ...TARGETING },
  createAdGroup: AD_GROUP,
  createAd: AD,
  createKeywords: { campaignId: 'campaign', adGroupId: 'ad_group' },
  addNegativeKeywords: { campaignId: 'campaign' },
  setStatus: OBJECT,
  setBudget: { id: 'its_kind' },
  setEndDay: { campaignId: 'campaign', adGroupIds: 'ad_group' },
  setBid: { id: 'its_kind' },
  setAccountCap: {},
  uploadImage: {},
  startImageUpload: {},
  uploadVideo: {},
  videoState: { id: 'video' },
  listLeadForms: {},
  createLeadForm: {},
  subscribeLeads: { identityId: 'identity' },
  listLeads: { formId: 'lead_form' },
  getLead: { id: 'lead' },
  listConversions: {},
  createConversion: {},
  sendResults: {
    conversionId: 'conversion',
    'results[].clickIds': 'nothing',
    'results[].clickIds.li_fat_id': 'nothing',
    'results[].platformLeadId': 'lead',
  },
};

/**
 * What a platform has beside the contract, under the step's `name`. A binding that brings another one adds
 * its line here.
 */
const EXTRAS: Readonly<Record<string, Line>> = {
  // Every platform with result targets. LinkedIn's campaign is our ad group.
  tieConversion: { adGroupId: 'ad_group', conversionId: 'conversion' },
  // Google. The first makes the ad group and the ad at once, so there is no ad group to name.
  createAssetGroup: { ...under('group', AD_GROUP), ...under('ad', { ...AD, adGroupId: 'never' }) },
  linkCampaignAssets: { campaignId: 'campaign', leadFormId: 'lead_form' },
  // Its two ids stand in the operation itself (`accountCapFor(ids)`): the step's input is `{ ids, value }`
  // and its operation hands `value` on, so that they are seen here.
  accountCapFor: {
    ids: 'nothing',
    'ids.billingSetupId': 'billing_setup',
    'ids.accountBudgetId': 'account_budget',
  },
  readAccountBudget: {},
  // Microsoft. The criterion is a part of the campaign's targeting that `readTargets` gave.
  setTargets: { campaignId: 'campaign', ...TARGETING },
  readTargets: { campaignId: 'campaign' },
  setIntent: { campaignId: 'campaign', criterionId: 'target' },
  placesFileUrl: {},
  placesFile: {},
  createPhone: {},
  attachPhone: { campaignId: 'campaign', extensionId: 'extension' },
  // LinkedIn.
  readState: { id: 'its_kind' },
  imageState: { imageId: 'image' },
  pageNames: { ids: 'identity' },
  setRun: { adGroupId: 'ad_group' },
  setGroupTotal: { campaignId: 'campaign' },
  deleteDraft: { id: 'its_kind' },
};

const LINES: ReadonlyMap<string, Line> = new Map([
  ...Object.entries(OPERATIONS),
  ...Object.entries(EXTRAS),
]);

const PARENTS: Readonly<Record<WireObjectKind, WireObjectKind | null>> = {
  campaign: null,
  ad_group: 'campaign',
  ad: 'ad_group',
  keyword: 'ad_group',
};

/** `id`, `adGroupIds`, `li_fat_id`, `ID`, but not `bid` or `valid`. */
const ID_NAME = /^ids?$|_ids?$|I[Dd]s?$/;

const isList = (value: unknown): value is readonly unknown[] => Array.isArray(value);
/** Something with members; the bytes of a picture have none. */
const isObject = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !isList(value) && !ArrayBuffer.isView(value);

/**
 * Whether every member a wire could read is one that is looked at here: an own one that is counted, of an
 * object that inherits none. A `Map`, an instance of a class or a member that is not counted would carry an
 * id past the table.
 */
const isOpen = (value: object): boolean =>
  [Object.prototype, null].includes(Object.getPrototypeOf(value)) &&
  Reflect.ownKeys(value).length === Object.keys(value).length;

/** A mistake of ours: it names the operation and the member, never a value. */
const wrong = (operation: string, path: string, what: string): TypeError =>
  new TypeError(`ids of ${operation}: ${path} ${what}`);

/**
 * Every id in the input of an operation of the wire, or of an extra by its `name`, each once. Throws for an
 * operation without a line, for a member with an id's name that its line lacks, at any depth, and for a part
 * of the input whose members cannot all be seen.
 */
export function idsOfInput(operation: string, input: unknown): ObjectId[] {
  const line = LINES.get(operation);
  if (line === undefined) throw new TypeError(`ids of ${operation}: no line`);
  const found = new Map<string, ObjectId>();
  const met = new Set<string>();

  const kindFor = (rule: Rule, path: string): ObjectIdKind => {
    if (rule === 'never') throw wrong(operation, path, 'may name nothing');
    if (rule !== 'its_kind' && rule !== 'its_parent') return rule as ObjectIdKind;
    const own = isObject(input) ? input.kind : undefined;
    if (typeof own !== 'string' || !Object.hasOwn(PARENTS, own)) {
      throw wrong(operation, path, 'has no kind');
    }
    const kind = own as WireObjectKind;
    const named = rule === 'its_kind' ? kind : PARENTS[kind];
    if (named === null) throw wrong(operation, path, 'hangs under nothing');
    return named;
  };

  const note = (rule: Rule, path: string, value: unknown): void => {
    if (value === null || value === undefined) return;
    // `createAssetGroup` has to fill a member that the wire does not read.
    if (rule === 'never' && value === '') return;
    if (typeof value !== 'string') throw wrong(operation, path, 'is no id');
    const kind = kindFor(rule, path);
    found.set(`${kind} ${value}`, { kind, id: value });
  };

  const walk = (value: unknown, path: string): void => {
    if (isList(value)) {
      for (const item of value) walk(item, `${path}[]`);
    } else if (isObject(value)) {
      if (!isOpen(value)) throw wrong(operation, path === '' ? 'the input' : path, 'hides members');
      for (const [name, inner] of Object.entries(value)) {
        const at = path === '' ? name : `${path}.${name}`;
        const rule = Object.hasOwn(line, at) ? line[at] : undefined;
        if (rule === undefined && ID_NAME.test(name)) throw wrong(operation, at, 'has no line');
        met.add(at);
        if (rule === undefined || rule === 'nothing') walk(inner, at);
        else for (const id of isList(inner) ? inner : [inner]) note(rule, at, id);
      }
    }
  };
  walk(input, '');

  for (const path of Object.keys(line)) {
    if (!path.includes('[]') && !met.has(path)) {
      throw wrong(operation, path, 'is missing');
    }
  }
  return [...found.values()];
}

/**
 * The first id the input names that is not among the step's `objectIds` as that kind, or null. With one,
 * nothing may be sent. Throws as `idsOfInput` does.
 */
export function unlistedId(
  operation: string,
  input: unknown,
  objectIds: readonly ObjectId[],
): ObjectId | null {
  const isListed = ({ kind, id }: ObjectId) =>
    objectIds.some((one) => one.kind === kind && one.id === id);
  return idsOfInput(operation, input).find((one) => !isListed(one)) ?? null;
}
