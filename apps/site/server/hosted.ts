// The one Node function of the hosting project of the websites: every address of every host
// (vercel.json sends `/(.*)` to `/api/index`). `node ../../tools/build/functions.mjs site` bundles
// this file into `.vercel/output/functions/api/index.func/index.mjs`, with the browser script and
// the fonts in `site/` beside it; the host's Node launcher calls the default export as a
// `(req, res)` listener. Loading `index.ts` sets the limits of the database and registers the seams.
// Nothing here can stop it: what is missing or does not belong here is said by `/api/health`. An
// unsafe database role makes every address a 503 (`siteEntry`), for nothing here calls `start`.
export { listener as default } from './index.ts';
