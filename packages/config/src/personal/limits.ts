// The limits of the personal layer (docs/design/part-47.md section 4, track TUP5): how much one
// user may make for themselves. Data alone, and the file imports nothing, so config, contract and
// server read the numbers here. `@erp/records` cannot import `@erp/config`: it is given them
// (`createPersonalValues({ …, limits })`). Bytes are those of the JSON text in UTF-8.

const KB = 1024;

export const PERSONAL_LIMITS = Object.freeze({
  /** Targets (the navigation, a page) one user has a layout for. */
  layoutTargets: 200,
  /** Bytes of all layouts of one user together. */
  layoutBytes: 64 * KB,
  /** Own fields of one user on one record type. */
  fieldsPerType: 30,
  /** Own fields of one user in all. */
  fields: 100,
  /** Rows of own fields of one user, those removed in the last `lostDays` days with them. */
  fieldsKept: 200,
  /** Bytes of one user's own values on one record. */
  valueBytes: 16 * KB,
  /** Records on which one user has own values. */
  valueRecords: 20_000,
  /** Own pages of one user. */
  pages: 30,
  /** Bytes of one own page. */
  pageBytes: 32 * KB,
  /** Colleagues, groups and units one own page is shown to. */
  pageGrantees: 50,
  /** Ids of menu items and blocks in the tenant's setting `keepVisible`. */
  keepVisible: 200,
  /**
   * Member ids in the tenant's setting `offFor`. 400 ids are 15,601 bytes of JSON; a value of the
   * settings registry holds at most 16,384 (`MAX_VALUE_BYTES`), and 500 ids would be 19,501.
   */
  offFor: 400,
  /** Users one run of the sweep goes through. */
  sweepUsers: 200,
  /** Rows one batch of the sweep or of an erasure marks or deletes. */
  batchRows: 500,
  /** Days before what a user lost (membership, a record's reach, a removed field) is deleted. */
  lostDays: 30,
} as const);
