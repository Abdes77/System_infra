// T11FS15a: `node --import tsx --import ./tools/perf/lifecycle-hooks.mjs tools/perf/lifecycle-run.ts`
// gives every import of the driver `postgres` the timing wrapper `lifecycle-postgres.mjs`, except
// the wrapper's own, so KL3 times every statement and transaction of the deletion as the product
// sends it. Nothing of the product is changed (as tools/kpi/feed-hooks.mjs does for KFD3).
import { registerHooks } from 'node:module';

const DRIVER = /\/node_modules\/postgres\/src\/index\.js$/;
const WRAPPER = new URL('./lifecycle-postgres.mjs', import.meta.url).href;

registerHooks({
  resolve(specifier, context, nextResolve) {
    const found = nextResolve(specifier, context);
    if (DRIVER.test(found.url) && context.parentURL !== WRAPPER) {
      return { ...found, url: WRAPPER, format: 'module', shortCircuit: true };
    }
    return found;
  },
});
