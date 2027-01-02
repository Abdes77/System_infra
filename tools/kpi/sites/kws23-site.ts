// An instance of the site app for KWS23 (./kws23.mjs), started as apps/site/server/index.ts starts
// itself. All it adds: it ends when the measurement is gone, also when that was killed and could end
// nothing itself. Without this the instances would go on for ever.
import { start } from '../../../apps/site/server/index.ts';

process.once('disconnect', () => process.exit(1));
await start(Number(process.env.PORT));
