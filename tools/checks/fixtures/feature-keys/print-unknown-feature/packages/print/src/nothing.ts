// A print definition whose feature key is not in FEATURES.
declare function definePrint<S>(def: { type: string; feature: string; settings: S }): unknown;

export const nothing = definePrint<object>({
  type: 'nothing',
  feature: 'print.nothing',
  settings: {},
});
