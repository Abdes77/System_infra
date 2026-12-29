// TAB1S12: hears every statement a process sends to PostgreSQL, for KTB 3 of
// tools/kpi/experiments.mjs. Loaded before the program, with
// `node --import tsx --import ./tools/kpi/experiments-statements.mjs <file>`: from then on every
// import of the driver `postgres` gets this module, whose client passes the text of each statement
// (`begin` and `commit` too) to the list below. feed-db-count.ts counts the same from outside, but
// only the reads and writes of a tenant by `@erp/db`, not the functions of `platform_api`, which are
// how the test engine asks. Nothing of the driver or of the product is changed.
import { registerHooks } from 'node:module';
import postgres from 'postgres';

export * from 'postgres';

/** The texts since the program last emptied the list, in the order they were sent. */
const heard = [];
globalThis[Symbol.for('erp.kpi.statements')] = heard;

export default function listening(...args) {
  const options = typeof args.at(-1) === 'object' ? args.pop() : {};
  return postgres(...args, { ...options, debug: (_connection, text) => heard.push(text) });
}

registerHooks({
  resolve(specifier, context, next) {
    if (specifier !== 'postgres' || context.parentURL === import.meta.url) {
      return next(specifier, context);
    }
    return { url: import.meta.url, format: 'module', shortCircuit: true };
  },
});
