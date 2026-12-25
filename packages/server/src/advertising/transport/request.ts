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
        const { maxRequestBytes: asked } = request;
        if (!sender.sizeOk(asked, MAX_REQUEST_BYTES)) refuse('maxRequestBytes');
        return asked ?? DEFAULT_REQUEST_BYTES;
      },
      name: ADS_NAME,
    },
    request,
  );

/** Refuses a body that holds any of `values`, in any form of `secretForms`. */
export const checkBodyForSecrets = (request: WireRequest, values: readonly string[]): void =>
  sender.checkBodyForSecrets(request, values, ADS_NAME);
