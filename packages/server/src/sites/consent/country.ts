// Which country a request comes from (track TWS3; autobuild/SPEC.md Q45.314). It decides only
// whether the visitor is asked, so whatever is not certain is null, and null asks (laws.ts).
import { edgeHeader } from '../../middleware/client-ip.ts';

/**
 * A request with one of these came through a proxy that is not the hosting's own, and the country is
 * that of the proxy. The last eight are the "required headers" of the supported providers on
 * https://vercel.com/docs/security/reverse-proxy (read 31 December 2026). `forwarded`,
 * `x-forwarded-for` and `via` are missing on purpose: the hosting may write them itself.
 */
export const PROXY_HEADERS: readonly string[] = Object.freeze([
  'cdn-loop',
  'cf-ray',
  'cf-connecting-ip',
  'fastly-client-ip',
  'x-gcp-connecting-ip',
  'cloudfront-viewer-address',
  'incap-client-ip',
  'true-client-ip',
  'x-azure-clientip',
  'x-f5-true-client-ip',
]);

/** The header the hosting network writes the country into, or null: then none is read. */
function countryHeader(env: NodeJS.ProcessEnv): string | null {
  const named = (env.CLIENT_COUNTRY_HEADER ?? '').trim();
  // A name that is none is a mistake, and no reason to read another header instead.
  if (named !== '') return edgeHeader(named);
  return (env.VERCEL ?? '').trim() === '1' ? 'x-vercel-ip-country' : null;
}

/**
 * The country of the address a request came from, two capital letters, or null when it is not known:
 * no header, an own domain of the company that staff did not mark as reaching us directly
 * (`direct`), a header of a proxy, or a value that is no country. A header sent twice arrives as a
 * list, which is no country either.
 */
export function countryOf(
  request: Request,
  host: { ownDomain: boolean; direct: boolean },
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  if (host.ownDomain && !host.direct) return null;
  if (PROXY_HEADERS.some((name) => request.headers.has(name))) return null;
  const header = countryHeader(env);
  const country = header === null ? '' : (request.headers.get(header) ?? '').trim();
  // `XX` is what networks write for "not known".
  return /^[A-Z]{2}$/.test(country) && country !== 'XX' ? country : null;
}
