// T06AS10: `node --import tsx --import ./tools/kpi/feed-hooks.mjs tools/kpi/feed-run.ts` registers
// the resolve hook of feed-loader.mjs, which counts the statements of `@erp/db` for KFD3.
import { register } from 'node:module';

register('./feed-loader.mjs', import.meta.url);
