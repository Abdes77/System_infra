// The one Node function of the client hosting project: every `/api/*` call (vercel.json).
import { app } from '../server/index.ts';

export default { fetch: app.fetch };
