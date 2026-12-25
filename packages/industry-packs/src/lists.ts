// The closed lists of the pack format, its limits and its issue codes. Everything is frozen. A
// later change only adds: packs, layers and stored issues name these words.

/** Every module a pack may name, with its rank: the order in which the layers of modules stand. */
export const MODULE_RANKS = Object.freeze({
  unit: 10,
  buying: 20,
  preparation: 30,
  pictures: 35,
  listings: 38,
  work: 40,
  billing: 45,
  agreements: 48,
  sales: 50,
  sale_money: 55,
  rental: 60,
  storage: 70,
  showroom: 80,
  campaigns: 85,
  market: 87,
  figures: 90,
  suppliers: 95,
} as const);
export type ModuleKey = keyof typeof MODULE_RANKS;

/** The keys of `MODULE_RANKS`, lowest rank first. */
export const MODULE_KEYS: readonly ModuleKey[] = Object.freeze(
  (Object.keys(MODULE_RANKS) as ModuleKey[]).sort((a, b) => MODULE_RANKS[a] - MODULE_RANKS[b]),
);

/**
 * The modules only a person's own consent installs. No pack may name one, in `modules` or as the
 * module of a role; signup links and the staff's installing refuse the same list.
 */
export const MODULES_BY_CONSENT = Object.freeze(['market'] as const satisfies readonly ModuleKey[]);

/** What a supplier of data or services is used for; the section `suppliers` maps them to names. */
export const PURPOSES = Object.freeze([
  'register',
  'data',
  'risk',
  'trade_system',
  'technical_data',
  'market_value',
  'lender',
  'cover',
  'maker',
] as const);
export type Purpose = (typeof PURPOSES)[number];

/** Check digits an identifier may ask for, by name only: the arithmetic is not in this package. */
export const CHECK_NAMES = Object.freeze(['iso3779', 'iso10087'] as const);
export type CheckName = (typeof CHECK_NAMES)[number];

/** The states of a unit, in the order a unit goes through them. */
export const UNIT_STATES = Object.freeze([
  'expected',
  'received',
  'in_preparation',
  'ready',
  'for_sale',
  'reserved',
  'sold',
  'delivered',
  'archived',
] as const);
export type UnitStateKey = (typeof UNIT_STATES)[number];

/** The states no pack may hide. */
export const FIXED_STATES = Object.freeze([
  'expected',
  'received',
  'sold',
  'archived',
] as const satisfies readonly UnitStateKey[]);

/** The field types of a pack: no reference and no person, because a pack knows no data. */
export const PACK_FIELD_TYPES = Object.freeze([
  'text',
  'longText',
  'number',
  'money',
  'date',
  'boolean',
  'choice',
  'multiChoice',
  'url',
] as const);
export type PackFieldType = (typeof PACK_FIELD_TYPES)[number];

const unitField = <K extends string, T extends string>(key: K, type: T) =>
  Object.freeze({ key, type } as const);

/**
 * The neutral fields of a unit with their platform field types, so that a section can name them.
 * The fields that tell a cost or a holder are left out on purpose.
 */
export const UNIT_FIELDS = Object.freeze([
  unitField('title', 'text'),
  unitField('class', 'choice'),
  unitField('identifier', 'text'),
  unitField('branch', 'orgUnit'),
  unitField('legal_entity', 'legalEntity'),
  unitField('maker', 'text'),
  unitField('model', 'text'),
  unitField('variant', 'text'),
  unitField('model_year', 'number'),
  unitField('first_use_on', 'date'),
  unitField('expected_on', 'date'),
  unitField('colour', 'text'),
  unitField('pictures', 'attachment'),
  unitField('asked_price', 'money'),
  unitField('asked_price_changed_on', 'date'),
  unitField('state', 'choice'),
  unitField('state_since', 'dateTime'),
  unitField('holding', 'choice'),
  unitField('acquired_on', 'date'),
  unitField('disposed_on', 'date'),
  unitField('days_held', 'number'),
  unitField('in_stock_since', 'date'),
  unitField('for_sale_since', 'date'),
  unitField('sale_price', 'money'),
  unitField('sold_on', 'date'),
  unitField('sold_internally', 'boolean'),
  unitField('received_on', 'date'),
  unitField('equipment_count', 'number'),
  unitField('usage_amount', 'number'),
  unitField('usage_at', 'date'),
  unitField('usage_measure', 'choice'),
  unitField('on_hold', 'boolean'),
] as const);
export type UnitFieldKey = (typeof UNIT_FIELDS)[number]['key'];

