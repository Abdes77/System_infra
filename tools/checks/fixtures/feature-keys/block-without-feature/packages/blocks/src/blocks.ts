// One block with its feature key, one without.
declare function defineBlock<S>(def: S): S;

export const text = defineBlock({
  type: 'text',
  version: 1,
  feature: 'core',
  settings: { parse: (v: unknown) => ({ ...(v as object) }) },
});

export const chart = defineBlock({
  type: 'chart',
  version: 1,
  // feature: 'core' is only a comment here
  settings: { nested: { feature: 'core' } },
  label: 'feature: "core"',
});
