// The refusals of the module settings store and reader (track TSET, autobuild/SPEC.md Q37.122,
// Q37.125). The source's `server/errors.ts` is not ported: these three classes map to the
// contract's NOT_FOUND, FORBIDDEN and CONFLICT (TSETS05). No message carries a value.

/** No module of that name, or the module declares no setting of that key: `NOT_FOUND`. */
export class SettingNotFoundError extends Error {
  constructor() {
    super('module setting not found');
    this.name = 'SettingNotFoundError';
  }
}

/** The setting is declared, but a tenant may not change it (`tenantEditable` false): `FORBIDDEN`. */
export class SettingNotEditableError extends Error {
  constructor() {
    super('module setting not editable');
    this.name = 'SettingNotEditableError';
  }
}

/** The named `expectedVersion` is not the row's version (another write came first): `CONFLICT`. */
export class SettingConflictError extends Error {
  readonly reason = 'version';
  constructor() {
    super('module setting conflict: version');
    this.name = 'SettingConflictError';
  }
}
