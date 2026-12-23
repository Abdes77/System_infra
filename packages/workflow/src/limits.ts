// The limits of the workflow format (docs/design/part-08.md 2.19, 4.2a). `WORKFLOW_LIMITS` is
// public; the other constants are the shape's own bounds and stay inside the package.

export const WORKFLOW_LIMITS = {
  steps: 100,
  stepsPerRun: 200,
  chainDepth: 5,
  recipients: 200,
  emailTo: 20,
  templatePlaceholders: 20,
  formulaChars: 4000,
  webhookInputs: 20,
  /** Names in the `where` of an event trigger. */
  eventWhereNames: 5,
  /** Values of one name there. */
  eventWhereValues: 20,
  /** Characters of one value there, and of an input: a run gets the first 200 of a longer one. */
  eventInputChars: 200,
  outputs: 20,
  waitHoursMax: 8760,
  dueHoursMax: 2160,
} as const;

/** The bounds of the `ai` step (design part 13, 2.33). */
export const AI_STEP_LIMITS = {
  /** Options of a `choice` output. */
  options: 20,
  /** Characters of one option. */
  optionChars: 80,
  /** The most a `text` output's `maxChars` may be. */
  maxChars: 4000,
  /** `maxChars` when the step leaves it out; applied by the runner, not stored in the body. */
  defaultMaxChars: 2000,
  /** The most characters of a rendered instruction; enforced by the runner. */
  inputChars: 20_000,
} as const;

/** Languages of one `LocalizedText`. */
export const LANGUAGES_MAX = 20;
/** Characters of a text of the workflow `name` and of a step `name`. */
export const NAME_TEXT_MAX = 200;
/** Characters of a text of the workflow `description`. */
export const DESCRIPTION_TEXT_MAX = 1000;
/** Characters of a text of a `Template` or an `AuthorText`. */
export const MESSAGE_TEXT_MAX = 10_000;
/** Fields of a record trigger. */
export const TRIGGER_FIELDS_MAX = 100;
/** Roles of a button trigger. */
export const BUTTON_ROLES_MAX = 20;
/** Fields set by one `createRecord` or `updateRecord`. */
export const VALUES_MAX = 200;
/** Keys of a `callConnector.input`. */
export const CONNECTOR_INPUT_KEYS_MAX = 50;
/** Characters of an output's JSON pointer. */
export const POINTER_MAX = 200;
/** Characters of a schedule's time-zone name. */
export const TIME_ZONE_MAX = 64;