/** The columns of a unit every class may show in public; any other needs to be a field it lists. */
export const PUBLIC_UNIT_COLUMNS = Object.freeze([
  'title',
  'maker',
  'model',
  'variant',
  'model_year',
  'first_use_on',
  'colour',
  'pictures',
  'asked_price',
  'usage_amount',
] as const satisfies readonly UnitFieldKey[]);
export type PublicUnitColumn = (typeof PUBLIC_UNIT_COLUMNS)[number];

/**
 * What no pack may have as its prefix: the first part of a column of the unit. A key of a pack could
 * be the key of a neutral field otherwise, one that tells a cost included.
 */
export const RESERVED_PREFIXES: readonly string[] = Object.freeze([
  'legal',
  'model',
  'first',
  'asked',
  'state',
  'days',
  'in',
  'for',
  'sale',
  'sold',
  'usage',
  'on',
  'cost',
]);

export const PACK_LIMITS = Object.freeze({
  /** Bytes of the whole pack as JSON in UTF-8. */
  bytes: 1_048_576,
  /** Values in the whole pack, counted while it is copied. */
  nodes: 250_000,
  /** After so many issues of the first stage it adds no more. */
  firstIssues: 100,
  /** Levels of objects and lists inside each other. */
  nesting: 64,
  classes: 200,
  fields: 400,
  fieldsPerClass: 60,
  /** Pieces of equipment. */
  equipment: 2000,
  /** Characters of one form of a word. */
  wordForm: 40,
  /** Characters of the pattern of an identifier. */
  pattern: 100,
  /** Characters of `ai.about` in one language. */
  about: 600,
  /** Terms of `ai.avoid` in one language. */
  avoid: 20,
  /** Fields of one type that get an index. */
  indexedPerType: 10,
  /** Characters of a formula the platform reads. */
  formula: 4000,
  /** Characters of the name of a member that stand in a path; a longer one is cut. */
  pathName: 64,
  /** After so many different issues the check of the form and the rules adds no more. */
  issues: 1000,
} as const);

/** What the check of a pack can say. */
export const PACK_ISSUE_CODES = Object.freeze([
  /** A value that JSON cannot hold: a function, a cycle, an accessor, a list with holes. */
  'not_plain_data',
  /** More bytes, values, classes, fields or equipment than `PACK_LIMITS` allows. */
  'too_large',
  /** A member the format does not have. */
  'unknown_member',
  /** A member the format asks for is not there. */
  'missing_member',
  /** A value of another form than the format asks for. */
  'format',
  /** A text without English or Swedish, or a word without one of its forms in them. */
  'missing_language',
  /** A form of a word is longer than `PACK_LIMITS.wordForm`. */
  'word_too_long',
  /** A form of a word holds something that would be read as a placeholder. */
  'placeholder_in_word',
  /** A word nobody defined. */
  'unknown_word',
  /** A section nobody defined. */
  'unknown_section',
  /** A module that is not in `MODULE_KEYS`. */
  'unknown_module',
  /** A module of `MODULES_BY_CONSENT`: a pack may not switch it on. */
  'module_needs_consent',
  /** An icon that is not in `ICON_NAMES`. */
  'unknown_icon',
  /** A check digit that is not in `CHECK_NAMES`. */
  'unknown_check',
  /** A key of the pack does not begin with the pack's prefix. */
  'key_prefix',
  /** The same key or id a second time. */
  'duplicate',
  /** A class, field or identifier is named that the pack does not define. */
  'not_defined',
  /** A field type that is not in `PACK_FIELD_TYPES`. */
  'field_type',
  /** A public field that is neither a field of the class nor in `PUBLIC_UNIT_COLUMNS`. */
  'not_public',
  /** One of `FIXED_STATES` is hidden. */
  'state_not_hideable',
  /** The pattern of an identifier is too long or not of the small grammar. */
  'pattern',
  /** A text that looks like an address where none may stand. */
  'address_not_allowed',
  /** A role set names a role its module does not have (only when modules are given). */
  'unknown_role',
  /** A field stands on a type no given module has (only when modules are given). */
  'unknown_type',
  /** A field stands on a type that takes no fields of a pack (only when modules are given). */
  'not_extensible',
  /** A field of the version before is gone instead of retired. */
  'removed_field',
  /** A class of the version before is gone instead of retired. */
  'removed_class',
  /** An identifier of the version before is gone instead of retired. */
  'removed_identifier',
  /** A piece of equipment of the version before is gone instead of retired. */
  'removed_equipment',
  /** An option of the version before is gone instead of retired. */
  'removed_option',
  /** A field has another type, or a class another measure, than in the version before. */
  'type_changed',
  /** The pack or a field has another key than in the version before. */
  'key_changed',
] as const);
export type PackIssueCode = (typeof PACK_ISSUE_CODES)[number];
