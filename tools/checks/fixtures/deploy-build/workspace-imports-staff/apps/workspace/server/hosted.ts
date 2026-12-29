// A staff workspace entry that pulls in a file of a staff package: the bundle builds, starts and
// answers, and only the metafile scan of the deploy-build check shows what the function holds.
import { staffOnly } from '../../../packages/server-admin/src/tenants.ts';

/** Answers the health check at its own host alone, as the real entry does. */
export default (
  req: { url?: string; headers: { host?: string } },
  res: { statusCode: number; end: (text: string) => void },
) => {
  const own = req.headers.host === process.env.WORKSPACE_HOST;
  res.statusCode = own && req.url === '/api/health' ? 200 : 404;
  res.end(JSON.stringify({ ok: staffOnly() }));
};
