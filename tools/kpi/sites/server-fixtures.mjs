// What the tests of the websites' server make, for the children of KWS4 and KWS6: tenants' features
// and payments, sites with a name, versions and pictures (packages/server/test/sites). Loaded when it
// is asked for, as `loadHostile` of ./lib.mjs does: those files are type-checked by nobody, and an
// `import` would have the type check of tools/ answer for them.
const FOLDER = new URL('../../../packages/server/test/sites/', import.meta.url);

/** Everything the three files give, under its own name. Only in a process that runs with tsx. */
export async function loadFixtures() {
  const files = ['support.ts', 'store-support.ts', 'serve-support.ts'];
  const modules = [];
  for (const file of files) modules.push(await import(new URL(file, FOLDER).href));
  return Object.assign({}, ...modules);
}
