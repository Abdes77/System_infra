// An entry of the websites that pulls in the sign-in library: the bundle builds and starts, and only the
// metafile scan of the deploy-build check shows that the website function holds `better-auth`.
import { betterAuth } from 'better-auth';

export default (_req: unknown, res: { end: (text: string) => void }) =>
  res.end(typeof betterAuth);
