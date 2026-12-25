// The shape of a finished advertising request (autobuild/SPEC.md Q41.418): the rules of
// `connectors/send/request.ts` with what is the platforms': TADH's table of hosts, the names of the
// secrets, and LinkedIn's address for the bytes of a picture. A fault is a mistake of our own code:
// a `TypeError` with a fixed text that names no value and no address. Pure.
import * as sender from '../../connectors/send/request.ts';
import { ADS_PLATFORMS, type BuiltAdsPlatform } from './platforms.ts';
import { ADS_NAME, PLATFORM_SECRETS } from './secrets.ts';
import type { WireRequest } from './wire-types.ts';

export {
  type AddressParts,
  addressParts,
  bodyText,
  copyOf,
  memberName,
  queryMembers,
} from '../../connectors/send/request.ts';

/** The gate's own default, and the ceiling of `WireRequest`. */
const DEFAULT_REQUEST_BYTES = 262_144;
const MAX_REQUEST_BYTES = 6_291_456;
/**
 * By these two LinkedIn reads a request: the version of its API and that of its notation. The look at
 * the account (`accounts.ts`) reads it by the same two, so only the values the wire writes go out.
 * They stand here a second time on purpose: `platforms/linkedin/door.test.ts` holds them equal to the
 * wire, so a new version of the wire is seen there first.
 */
export const LINKEDIN_HEADERS = {
  'linkedin-version': '202611',
  'x-restli-protocol-version': '2.0.0',
} as const;

/** LinkedIn's address for the bytes of a picture: the only path of that host a secret may go to. */
const UPLOAD: sender.UploadPlace = Object.freeze({
  host: 'www.linkedin.com',
  path: '/dms-uploads/',
});

/** The bytes of a picture on their way to LinkedIn: an address nobody but LinkedIn can read. */
export const isUpload = (at: sender.AddressParts): boolean => sender.isUpload(UPLOAD, at);

/** A host that is no API: an address there is its own right to read. */
export const isDownloadHost = (platform: BuiltAdsPlatform, host: string): boolean =>
  sender.isDownloadHost(ADS_PLATFORMS[platform].hosts, host);

/** Everything that can be said of a request without its secrets. Throws a `TypeError`, or not. */
export const checkRequest = (
  platform: BuiltAdsPlatform,
  hosts: readonly string[],
  request: WireRequest,
): void =>
  sender.checkRequest(
    {
      vendor: platform,
      table: ADS_PLATFORMS[platform].hosts,
      hosts,
      secrets: PLATFORM_SECRETS[platform],
      upload: UPLOAD,
      bodyLimit(refuse) {
        // Here because the sender asks this right after the headers and the placeholders.
        if (platform === 'linkedin') checkLinkedinHeaders(request, refuse);
        const { maxRequestBytes: asked } = request;
        if (!sender.sizeOk(asked, MAX_REQUEST_BYTES)) refuse('maxRequestBytes');
        return asked ?? DEFAULT_REQUEST_BYTES;
      },
      name: ADS_NAME,
    },
    request,
  );

/**
 * `LINKEDIN_HEADERS` exactly, once the sender has read the address and seen that no header is there
 * twice. An upload may have none.
 */
function checkLinkedinHeaders({ url, headers }: WireRequest, refuse: sender.Refuse): void {
  const at = sender.addressParts(url);
  const sent = new Map(Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value]));
  for (const [name, right] of Object.entries(LINKEDIN_HEADERS)) {
    const value = sent.get(name);
    if (value === undefined ? at === null || !isUpload(at) : value !== right) refuse('version');
  }
}

/** Refuses a body that holds any of `values`, in any form of `secretForms`. */
export const checkBodyForSecrets = (request: WireRequest, values: readonly string[]): void =>
  sender.checkBodyForSecrets(request, values, ADS_NAME);
